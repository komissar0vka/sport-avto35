// Кабинет менеджера по подбору автозапчастей — /api/manager/*, mounted in index.js.
//
// Auth is NOT reinvented here: a manager logs in at the exact same POST /api/admin/login as
// every other staff role (admin_users + admin_sessions, see adminAuth.js) — 'manager' is just a
// new value in that table's role column. This router only adds the requireRole('admin','manager')
// gate on top of the shared requireAdmin session check.
//
// The one rule everything here is built around (see product_manual_data's own schema.sql
// comment): 1С owns price/stock/sku/title/brand/category on `products` — import_1c_odata.mjs
// only ever writes there, every 15 minutes. A manager's edits only ever write to
// product_manual_data/product_images/product_fitment — disjoint tables, so neither side can ever
// clobber the other, and the 1С sync can run as often as it wants without touching a manager's work.
import { Router } from 'express'
import multer from 'multer'
import path from 'node:path'
import fs from 'node:fs'
import { one, many, query } from './db.js'
import { newId } from './crypto.js'
import { requireAdmin, requireRole } from './adminAuth.js'
import { requirePermission } from './permissions.js'

export const managerRouter = Router()
managerRouter.use(requireAdmin, requireRole('admin', 'manager'), requirePermission('catalog.edit'))

// ---- change log (append-only — see product_change_log's schema.sql comment) ----

async function logChange(productId, userId, action, field, oldValue, newValue) {
  await query(
    `INSERT INTO product_change_log (id, product_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [newId(), productId, userId, action, field ?? null, oldValue != null ? String(oldValue) : null, newValue != null ? String(newValue) : null],
  )
}

// ---- a small allowlist HTML sanitizer for the description editor (section 13) ----
//
// No rich-text/sanitize-html library exists anywhere in this project yet (checked package.json),
// and the description is rendered back out on the public product page — untrusted-formatting-in,
// real-HTML-out is a stored-XSS vector if not sanitized. Rather than add a new dependency for one
// field, strip everything down to a small safe allowlist: bold/italic/lists/headings/table/links/
// paragraphs/breaks, and on <a> only an http(s) href survives (no javascript:, no on* handlers —
// those attributes are dropped outright, not just javascript: on href).
const ALLOWED_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'UL', 'OL', 'LI', 'H3', 'H4', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'A', 'P', 'BR'])
function sanitizeDescriptionHtml(html) {
  if (!html) return ''
  // A real DOM parser isn't available server-side without a new dependency either — this regex
  // pass is deliberately conservative: it only ever REMOVES tags/attributes, never rewrites text
  // content, so the worst case of a missed edge case is over-stripping, not under-stripping.
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g, (match, closing, tagRaw, attrs) => {
      const tag = tagRaw.toUpperCase()
      if (!ALLOWED_TAGS.has(tag)) return ''
      if (closing) return `</${tag.toLowerCase()}>`
      if (tag === 'A') {
        const hrefMatch = attrs.match(/href\s*=\s*["']([^"']*)["']/i)
        const href = hrefMatch?.[1] ?? ''
        return /^https?:\/\//i.test(href) ? `<a href="${href.replace(/"/g, '&quot;')}" rel="nofollow noopener" target="_blank">` : '<a>'
      }
      return `<${tag.toLowerCase()}>`
    })
}

// ---- products: search, detail, manual-fields edit ----

function toManualData(row) {
  return {
    description: row?.description ?? '',
    manufacturer: row?.manufacturer ?? '',
    country: row?.country ?? '',
    characteristics: row?.characteristics ?? [],
    manualOem: row?.manual_oem ?? [],
    manualAnalogIds: row?.manual_analog_ids ?? [],
    managerNote: row?.manager_note ?? '',
    updatedBy: row?.updated_by_name ?? undefined,
    updatedAt: row?.updated_at ?? undefined,
  }
}

function toProductSummary(p) {
  return {
    id: p.id,
    sku: p.sku,
    title: p.title,
    brand: p.brand,
    categorySlug: p.category_slug,
    images: p.images,
    price: p.price,
    stock: p.stock,
    updatedAt: p.updated_at,
  }
}

managerRouter.get('/products', async (req, res) => {
  const { q, vehicleMake, vehicleModel } = req.query
  const page = Math.max(1, parseInt(req.query.page, 10) || 1)
  const pageSize = Math.max(1, Math.min(100, parseInt(req.query.pageSize, 10) || 30))
  const where = []
  const params = []

  if (q) {
    params.push(`%${String(q).toLowerCase()}%`)
    const i = params.length
    // артикул/название/бренд/категория/внутренний ID — плюс вручную добавленные OEM (раздел 4/17).
    where.push(
      `(lower(p.title) LIKE $${i} OR lower(p.sku) LIKE $${i} OR lower(p.brand) LIKE $${i} OR lower(p.category_slug) LIKE $${i} ` +
        `OR lower(p.id) LIKE $${i} OR lower(coalesce(m.manual_oem::text, '')) LIKE $${i})`,
    )
  }
  if (vehicleMake) {
    params.push(vehicleMake)
    let clause = `p.id IN (SELECT product_id FROM product_fitment WHERE make = $${params.length}`
    if (vehicleModel) {
      params.push(vehicleModel)
      clause += ` AND (model = '' OR model = $${params.length})`
    }
    clause += ')'
    where.push(clause)
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const fromSql = `FROM products p LEFT JOIN product_manual_data m ON m.product_id = p.id`
  const countRow = await one(`SELECT count(*)::int AS total ${fromSql} ${whereSql}`, params)
  const offset = (page - 1) * pageSize
  const items = await many(`SELECT p.* ${fromSql} ${whereSql} ORDER BY p.updated_at DESC LIMIT ${pageSize} OFFSET ${offset}`, params)
  res.json({ items: items.map(toProductSummary), total: countRow.total, page, pageSize })
})

managerRouter.get('/products/:id', async (req, res) => {
  const p = await one('SELECT * FROM products WHERE id = $1', [req.params.id])
  if (!p) return res.status(404).json({ error: 'not_found' })

  const manual = await one(
    `SELECT m.*, u.full_name AS updated_by_name FROM product_manual_data m LEFT JOIN admin_users u ON u.id = m.updated_by WHERE m.product_id = $1`,
    [req.params.id],
  )
  const images = await many('SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order, created_at', [req.params.id])
  const fitment = await many('SELECT * FROM product_fitment WHERE product_id = $1 ORDER BY make, model', [req.params.id])
  // Real per-warehouse quantity (built for the oil-kit feature, but populated for every product,
  // not just oils — see server/src/warehouses.js) — the section-11 "🟢 В наличии — 12 шт." figure
  // needs an actual count, and `products.stock` is only ever the in_stock/low_stock/order bucket.
  const stockRow = await one('SELECT sum(stock)::int AS qty FROM product_stock_by_warehouse WHERE product_id = $1', [req.params.id])

  let analogs = []
  const analogIds = manual?.manual_analog_ids ?? []
  if (analogIds.length) {
    const rows = await many('SELECT * FROM products WHERE id = ANY($1)', [analogIds])
    analogs = rows.map(toProductSummary)
  }

  res.json({
    ...toProductSummary(p),
    oldPrice: p.old_price ?? undefined,
    deliveryDays: p.delivery_days,
    stockQuantity: stockRow?.qty ?? null,
    source: p.source,
    manual: toManualData(manual),
    images: images.map((i) => ({ id: i.id, url: i.path, originalName: i.original_name, sortOrder: i.sort_order, isPrimary: i.is_primary })),
    fitment: fitment.map((f) => ({ id: f.id, make: f.make, model: f.model || undefined, confidence: f.confidence })),
    analogs,
  })
})

const EDITABLE_MANUAL_FIELDS = {
  description: { column: 'description', label: 'Описание', sanitize: sanitizeDescriptionHtml },
  manufacturer: { column: 'manufacturer', label: 'Производитель' },
  country: { column: 'country', label: 'Страна производства' },
  characteristics: { column: 'characteristics', label: 'Характеристики', json: true },
  manualOem: { column: 'manual_oem', label: 'OEM-номера', json: true },
  manualAnalogIds: { column: 'manual_analog_ids', label: 'Аналоги', json: true },
  managerNote: { column: 'manager_note', label: 'Комментарий менеджера' },
}

// Whitelist-only — this is the actual 1С-protection boundary (раздел 12/34): price/stock/sku/
// title/brand/categorySlug are simply not in EDITABLE_MANUAL_FIELDS, so there is no code path
// here that can ever touch them, regardless of what a request body contains.
managerRouter.patch('/products/:id', async (req, res) => {
  const p = await one('SELECT id FROM products WHERE id = $1', [req.params.id])
  if (!p) return res.status(404).json({ error: 'not_found' })

  const existing = await one('SELECT * FROM product_manual_data WHERE product_id = $1', [req.params.id])
  const body = req.body || {}
  const next = { ...toManualData(existing) }
  const changes = []

  for (const [key, spec] of Object.entries(EDITABLE_MANUAL_FIELDS)) {
    if (!(key in body)) continue
    const oldVal = next[key]
    const newVal = spec.sanitize ? spec.sanitize(body[key]) : body[key]
    if (JSON.stringify(oldVal) === JSON.stringify(newVal)) continue
    next[key] = newVal
    changes.push({ key, spec, oldVal, newVal })
  }
  if (!changes.length) {
    const manual = await one(
      `SELECT m.*, u.full_name AS updated_by_name FROM product_manual_data m LEFT JOIN admin_users u ON u.id = m.updated_by WHERE m.product_id = $1`,
      [req.params.id],
    )
    return res.json(toManualData(manual))
  }

  await query(
    `INSERT INTO product_manual_data (product_id, description, manufacturer, country, characteristics, manual_oem, manual_analog_ids, manager_note, updated_by, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
     ON CONFLICT (product_id) DO UPDATE SET
       description=$2, manufacturer=$3, country=$4, characteristics=$5, manual_oem=$6, manual_analog_ids=$7, manager_note=$8, updated_by=$9, updated_at=now()`,
    [
      req.params.id,
      next.description || null,
      next.manufacturer || null,
      next.country || null,
      JSON.stringify(next.characteristics ?? []),
      JSON.stringify(next.manualOem ?? []),
      JSON.stringify(next.manualAnalogIds ?? []),
      next.managerNote || null,
      req.admin.id,
    ],
  )

  for (const { key, spec, oldVal, newVal } of changes) {
    await logChange(
      req.params.id,
      req.admin.id,
      'field_updated',
      spec.label,
      spec.json ? JSON.stringify(oldVal) : oldVal,
      spec.json ? JSON.stringify(newVal) : newVal,
    )
  }

  const manual = await one(
    `SELECT m.*, u.full_name AS updated_by_name FROM product_manual_data m LEFT JOIN admin_users u ON u.id = m.updated_by WHERE m.product_id = $1`,
    [req.params.id],
  )
  res.json(toManualData(manual))
})

// ---- photos (sections 7-9) ----

const IMAGES_DIR = '/var/www/sport-avto35/uploads/products'
fs.mkdirSync(IMAGES_DIR, { recursive: true })

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: IMAGES_DIR,
    filename: (req, file, cb) => cb(null, `${newId()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(png|jpe?g|webp)$/.test(file.mimetype)),
})

managerRouter.post('/products/:id/images', (req, res) => {
  imageUpload.array('images', 20)(req, res, async (err) => {
    if (err) return res.status(400).json({ error: 'upload_failed', message: err.message })
    const p = await one('SELECT id FROM products WHERE id = $1', [req.params.id])
    if (!p) return res.status(404).json({ error: 'not_found' })
    const files = req.files || []
    if (!files.length) return res.status(400).json({ error: 'no_files' })

    const { rows: maxRows } = await query('SELECT coalesce(max(sort_order), -1) AS max_order FROM product_images WHERE product_id = $1', [req.params.id])
    let nextOrder = (maxRows?.[0]?.max_order ?? -1) + 1
    const { rows: primaryRows } = await query('SELECT count(*)::int AS c FROM product_images WHERE product_id = $1 AND is_primary', [req.params.id])
    let hasPrimary = (primaryRows?.[0]?.c ?? 0) > 0

    const created = []
    for (const file of files) {
      const id = newId()
      const isPrimary = !hasPrimary
      if (isPrimary) hasPrimary = true
      await query(
        `INSERT INTO product_images (id, product_id, path, original_name, sort_order, is_primary, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, req.params.id, `/img/uploads/products/${file.filename}`, file.originalname, nextOrder++, isPrimary, req.admin.id],
      )
      created.push({ id, url: `/img/uploads/products/${file.filename}`, originalName: file.originalname, isPrimary })
    }
    await logChange(req.params.id, req.admin.id, 'images_added', null, null, `${created.length} фото`)
    res.json({ images: created })
  })
})

managerRouter.delete('/products/:id/images/:imageId', async (req, res) => {
  const img = await one('SELECT * FROM product_images WHERE id = $1 AND product_id = $2', [req.params.imageId, req.params.id])
  if (!img) return res.status(404).json({ error: 'not_found' })
  await query('DELETE FROM product_images WHERE id = $1', [req.params.imageId])
  // If the deleted image was primary, promote the next one in order so the product never ends up
  // with photos but no main one.
  if (img.is_primary) {
    const next = await one('SELECT id FROM product_images WHERE product_id = $1 ORDER BY sort_order LIMIT 1', [req.params.id])
    if (next) await query('UPDATE product_images SET is_primary = true WHERE id = $1', [next.id])
  }
  const filePath = path.join(IMAGES_DIR, path.basename(img.path))
  fs.unlink(filePath, () => {}) // best-effort — a missing file on disk shouldn't block removing the DB row
  await logChange(req.params.id, req.admin.id, 'image_removed', null, img.original_name, null)
  res.json({ ok: true })
})

managerRouter.patch('/products/:id/images/:imageId', async (req, res) => {
  const img = await one('SELECT * FROM product_images WHERE id = $1 AND product_id = $2', [req.params.imageId, req.params.id])
  if (!img) return res.status(404).json({ error: 'not_found' })
  const { isPrimary, sortOrder } = req.body || {}

  if (isPrimary === true) {
    await query('UPDATE product_images SET is_primary = false WHERE product_id = $1', [req.params.id])
    await query('UPDATE product_images SET is_primary = true WHERE id = $1', [req.params.imageId])
    await logChange(req.params.id, req.admin.id, 'image_set_primary', null, null, img.original_name)
  }
  if (typeof sortOrder === 'number') {
    await query('UPDATE product_images SET sort_order = $1 WHERE id = $2', [sortOrder, req.params.imageId])
  }
  const row = await one('SELECT * FROM product_images WHERE id = $1', [req.params.imageId])
  res.json({ id: row.id, url: row.path, originalName: row.original_name, sortOrder: row.sort_order, isPrimary: row.is_primary })
})

// ---- compatibility / fitment (sections 15-16) — reuses product_fitment directly, the exact
// same table the RAVENOL auto-matching pipeline and /admin/fitment already write to. A manager
// adding one here is indistinguishable from an admin doing it via /admin/fitment — both land as
// confidence='certain' (a human directly confirmed it), never touching fitment_suggestions'
// pending-review queue at all. ----

managerRouter.post('/products/:id/fitment', async (req, res) => {
  const { make, model } = req.body || {}
  if (!make) return res.status(400).json({ error: 'make_required' })
  const row = await one(
    `INSERT INTO product_fitment (id, product_id, make, model, confidence) VALUES ($1,$2,$3,$4,'certain')
     ON CONFLICT (product_id, make, model) DO NOTHING RETURNING *`,
    [newId(), req.params.id, make, model || ''],
  )
  if (!row) return res.status(409).json({ error: 'already_exists' })
  await logChange(req.params.id, req.admin.id, 'fitment_added', null, null, `${make}${model ? ' ' + model : ''}`)
  res.json({ id: row.id, make: row.make, model: row.model || undefined, confidence: row.confidence })
})

managerRouter.delete('/products/:id/fitment/:fitmentId', async (req, res) => {
  const row = await one('SELECT * FROM product_fitment WHERE id = $1 AND product_id = $2', [req.params.fitmentId, req.params.id])
  if (!row) return res.status(404).json({ error: 'not_found' })
  await query('DELETE FROM product_fitment WHERE id = $1', [req.params.fitmentId])
  await logChange(req.params.id, req.admin.id, 'fitment_removed', null, `${row.make}${row.model ? ' ' + row.model : ''}`, null)
  res.json({ ok: true })
})

// ---- history (section 20) — read-only, product_change_log is append-only ----

managerRouter.get('/products/:id/history', async (req, res) => {
  const rows = await many(
    `SELECT l.*, u.full_name AS user_name FROM product_change_log l LEFT JOIN admin_users u ON u.id = l.user_id
     WHERE l.product_id = $1 ORDER BY l.created_at DESC LIMIT 200`,
    [req.params.id],
  )
  res.json(
    rows.map((r) => ({
      id: r.id,
      userName: r.user_name ?? 'Система',
      action: r.action,
      field: r.field ?? undefined,
      oldValue: r.old_value ?? undefined,
      newValue: r.new_value ?? undefined,
      createdAt: r.created_at,
    })),
  )
})

// ---- dashboard (section 30) — Этап 1 scope: real recent-activity feed for this manager, not
// the подбор counters from section 30's mockup (подборы are Этап 2 — manager_selections doesn't
// exist yet, see project notes). Quick actions on the frontend are just links, nothing to serve. ----

managerRouter.get('/dashboard', async (req, res) => {
  const recentChanges = await many(
    `SELECT l.*, p.title AS product_title FROM product_change_log l
     JOIN products p ON p.id = l.product_id
     WHERE l.user_id = $1 ORDER BY l.created_at DESC LIMIT 20`,
    [req.admin.id],
  )
  res.json({
    recentChanges: recentChanges.map((r) => ({
      id: r.id,
      productId: r.product_id,
      productTitle: r.product_title,
      action: r.action,
      field: r.field ?? undefined,
      createdAt: r.created_at,
    })),
  })
})
