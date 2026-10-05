import { Router } from 'express'
import path from 'node:path'
import fs from 'node:fs'
import multer from 'multer'
import { one, many, query } from './db.js'
import { newId, randomToken, hashWithPepper } from './crypto.js'
import { sendBookingConfirmationEmail } from './mailer.js'
import { queueStockDecrement } from './oneCSync.js'
import { isMasterFree, isMasterInShop, serviceInShop } from './scheduling.js'
import { logAudit } from './audit.js'
import { requirePermission } from './permissions.js'
import { getSiteSettings } from './settings.js'
import { sendCampaign, countSubscribersForAudience, sendUserPush, sendAdminPush } from './push.js'
import { chatUploadSingle, attachmentTypeFor } from './uploads.js'
import { CUSTOMER_WAREHOUSES } from './warehouses.js'

export const adminRouter = Router()

// Permission gates (see permissions.js) — on top of each route's own role/branch scope checks.
adminRouter.use('/bookings', (req, res, next) => {
  const chat = /\/(messages|upload)$/.test(req.path)
  return requirePermission(chat ? 'chats.use' : req.method === 'GET' ? 'bookings.view' : 'bookings.edit')(req, res, next)
})
adminRouter.use('/clients', requirePermission('clients.view'))
adminRouter.patch('/shops/:id', requirePermission('branch.edit'))

// ---- image upload (push campaign images, etc.) ----

// Lives under /var/www, not the repo (which is under /root, chmod 700 — nginx runs as
// www-data and can't traverse into /root at all, confirmed the hard way: alias'd straight to
// /root/sport-avto35/public/img/uploads/ first and got a 403 regardless of that dir's own
// permissions). /var/www/sport-avto35/uploads/ is outside deploy.sh's `dist/` rsync target, so
// it survives deploys untouched, same idea as the gitignored product-photo folder but reachable
// by nginx directly.
const UPLOADS_DIR = '/var/www/sport-avto35/uploads'
fs.mkdirSync(UPLOADS_DIR, { recursive: true })

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (req, file, cb) => cb(null, `${newId()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)),
})

adminRouter.post('/upload-image', requireMainAdmin, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'invalid_image' })
  res.json({ url: `/img/uploads/${req.file.filename}` })
})

function toProduct(p) {
  return {
    id: p.id,
    sku: p.sku,
    title: p.title,
    brand: p.brand,
    categorySlug: p.category_slug,
    images: p.images,
    price: p.price,
    oldPrice: p.old_price ?? undefined,
    currency: p.currency,
    stock: p.stock,
    deliveryDays: p.delivery_days,
    rating: Number(p.rating),
    reviewsCount: p.reviews_count,
    isOriginal: p.is_original,
    compatibleVehicleIds: p.compatible_vehicle_ids,
    description: p.description ?? '',
    specs: p.specs,
    analogSkus: p.analog_skus,
    originalSku: p.original_sku ?? undefined,
    source: p.source,
  }
}

// ---- products ----

adminRouter.get('/products', async (req, res) => {
  const { q } = req.query
  const page = Math.max(1, parseInt(req.query.page, 10) || 1)
  const pageSize = Math.max(1, Math.min(100, parseInt(req.query.pageSize, 10) || 30))
  const where = q ? `WHERE lower(title) LIKE $1 OR lower(sku) LIKE $1` : ''
  const params = q ? [`%${String(q).toLowerCase()}%`] : []
  const countRow = await one(`SELECT count(*)::int AS total FROM products ${where}`, params)
  const offset = (page - 1) * pageSize
  const items = await many(`SELECT * FROM products ${where} ORDER BY updated_at DESC LIMIT ${pageSize} OFFSET ${offset}`, params)
  res.json({ items: items.map(toProduct), total: countRow.total, page, pageSize })
})

adminRouter.post('/products', requireMainAdmin, async (req, res) => {
  const b = req.body || {}
  if (!b.title || !b.categorySlug) return res.status(400).json({ error: 'title_and_category_required' })
  const id = newId()
  await query(
    `INSERT INTO products (id, sku, title, brand, category_slug, images, price, old_price, stock, delivery_days,
       is_original, compatible_vehicle_ids, description, specs, analog_skus, original_sku, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'manual')`,
    [id, b.sku ?? '', b.title, b.brand ?? '', b.categorySlug, JSON.stringify(b.images ?? []), b.price ?? 0,
      b.oldPrice ?? null, b.stock ?? 'in_stock', b.deliveryDays ?? 0, b.isOriginal ?? false,
      JSON.stringify(b.compatibleVehicleIds ?? []), b.description ?? '', JSON.stringify(b.specs ?? {}),
      JSON.stringify(b.analogSkus ?? []), b.originalSku ?? null],
  )
  const row = await one('SELECT * FROM products WHERE id = $1', [id])
  res.json(toProduct(row))
})

adminRouter.patch('/products/:id', requireMainAdmin, async (req, res) => {
  const existing = await one('SELECT * FROM products WHERE id = $1', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'not_found' })
  const b = req.body || {}
  const next = {
    sku: b.sku ?? existing.sku,
    title: b.title ?? existing.title,
    brand: b.brand ?? existing.brand,
    category_slug: b.categorySlug ?? existing.category_slug,
    images: b.images ? JSON.stringify(b.images) : JSON.stringify(existing.images),
    price: b.price ?? existing.price,
    old_price: b.oldPrice !== undefined ? b.oldPrice : existing.old_price,
    stock: b.stock ?? existing.stock,
    delivery_days: b.deliveryDays ?? existing.delivery_days,
    is_original: b.isOriginal ?? existing.is_original,
    description: b.description ?? existing.description,
  }
  await query(
    `UPDATE products SET sku=$1, title=$2, brand=$3, category_slug=$4, images=$5, price=$6, old_price=$7,
       stock=$8, delivery_days=$9, is_original=$10, description=$11, updated_at=now() WHERE id=$12`,
    [next.sku, next.title, next.brand, next.category_slug, next.images, next.price, next.old_price,
      next.stock, next.delivery_days, next.is_original, next.description, req.params.id],
  )
  const row = await one('SELECT * FROM products WHERE id = $1', [req.params.id])
  res.json(toProduct(row))
})

adminRouter.delete('/products/:id', requireMainAdmin, async (req, res) => {
  await query('DELETE FROM products WHERE id = $1', [req.params.id])
  res.json({ ok: true })
})

// ---- product-vehicle fitment (manual marking, see schema.sql for why it's hand-filled) ----

adminRouter.get('/fitment', requireMainAdmin, async (req, res) => {
  const { q } = req.query
  const onlyUnmarked = req.query.onlyUnmarked === '1'
  const page = Math.max(1, parseInt(req.query.page, 10) || 1)
  const pageSize = Math.max(1, Math.min(100, parseInt(req.query.pageSize, 10) || 30))
  const offset = (page - 1) * pageSize

  const where = []
  const params = []
  if (q) {
    params.push(`%${String(q).toLowerCase()}%`)
    where.push(`(lower(p.title) LIKE $${params.length} OR lower(p.sku) LIKE $${params.length})`)
  }
  if (onlyUnmarked) {
    where.push(`NOT EXISTS (SELECT 1 FROM product_fitment f WHERE f.product_id = p.id)`)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const countRow = await one(`SELECT count(*)::int AS total FROM products p ${whereSql}`, params)
  const products = await many(
    `SELECT p.id, p.title, p.sku, p.brand FROM products p ${whereSql} ORDER BY p.title LIMIT ${pageSize} OFFSET ${offset}`,
    params,
  )

  const ids = products.map((p) => p.id)
  const fitmentRows = ids.length ? await many('SELECT * FROM product_fitment WHERE product_id = ANY($1) ORDER BY make, model', [ids]) : []
  const byProduct = new Map()
  for (const f of fitmentRows) {
    if (!byProduct.has(f.product_id)) byProduct.set(f.product_id, [])
    byProduct.get(f.product_id).push({ id: f.id, make: f.make, model: f.model || undefined })
  }

  res.json({
    items: products.map((p) => ({ id: p.id, title: p.title, sku: p.sku, brand: p.brand, fitment: byProduct.get(p.id) ?? [] })),
    total: countRow.total,
    page,
    pageSize,
  })
})

adminRouter.post('/fitment', requireMainAdmin, async (req, res) => {
  const { productId, make, model } = req.body || {}
  if (!productId || !make) return res.status(400).json({ error: 'product_and_make_required' })
  // A human directly confirming this match is already at least as trustworthy as an OEM-code
  // auto-match — 'certain', same tier the RAVENOL pipeline's approved matches get.
  const row = await one(
    `INSERT INTO product_fitment (id, product_id, make, model, confidence) VALUES ($1,$2,$3,$4,'certain')
     ON CONFLICT (product_id, make, model) DO NOTHING RETURNING *`,
    [newId(), productId, make, model || ''],
  )
  if (!row) return res.status(409).json({ error: 'already_exists' })
  res.json({ id: row.id, make: row.make, model: row.model || undefined, confidence: row.confidence })
})

adminRouter.delete('/fitment/:id', requireMainAdmin, async (req, res) => {
  await query('DELETE FROM product_fitment WHERE id = $1', [req.params.id])
  res.json({ ok: true })
})

// ---- fitment suggestions (auto-matched from ravenol_fitment_raw, see scripts/match_ravenol_fitment.mjs) ----
// Always human-reviewed here before landing in product_fitment — see schema.sql comment.

adminRouter.get('/fitment-suggestions', requireMainAdmin, async (req, res) => {
  const confidence = req.query.confidence === 'certain' || req.query.confidence === 'questionable' ? req.query.confidence : null
  const page = Math.max(1, parseInt(req.query.page, 10) || 1)
  // Grouping the review UI by car (make) rather than by product means the frontend needs the
  // whole confidence tier at once to group correctly, not just one page of it — 2000 comfortably
  // covers realistic tier sizes (low thousands) without needing real pagination for this view.
  const pageSize = Math.max(1, Math.min(2000, parseInt(req.query.pageSize, 10) || 30))
  const offset = (page - 1) * pageSize

  const where = [`fs.status = 'pending'`]
  const params = []
  if (confidence) {
    params.push(confidence)
    where.push(`fs.confidence = $${params.length}`)
  }
  const whereSql = `WHERE ${where.join(' AND ')}`

  const countRow = await one(`SELECT count(*)::int AS total FROM fitment_suggestions fs ${whereSql}`, params)
  // product_oil_specs is display/filter-only here (see project-sportavto35-vin-search memory: a
  // shadow-mode run against the 897 approved rows showed comparing an oil's own SAE/ACEA/API
  // against RAVENOL's sample produces ~31% false "mismatches" — RAVENOL's data is a sample of what
  // THEY recommend, not an exhaustive per-engine requirement). fitment itself stays OEM-only.
  const rows = await many(
    `SELECT fs.id, fs.make, fs.model, fs.matched_codes, fs.oil_approvals, fs.vehicle_approvals, fs.confidence, fs.source,
            p.id AS product_id, p.title, p.sku, p.brand,
            s.sae, s.acea, s.api, s.ilsac, s.jaso, s.dexos
     FROM fitment_suggestions fs
     JOIN products p ON p.id = fs.product_id
     LEFT JOIN product_oil_specs s ON s.product_id = p.id
     ${whereSql} ORDER BY fs.make, p.title LIMIT ${pageSize} OFFSET ${offset}`,
    params,
  )
  const counts = await one(
    `SELECT count(*) FILTER (WHERE confidence='certain') AS certain, count(*) FILTER (WHERE confidence='questionable') AS questionable
     FROM fitment_suggestions WHERE status='pending'`,
  )

  res.json({
    items: rows.map((r) => ({
      id: r.id,
      make: r.make,
      model: r.model || undefined,
      matchedCodes: r.matched_codes,
      oilApprovals: r.oil_approvals,
      vehicleApprovals: r.vehicle_approvals,
      confidence: r.confidence,
      source: r.source,
      product: { id: r.product_id, title: r.title, sku: r.sku, brand: r.brand },
      specs: { sae: r.sae ?? undefined, acea: r.acea ?? [], api: r.api ?? [], ilsac: r.ilsac ?? [], jaso: r.jaso ?? [], dexos: r.dexos ?? [] },
    })),
    total: countRow.total,
    page,
    pageSize,
    counts: { certain: Number(counts.certain), questionable: Number(counts.questionable) },
  })
})

adminRouter.post('/fitment-suggestions/:id/approve', requireMainAdmin, async (req, res) => {
  const suggestion = await one(`SELECT * FROM fitment_suggestions WHERE id = $1 AND status = 'pending'`, [req.params.id])
  if (!suggestion) return res.status(404).json({ error: 'not_found' })
  await query(
    `INSERT INTO product_fitment (id, product_id, make, model, confidence) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (product_id, make, model) DO UPDATE SET confidence = EXCLUDED.confidence`,
    [newId(), suggestion.product_id, suggestion.make, suggestion.model || '', suggestion.confidence],
  )
  await query(`UPDATE fitment_suggestions SET status='approved', reviewed_at=now() WHERE id=$1`, [req.params.id])
  res.json({ ok: true })
})

adminRouter.post('/fitment-suggestions/:id/reject', requireMainAdmin, async (req, res) => {
  await query(`UPDATE fitment_suggestions SET status='rejected', reviewed_at=now() WHERE id=$1 AND status='pending'`, [req.params.id])
  res.json({ ok: true })
})

// ---- orders ----

adminRouter.get('/orders', async (req, res) => {
  const rows = await many(
    `SELECT o.*, u.email AS user_email, u.name AS user_name FROM orders o
     JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 200`,
  )
  res.json(
    rows.map((o) => ({
      id: o.id,
      number: o.number,
      date: String(o.date),
      status: o.status,
      total: o.total,
      deliveryMethod: o.delivery_method,
      address: o.address ?? undefined,
      paymentStatus: o.payment_status,
      userEmail: o.user_email,
      userName: o.user_name,
    })),
  )
})

adminRouter.get('/orders/:id', async (req, res) => {
  const o = await one(
    `SELECT o.*, u.email AS user_email, u.name AS user_name, u.phone AS user_phone,
            sh.name AS shop_name, sh.address AS shop_address
     FROM orders o
     JOIN users u ON u.id = o.user_id
     LEFT JOIN shops sh ON sh.id = o.shop_id
     WHERE o.id = $1`,
    [req.params.id],
  )
  if (!o) return res.status(404).json({ error: 'not_found' })
  const items = await many('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [req.params.id])
  res.json({
    id: o.id,
    number: o.number,
    date: String(o.date),
    status: o.status,
    total: o.total,
    deliveryMethod: o.delivery_method,
    address: o.address ?? undefined,
    shopName: o.shop_name ?? undefined,
    shopAddress: o.shop_address ?? undefined,
    paymentMethod: o.payment_method ?? undefined,
    paymentStatus: o.payment_status,
    paymentId: o.payment_id ?? undefined,
    paidAt: o.paid_at ?? undefined,
    bonusesUsed: o.bonuses_used,
    promoCode: o.promo_code ?? undefined,
    userEmail: o.user_email,
    userName: o.user_name ?? undefined,
    userPhone: o.user_phone ?? undefined,
    items: items.map((i) => ({
      id: i.id,
      productId: i.product_id ?? undefined,
      title: i.title,
      sku: i.sku ?? undefined,
      image: i.image ?? undefined,
      quantity: i.quantity,
      price: i.price,
    })),
  })
})

adminRouter.patch('/orders/:id', requireMainAdmin, async (req, res) => {
  const { status } = req.body || {}
  const allowed = ['new', 'processing', 'ready', 'shipped', 'completed', 'cancelled']
  if (!allowed.includes(status)) return res.status(400).json({ error: 'invalid_status' })

  const existing = await one('SELECT status FROM orders WHERE id = $1', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'not_found' })
  await query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id])

  // Order just got accepted into work — queue the stock decrement for 1C (see oneCSync.js).
  // Guarded so re-saving/patching other fields on an already-processing order doesn't re-queue.
  if (status === 'processing' && existing.status !== 'processing') {
    const items = await many('SELECT product_id, sku, quantity FROM order_items WHERE order_id = $1', [req.params.id])
    await queueStockDecrement(req.params.id, items)
  }

  res.json({ ok: true })
})

// ---- bookings ----

function toAdminBooking(b) {
  return {
    id: b.id,
    date: String(b.date),
    time: b.time,
    status: b.status,
    contactName: b.contact_name,
    contactPhone: b.contact_phone,
    comment: b.comment ?? undefined,
    userId: b.user_id,
    userEmail: b.user_email,
    serviceId: b.service_id ?? undefined,
    serviceTitle: b.service_title ?? undefined,
    serviceDurationMinutes: b.service_duration ?? undefined,
    servicePriceFrom: b.service_price_from ?? undefined,
    shopId: b.shop_id ?? undefined,
    shopName: b.shop_name ?? undefined,
    masterId: b.master_id ?? undefined,
    masterName: b.master_name ?? undefined,
    vehicle: b.vehicle_id
      ? {
          id: b.vehicle_id,
          make: b.vehicle_make ?? undefined,
          model: b.vehicle_model ?? undefined,
          year: b.vehicle_year ?? undefined,
          plate: b.vehicle_plate ?? undefined,
          vin: b.vehicle_vin ?? undefined,
          mileage: b.vehicle_mileage ?? undefined,
          engine: b.vehicle_engine ?? undefined,
          transmission: b.vehicle_transmission ?? undefined,
        }
      : undefined,
    hasUnreadMessage: (b.unread_count ?? 0) > 0,
    unreadCount: Number(b.unread_count ?? 0),
    createdAt: b.created_at,
  }
}

function toBookingNote(n) {
  return {
    id: n.id,
    body: n.body,
    createdAt: n.created_at,
    authorName: n.author_name ?? undefined,
  }
}

// Audit trail entry (status change, master reassignment, reschedule) — stored separately from
// booking_messages (the human chat) but merged into the same timeline when a booking is opened,
// so "Мастер изменён" reads inline with the conversation instead of being a hidden side-channel.
async function logBookingEvent(bookingId, type, message, actorName, actorId) {
  await query('INSERT INTO booking_events (id, booking_id, type, message, actor_name, actor_id) VALUES ($1,$2,$3,$4,$5,$6)', [
    newId(),
    bookingId,
    type,
    message,
    actorName ?? null,
    actorId ?? null,
  ])
}


// The admin booking row shape (joins service/branch/master/vehicle + unread count), shared by the
// admin list and the «Режим мастера» terminal endpoints.
async function listBookings(where, params, tail) {
  return many(
    `SELECT b.*, u.email AS user_email, s.title AS service_title, COALESCE(b.duration_override_minutes, se.duration_minutes, s.duration_minutes) AS service_duration,
            COALESCE(se.price_from, s.price_from) AS service_price_from, sh.name AS shop_name, m.full_name AS master_name,
            v.make AS vehicle_make, v.model AS vehicle_model, v.year AS vehicle_year, v.plate AS vehicle_plate, v.vin AS vehicle_vin,
            v.mileage AS vehicle_mileage, v.engine AS vehicle_engine, v.transmission AS vehicle_transmission,
            (SELECT count(*) FROM booking_messages bm WHERE bm.booking_id = b.id AND bm.sender_type = 'customer'
                AND bm.created_at > COALESCE(b.staff_read_at, '-infinity')
            ) AS unread_count
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     LEFT JOIN service_types s ON s.id = b.service_id
     LEFT JOIN service_shop_effective se ON se.service_id = b.service_id AND se.shop_id = b.shop_id
     LEFT JOIN shops sh ON sh.id = b.shop_id
     LEFT JOIN admin_users m ON m.id = b.master_id
     LEFT JOIN vehicles v ON v.id = b.vehicle_id
     ${where}
     ${tail}`,
    params,
  )
}

adminRouter.get('/bookings', async (req, res) => {
  const conditions = []
  const params = []
  const push = (sql, value) => {
    params.push(value)
    conditions.push(sql.replace('?', `$${params.length}`))
  }

  if (req.admin.role === 'sto_admin') push('b.shop_id = ?', req.admin.shop_id)
  if (req.admin.role === 'master') {
    push('b.shop_id = ?', req.admin.shop_id)
    push('b.master_id = ?', req.admin.id)
  }
  if (req.query.date) push('b.date = ?', req.query.date)
  if (req.query.from) push('b.date >= ?', req.query.from)
  if (req.query.to) push('b.date <= ?', req.query.to)
  if (req.query.shopId && req.admin.role !== 'sto_admin' && req.admin.role !== 'master') {
    push('b.shop_id = ?', req.query.shopId)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const rows = await listBookings(where, params, 'ORDER BY b.date DESC, b.time DESC LIMIT 500')
  res.json(rows.map(toAdminBooking))
})

// Call-center/admin bookings are made on behalf of a caller who may not have a site account yet.
// We key guest users by phone and synthesize a placeholder email so they still fit the users table,
// which OTP login keys on email; if the same person later signs up for real, they'll get a second
// user row for now rather than being merged into this guest one.
async function findOrCreateGuestUser(phone, name) {
  const digits = String(phone).replace(/\D/g, '')
  const existing = await one('SELECT * FROM users WHERE phone = $1', [phone])
  if (existing) return existing
  const id = newId()
  const email = `guest.${digits || id}@guest.sportavto35.local`
  await query('INSERT INTO users (id, email, name, phone) VALUES ($1,$2,$3,$4)', [id, email, name ?? null, phone])
  return one('SELECT * FROM users WHERE id = $1', [id])
}

adminRouter.post('/bookings', async (req, res) => {
  if (!['admin', 'call_center', 'sto_admin'].includes(req.admin.role)) {
    return res.status(403).json({ error: 'forbidden' })
  }
  const b = req.body || {}
  if (req.admin.role === 'sto_admin' && b.shopId !== req.admin.shop_id) {
    return res.status(403).json({ error: 'forbidden' })
  }
  if (!b.shopId || !b.serviceId || !b.date || !b.time || !b.contactPhone) {
    return res.status(400).json({ error: 'invalid_request' })
  }
  if (b.masterId) {
    if (!(await isMasterInShop(b.masterId, b.shopId))) return res.status(400).json({ error: 'invalid_master' })
  }

  const user = await findOrCreateGuestUser(b.contactPhone, b.contactName)
  const id = newId()
  await query(
    `INSERT INTO bookings (id, user_id, service_id, shop_id, master_id, date, time, status, contact_name, contact_phone, comment, created_by_admin_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,$11)`,
    [id, user.id, b.serviceId, b.shopId, b.masterId ?? null, b.date, b.time, b.contactName ?? null, b.contactPhone, b.comment ?? null, req.admin.id],
  )
  const row = await one(
    `SELECT b.*, u.email AS user_email, s.title AS service_title, COALESCE(b.duration_override_minutes, se.duration_minutes, s.duration_minutes) AS service_duration,
            COALESCE(se.price_from, s.price_from) AS service_price_from, sh.name AS shop_name, m.full_name AS master_name,
            v.make AS vehicle_make, v.model AS vehicle_model, v.year AS vehicle_year, v.plate AS vehicle_plate, v.vin AS vehicle_vin
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     LEFT JOIN service_types s ON s.id = b.service_id
     LEFT JOIN service_shop_effective se ON se.service_id = b.service_id AND se.shop_id = b.shop_id
     LEFT JOIN shops sh ON sh.id = b.shop_id
     LEFT JOIN admin_users m ON m.id = b.master_id
     LEFT JOIN vehicles v ON v.id = b.vehicle_id
     WHERE b.id = $1`,
    [id],
  )
  await logBookingEvent(row.id, 'created', `Запись создана: ${row.date} ${row.time}${row.service_title ? `, ${row.service_title}` : ''}`, req.admin.full_name || req.admin.username, req.admin.id)
  res.status(201).json(toAdminBooking(row))

  if (row.user_email && !row.user_email.endsWith('@guest.sportavto35.local')) {
    getSiteSettings().then((settings) => {
      if (!settings.notify_booking_email) return
      sendBookingConfirmationEmail(row.user_email, {
        serviceTitle: row.service_title ?? 'Услуга',
        shopName: row.shop_name ?? '',
        shopAddress: '',
        date: String(row.date),
        time: row.time,
      }).catch((err) => console.error('booking confirmation email failed:', err.message))
    })
  }
})

// Real per-client visit stats for the booking detail panel — computed from actual bookings,
// not stored/cached, since booking volume is low enough that this is cheap.
adminRouter.get('/clients/:userId/stats', async (req, res) => {
  const user = await one('SELECT bonus_balance FROM users WHERE id = $1', [req.params.userId])
  if (!user) return res.status(404).json({ error: 'not_found' })
  const agg = await one(
    `SELECT count(*)::int AS total_visits,
            count(*) FILTER (WHERE status = 'no_show')::int AS no_shows,
            max(date) FILTER (WHERE status IN ('arrived', 'completed')) AS last_visit_date
     FROM bookings WHERE user_id = $1`,
    [req.params.userId],
  )
  res.json({
    totalVisits: agg.total_visits,
    noShows: agg.no_shows,
    lastVisitDate: agg.last_visit_date ? String(agg.last_visit_date) : undefined,
    bonusBalance: user.bonus_balance,
  })
})

async function loadBookingForScope(req) {
  const booking = await one('SELECT * FROM bookings WHERE id = $1', [req.params.id])
  if (!booking) return { booking: null, allowed: false }
  if (req.admin.role === 'admin' || req.admin.role === 'call_center') return { booking, allowed: true }
  if (req.admin.role === 'sto_admin') return { booking, allowed: booking.shop_id === req.admin.shop_id }
  if (req.admin.role === 'master') {
    return { booking, allowed: booking.shop_id === req.admin.shop_id && booking.master_id === req.admin.id }
  }
  return { booking, allowed: false }
}

const STATUS_LABELS_RU = {
  pending: 'Ожидание',
  confirmed: 'Подтверждена',
  arrived: 'Клиент приехал',
  in_progress: 'В работе',
  no_show: 'Не приехал',
  completed: 'Готово',
  cancelled: 'Отменена',
}
// Master can move their own booking through the "doing the job" states unconditionally; the
// dispatch/approval states (confirm, cancel, no-show, "new") stay with admin/sto_admin — matches
// the business's real workflow where a master shouldn't be the one confirming or cancelling a
// booking that was scheduled for them by the front desk.
const MASTER_ALLOWED_STATUSES = ['arrived', 'in_progress', 'completed']

adminRouter.patch('/bookings/:id', async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed) return res.status(403).json({ error: 'forbidden' })

  const { status, masterId, date, time, durationMinutes, comment } = req.body || {}
  const actorName = req.admin.full_name || req.admin.username

  if (masterId !== undefined && req.admin.role !== 'admin' && req.admin.role !== 'sto_admin') {
    return res.status(403).json({ error: 'forbidden' })
  }
  if (comment !== undefined && req.admin.role === 'master') {
    return res.status(403).json({ error: 'forbidden' })
  }
  let newMaster = null
  if (masterId) {
    newMaster = await one("SELECT * FROM admin_users WHERE id = $1 AND role = 'master'", [masterId])
    if (!newMaster || !(await isMasterInShop(newMaster.id, booking.shop_id))) return res.status(400).json({ error: 'invalid_master' })
  }
  if ((date !== undefined || time !== undefined) && req.admin.role === 'master') {
    return res.status(403).json({ error: 'forbidden' })
  }
  // Dragging a booking block's edge to resize it is a dispatch action (like reschedule), not
  // something a master should be able to do to their own booking unsupervised.
  if (durationMinutes !== undefined && req.admin.role === 'master') {
    return res.status(403).json({ error: 'forbidden' })
  }
  if (durationMinutes !== undefined && (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 480)) {
    return res.status(400).json({ error: 'invalid_duration' })
  }
  if (status !== undefined && req.admin.role === 'master' && !MASTER_ALLOWED_STATUSES.includes(status)) {
    return res.status(403).json({ error: 'forbidden' })
  }

  const targetMasterId = masterId !== undefined ? masterId : booking.master_id
  const targetDate = date !== undefined ? date : String(booking.date)
  const targetTime = time !== undefined ? time : booking.time

  if ((date !== undefined || time !== undefined || masterId !== undefined || durationMinutes !== undefined) && targetMasterId) {
    const service = await serviceInShop(booking.service_id, booking.shop_id)
    const targetDuration = durationMinutes !== undefined ? durationMinutes : booking.duration_override_minutes || service?.duration_minutes || 60
    const free = await isMasterFree({
      masterId: targetMasterId,
      date: targetDate,
      time: targetTime,
      durationMinutes: targetDuration,
      excludeBookingId: booking.id,
      shopId: booking.shop_id,
    })
    if (!free) return res.status(409).json({ error: 'slot_taken' })
  }

  if (status !== undefined) {
    const allowedStatuses = Object.keys(STATUS_LABELS_RU)
    if (!allowedStatuses.includes(status)) return res.status(400).json({ error: 'invalid_status' })
    await query('UPDATE bookings SET status = $1 WHERE id = $2', [status, req.params.id])
    if (status !== booking.status) {
      await logBookingEvent(booking.id, 'status', `Статус записи изменён: ${STATUS_LABELS_RU[booking.status] ?? booking.status} → ${STATUS_LABELS_RU[status] ?? status}`, actorName, req.admin.id)
    }
  }
  if (masterId !== undefined && masterId !== booking.master_id) {
    const oldMaster = booking.master_id ? await one('SELECT full_name, username FROM admin_users WHERE id = $1', [booking.master_id]) : null
    const oldName = oldMaster ? oldMaster.full_name || oldMaster.username : 'не назначен'
    const newName = newMaster ? newMaster.full_name || newMaster.username : 'не назначен'
    await logBookingEvent(booking.id, 'master', `Мастер записи изменён: ${oldName} → ${newName}`, actorName, req.admin.id)
  }
  if (masterId !== undefined) {
    await query('UPDATE bookings SET master_id = $1 WHERE id = $2', [masterId, req.params.id])
  }
  if ((date !== undefined && date !== String(booking.date)) || (time !== undefined && time !== booking.time)) {
    await logBookingEvent(booking.id, 'reschedule', `Запись перенесена: ${String(booking.date)} ${booking.time} → ${targetDate} ${targetTime}`, actorName, req.admin.id)
  }
  if (date !== undefined || time !== undefined) {
    await query('UPDATE bookings SET date = $1, time = $2 WHERE id = $3', [targetDate, targetTime, req.params.id])
  }
  if (durationMinutes !== undefined) {
    const service = await serviceInShop(booking.service_id, booking.shop_id)
    const before = booking.duration_override_minutes || service?.duration_minutes || 60
    if (durationMinutes !== before) {
      await logBookingEvent(booking.id, 'duration', `Длительность записи изменена: ${before} мин → ${durationMinutes} мин`, actorName, req.admin.id)
    }
    await query('UPDATE bookings SET duration_override_minutes = $1 WHERE id = $2', [durationMinutes, req.params.id])
  }
  if (comment !== undefined && comment !== (booking.comment ?? '')) {
    await query('UPDATE bookings SET comment = $1 WHERE id = $2', [comment || null, req.params.id])
    await logBookingEvent(booking.id, 'comment', 'Комментарий к записи изменён', actorName, req.admin.id)
  }

  res.json({ ok: true })
})

adminRouter.delete('/bookings/:id', async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed || req.admin.role === 'master') return res.status(403).json({ error: 'forbidden' })
  await query('DELETE FROM bookings WHERE id = $1', [req.params.id])
  // The booking's own event log is deleted with it (cascade), so the deletion goes to the audit log.
  await logAudit(req.admin, {
    shopId: booking.shop_id,
    entity: 'booking',
    entityId: booking.id,
    message: `Удалена запись ${booking.contact_name ?? ''} на ${booking.date} ${booking.time}`.replace('  ', ' '),
  })
  res.json({ ok: true })
})

// Edits the vehicle already linked to this booking (if any); if the booking has none yet, a new
// vehicle row is created for the booking's client and linked. Never creates a duplicate vehicle
// for a client that already has one attached to this booking.
adminRouter.patch('/bookings/:id/vehicle', async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed || req.admin.role === 'master') return res.status(403).json({ error: 'forbidden' })

  const b = req.body || {}
  const fields = ['make', 'model', 'year', 'plate', 'vin', 'mileage', 'engine', 'transmission']
  const actorName = req.admin.full_name || req.admin.username

  let vehicleId = booking.vehicle_id
  if (vehicleId) {
    await query(
      `UPDATE vehicles SET make=$1, model=$2, year=$3, plate=$4, vin=$5, mileage=$6, engine=$7, transmission=$8 WHERE id=$9`,
      [b.make ?? null, b.model ?? null, b.year ?? null, b.plate ?? null, b.vin ?? null, b.mileage ?? null, b.engine ?? null, b.transmission ?? null, vehicleId],
    )
  } else {
    vehicleId = newId()
    await query(
      `INSERT INTO vehicles (id, user_id, make, model, year, plate, vin, mileage, engine, transmission)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [vehicleId, booking.user_id, b.make ?? null, b.model ?? null, b.year ?? null, b.plate ?? null, b.vin ?? null, b.mileage ?? null, b.engine ?? null, b.transmission ?? null],
    )
    await query('UPDATE bookings SET vehicle_id = $1 WHERE id = $2', [vehicleId, booking.id])
  }
  await logBookingEvent(booking.id, 'vehicle', 'Данные автомобиля изменены', actorName, req.admin.id)

  const row = await one(
    'SELECT id, make, model, year, plate, vin, mileage, engine, transmission FROM vehicles WHERE id = $1',
    [vehicleId],
  )
  res.json({ vehicle: row, fields })
})

// Full visit history for a client (used by the booking-detail card's "История посещений").
adminRouter.get('/clients/:userId/history', async (req, res) => {
  const user = await one('SELECT id FROM users WHERE id = $1', [req.params.userId])
  if (!user) return res.status(404).json({ error: 'not_found' })
  const rows = await many(
    `SELECT b.id, b.date, b.time, b.status, s.title AS service_title, s.price_from AS service_price_from,
            sh.name AS shop_name, m.full_name AS master_name
     FROM bookings b
     LEFT JOIN service_types s ON s.id = b.service_id
     LEFT JOIN service_shop_effective se ON se.service_id = b.service_id AND se.shop_id = b.shop_id
     LEFT JOIN shops sh ON sh.id = b.shop_id
     LEFT JOIN admin_users m ON m.id = b.master_id
     WHERE b.user_id = $1
     ORDER BY b.date DESC, b.time DESC
     LIMIT 100`,
    [req.params.userId],
  )
  res.json({
    visits: rows.map((r) => ({
      id: r.id,
      date: String(r.date),
      time: r.time,
      status: r.status,
      serviceTitle: r.service_title ?? undefined,
      servicePriceFrom: r.service_price_from ?? undefined,
      shopName: r.shop_name ?? undefined,
      masterName: r.master_name ?? undefined,
    })),
  })
})

// Internal staff-only notes thread on a booking (not sent to the client — no messaging channel wired up).
adminRouter.get('/bookings/:id/notes', async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed) return res.status(403).json({ error: 'forbidden' })
  const rows = await many(
    `SELECT n.*, a.full_name AS author_name, a.username AS author_username
     FROM booking_notes n
     LEFT JOIN admin_users a ON a.id = n.admin_id
     WHERE n.booking_id = $1
     ORDER BY n.created_at ASC`,
    [req.params.id],
  )
  res.json(rows.map((n) => toBookingNote({ ...n, author_name: n.author_name ?? n.author_username })))
})

adminRouter.post('/bookings/:id/notes', async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed) return res.status(403).json({ error: 'forbidden' })
  const body = String(req.body?.body ?? '').trim()
  if (!body) return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  await query('INSERT INTO booking_notes (id, booking_id, admin_id, body) VALUES ($1,$2,$3,$4)', [
    id,
    req.params.id,
    req.admin.id,
    body,
  ])
  const row = await one(
    `SELECT n.*, a.full_name AS author_name, a.username AS author_username FROM booking_notes n
     LEFT JOIN admin_users a ON a.id = n.admin_id WHERE n.id = $1`,
    [id],
  )
  res.status(201).json(toBookingNote({ ...row, author_name: row.author_name ?? row.author_username }))
})

// ---- articles ----

function toArticle(a) {
  return {
    id: a.id,
    slug: a.slug,
    title: a.title,
    excerpt: a.excerpt ?? '',
    category: a.category ?? '',
    image: a.image,
    date: String(a.date),
    content: a.content ?? '',
    relatedProductSkus: a.related_product_skus,
    relatedServiceSlug: a.related_service_slug ?? undefined,
  }
}

adminRouter.get('/articles', async (req, res) => {
  const rows = await many('SELECT * FROM articles ORDER BY date DESC')
  res.json(rows.map(toArticle))
})

adminRouter.post('/articles', requireMainAdmin, async (req, res) => {
  const b = req.body || {}
  if (!b.slug || !b.title) return res.status(400).json({ error: 'slug_and_title_required' })
  const id = newId()
  await query(
    `INSERT INTO articles (id, slug, title, excerpt, category, image, date, content, related_product_skus, related_service_slug)
     VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7, CURRENT_DATE),$8,$9,$10)`,
    [id, b.slug, b.title, b.excerpt ?? '', b.category ?? '', b.image ?? null, b.date ?? null, b.content ?? '',
      JSON.stringify(b.relatedProductSkus ?? []), b.relatedServiceSlug ?? null],
  )
  const row = await one('SELECT * FROM articles WHERE id = $1', [id])
  res.status(201).json(toArticle(row))
})

adminRouter.patch('/articles/:id', requireMainAdmin, async (req, res) => {
  const existing = await one('SELECT * FROM articles WHERE id = $1', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'not_found' })
  const b = req.body || {}
  const next = {
    slug: b.slug ?? existing.slug,
    title: b.title ?? existing.title,
    excerpt: b.excerpt ?? existing.excerpt,
    category: b.category ?? existing.category,
    image: b.image ?? existing.image,
    date: b.date ?? existing.date,
    content: b.content ?? existing.content,
    related_product_skus: b.relatedProductSkus ? JSON.stringify(b.relatedProductSkus) : JSON.stringify(existing.related_product_skus),
    related_service_slug: b.relatedServiceSlug !== undefined ? b.relatedServiceSlug : existing.related_service_slug,
  }
  await query(
    `UPDATE articles SET slug=$1, title=$2, excerpt=$3, category=$4, image=$5, date=$6, content=$7,
       related_product_skus=$8, related_service_slug=$9, updated_at=now() WHERE id=$10`,
    [next.slug, next.title, next.excerpt, next.category, next.image, next.date, next.content,
      next.related_product_skus, next.related_service_slug, req.params.id],
  )
  const row = await one('SELECT * FROM articles WHERE id = $1', [req.params.id])
  res.json(toArticle(row))
})

adminRouter.delete('/articles/:id', requireMainAdmin, async (req, res) => {
  await query('DELETE FROM articles WHERE id = $1', [req.params.id])
  res.json({ ok: true })
})

// ---- offers ----

function toOffer(o) {
  return {
    id: o.id,
    title: o.title,
    description: o.description ?? '',
    type: o.type,
    discount: o.discount ?? '',
    image: o.image,
    validUntil: o.valid_until ? String(o.valid_until) : undefined,
  }
}

adminRouter.get('/offers', async (req, res) => {
  const rows = await many('SELECT * FROM offers ORDER BY valid_until ASC NULLS LAST')
  res.json(rows.map(toOffer))
})

adminRouter.post('/offers', requireMainAdmin, async (req, res) => {
  const b = req.body || {}
  if (!b.title) return res.status(400).json({ error: 'title_required' })
  const id = newId()
  await query(
    `INSERT INTO offers (id, title, description, type, discount, image, valid_until) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, b.title, b.description ?? '', b.type ?? 'seasonal', b.discount ?? '', b.image ?? null, b.validUntil ?? null],
  )
  const row = await one('SELECT * FROM offers WHERE id = $1', [id])
  res.status(201).json(toOffer(row))
})

adminRouter.patch('/offers/:id', requireMainAdmin, async (req, res) => {
  const existing = await one('SELECT * FROM offers WHERE id = $1', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'not_found' })
  const b = req.body || {}
  const next = {
    title: b.title ?? existing.title,
    description: b.description ?? existing.description,
    type: b.type ?? existing.type,
    discount: b.discount ?? existing.discount,
    image: b.image ?? existing.image,
    valid_until: b.validUntil !== undefined ? b.validUntil : existing.valid_until,
  }
  await query(
    `UPDATE offers SET title=$1, description=$2, type=$3, discount=$4, image=$5, valid_until=$6, updated_at=now() WHERE id=$7`,
    [next.title, next.description, next.type, next.discount, next.image, next.valid_until, req.params.id],
  )
  const row = await one('SELECT * FROM offers WHERE id = $1', [req.params.id])
  res.json(toOffer(row))
})

adminRouter.delete('/offers/:id', requireMainAdmin, async (req, res) => {
  await query('DELETE FROM offers WHERE id = $1', [req.params.id])
  res.json({ ok: true })
})

// ---- site settings ----

function toAdminSettings(s) {
  return {
    companyName: s.company_name,
    phone: s.phone,
    email: s.email ?? undefined,
    vkUrl: s.vk_url ?? undefined,
    telegramUrl: s.telegram_url ?? undefined,
    whatsappUrl: s.whatsapp_url ?? undefined,
    maxUrl: s.max_url ?? undefined,
    notifyOrderEmail: s.notify_order_email,
    notifyBookingEmail: s.notify_booking_email,
    yookassaEnabled: s.yookassa_enabled,
    yookassaShopId: s.yookassa_shop_id ?? undefined,
    yookassaSecretConfigured: Boolean(s.yookassa_secret_key),
    scheduleDefaultStart: s.schedule_default_start?.slice(0, 5),
    scheduleDefaultEnd: s.schedule_default_end?.slice(0, 5),
    scheduleMinRestHours: s.schedule_min_rest_hours,
    scheduleWorkDays: s.schedule_work_days,
  }
}

adminRouter.get('/settings', async (req, res) => {
  if (req.admin.role !== 'admin') return res.status(403).json({ error: 'forbidden' })
  res.json(toAdminSettings(await getSiteSettings()))
})

adminRouter.patch('/settings', async (req, res) => {
  if (req.admin.role !== 'admin') return res.status(403).json({ error: 'forbidden' })
  const existing = await getSiteSettings()
  const b = req.body || {}
  const next = {
    company_name: b.companyName ?? existing.company_name,
    phone: b.phone ?? existing.phone,
    email: b.email !== undefined ? b.email : existing.email,
    vk_url: b.vkUrl !== undefined ? b.vkUrl : existing.vk_url,
    telegram_url: b.telegramUrl !== undefined ? b.telegramUrl : existing.telegram_url,
    whatsapp_url: b.whatsappUrl !== undefined ? b.whatsappUrl : existing.whatsapp_url,
    max_url: b.maxUrl !== undefined ? b.maxUrl : existing.max_url,
    notify_order_email: b.notifyOrderEmail !== undefined ? b.notifyOrderEmail : existing.notify_order_email,
    notify_booking_email: b.notifyBookingEmail !== undefined ? b.notifyBookingEmail : existing.notify_booking_email,
    yookassa_enabled: b.yookassaEnabled !== undefined ? b.yookassaEnabled : existing.yookassa_enabled,
    yookassa_shop_id: b.yookassaShopId !== undefined ? b.yookassaShopId : existing.yookassa_shop_id,
    // Secret is never echoed back to the frontend (see toAdminSettings), so only overwrite it
    // when the admin actually typed a new one — an empty/absent field means "leave as is".
    yookassa_secret_key: b.yookassaSecretKey ? b.yookassaSecretKey : existing.yookassa_secret_key,
    schedule_default_start: b.scheduleDefaultStart ?? existing.schedule_default_start,
    schedule_default_end: b.scheduleDefaultEnd ?? existing.schedule_default_end,
    schedule_min_rest_hours: b.scheduleMinRestHours !== undefined ? Number(b.scheduleMinRestHours) : existing.schedule_min_rest_hours,
    schedule_work_days: Array.isArray(b.scheduleWorkDays) ? b.scheduleWorkDays : existing.schedule_work_days,
  }
  await query(
    `UPDATE site_settings SET company_name=$1, phone=$2, email=$3, vk_url=$4, telegram_url=$5, whatsapp_url=$6, max_url=$7, notify_order_email=$8, notify_booking_email=$9, yookassa_enabled=$10, yookassa_shop_id=$11, yookassa_secret_key=$12, schedule_default_start=$13, schedule_default_end=$14, schedule_min_rest_hours=$15, schedule_work_days=$16, updated_at=now() WHERE id=1`,
    [
      next.company_name, next.phone, next.email, next.vk_url, next.telegram_url, next.whatsapp_url, next.max_url,
      next.notify_order_email, next.notify_booking_email, next.yookassa_enabled, next.yookassa_shop_id, next.yookassa_secret_key,
      next.schedule_default_start, next.schedule_default_end, next.schedule_min_rest_hours, next.schedule_work_days,
    ],
  )
  res.json(toAdminSettings(await getSiteSettings()))
})

// ---- shop settings ----

function toAdminShop(s) {
  return {
    id: s.id,
    name: s.name,
    type: s.type,
    address: s.address,
    city: s.city,
    phone: s.phone,
    hours: s.hours,
    openTime: s.open_time?.slice(0, 5),
    closeTime: s.close_time?.slice(0, 5),
    slotStepMinutes: s.slot_step_minutes,
    onlineBookingEnabled: s.online_booking_enabled,
    bookingHorizonDays: s.booking_horizon_days,
  }
}

adminRouter.get('/shops', async (req, res) => {
  const rows =
    req.admin.role === 'sto_admin' || req.admin.role === 'master'
      ? await many('SELECT * FROM shops WHERE id = $1 ORDER BY name', [req.admin.shop_id])
      : await many('SELECT * FROM shops ORDER BY name')
  res.json(rows.map(toAdminShop))
})

adminRouter.patch('/shops/:id', async (req, res) => {
  if (req.admin.role !== 'admin' && !(req.admin.role === 'sto_admin' && req.admin.shop_id === req.params.id)) {
    return res.status(403).json({ error: 'forbidden' })
  }
  const existing = await one('SELECT * FROM shops WHERE id = $1', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'not_found' })
  const b = req.body || {}
  const next = {
    name: b.name ?? existing.name,
    address: b.address ?? existing.address,
    city: b.city ?? existing.city,
    phone: b.phone ?? existing.phone,
    hours: b.hours ?? existing.hours,
    open_time: b.openTime ?? existing.open_time,
    close_time: b.closeTime ?? existing.close_time,
    slot_step_minutes: b.slotStepMinutes ?? existing.slot_step_minutes,
    online_booking_enabled: typeof b.onlineBookingEnabled === 'boolean' ? b.onlineBookingEnabled : existing.online_booking_enabled,
    booking_horizon_days: Number.isInteger(b.bookingHorizonDays) && b.bookingHorizonDays >= 1 && b.bookingHorizonDays <= 90 ? b.bookingHorizonDays : existing.booking_horizon_days,
  }
  await query(
    `UPDATE shops SET name=$1, address=$2, city=$3, phone=$4, hours=$5, open_time=$6, close_time=$7, slot_step_minutes=$8,
       online_booking_enabled=$9, booking_horizon_days=$10 WHERE id=$11`,
    [next.name, next.address, next.city, next.phone, next.hours, next.open_time, next.close_time, next.slot_step_minutes, next.online_booking_enabled, next.booking_horizon_days, req.params.id],
  )
  const changed = [
    next.name !== existing.name && `название «${next.name}»`,
    next.address !== existing.address && `адрес «${next.address}»`,
    next.phone !== existing.phone && `телефон ${next.phone}`,
    (String(next.open_time).slice(0, 5) !== String(existing.open_time).slice(0, 5) || String(next.close_time).slice(0, 5) !== String(existing.close_time).slice(0, 5)) &&
      `часы ${String(next.open_time).slice(0, 5)}–${String(next.close_time).slice(0, 5)}`,
    next.slot_step_minutes !== existing.slot_step_minutes && `шаг записи ${next.slot_step_minutes} мин`,
    next.online_booking_enabled !== existing.online_booking_enabled && `онлайн-запись ${next.online_booking_enabled ? 'включена' : 'выключена'}`,
    next.booking_horizon_days !== existing.booking_horizon_days && `запись на ${next.booking_horizon_days} дн. вперёд`,
  ].filter(Boolean)
  if (changed.length) await logAudit(req.admin, { shopId: req.params.id, entity: 'shop', entityId: req.params.id, message: `Настройки филиала «${next.name}»: ${changed.join(', ')}` })
  const row = await one('SELECT * FROM shops WHERE id = $1', [req.params.id])
  res.json(toAdminShop(row))
})

// ---- 1С sync status + manual trigger, warehouse breakdown (server/src/warehouses.js) ----

adminRouter.get('/onec-sync/status', requireMainAdmin, async (req, res) => {
  const last = await one(`SELECT * FROM onec_sync_log ORDER BY started_at DESC LIMIT 1`)
  if (!last) return res.json({ lastRun: null })
  res.json({
    lastRun: {
      startedAt: last.started_at,
      finishedAt: last.finished_at,
      status: last.status,
      trigger: last.trigger,
      productsProcessed: last.products_processed,
      pricesUpdated: last.prices_updated,
      stockUpdated: last.stock_updated,
      errorsCount: last.errors_count,
      errorMessage: last.error_message,
    },
  })
})

// Runs the same import in-process, not a second copy of the script — the advisory lock inside
// runImport() means a manual click while the cron tick is mid-run just reports "already running"
// rather than racing it. Deliberately not awaited-with-a-short-timeout: a full run takes a few
// minutes (live 1C over the office-LAN tunnel), so the response only confirms it kicked off.
adminRouter.post('/onec-sync/run', requireMainAdmin, async (req, res) => {
  const { runImport } = await import('../../scripts/import_1c_odata.mjs')
  res.json({ started: true })
  runImport({ trigger: 'manual' }).catch((err) => console.error('manual onec-sync run failed:', err))
})

adminRouter.get('/warehouses', requireMainAdmin, async (req, res) => {
  const rows = await many(
    `SELECT warehouse_key, warehouse_name, count(*)::int AS product_count, sum(stock) AS total_stock, max(updated_at) AS updated_at
     FROM product_stock_by_warehouse GROUP BY warehouse_key, warehouse_name ORDER BY total_stock DESC`,
  )
  res.json(
    rows.map((r) => ({
      warehouseKey: r.warehouse_key,
      warehouseName: r.warehouse_name,
      productCount: r.product_count,
      totalStock: Number(r.total_stock),
      updatedAt: r.updated_at,
      isCustomerFacing: Boolean(CUSTOMER_WAREHOUSES[r.warehouse_key]),
    })),
  )
})

// ---- booking chat (client-visible, unlike booking_notes) ----

function toBookingMessage(m) {
  return {
    kind: 'message',
    id: m.id,
    senderType: m.sender_type,
    body: m.body,
    createdAt: m.created_at,
    authorName: m.author_name ?? undefined,
    attachmentUrl: m.attachment_url ?? undefined,
    attachmentType: m.attachment_type ?? undefined,
    attachmentName: m.attachment_name ?? undefined,
  }
}

function toBookingEvent(e) {
  return {
    kind: 'event',
    id: e.id,
    type: e.type,
    body: e.message,
    createdAt: e.created_at,
    authorName: e.actor_name ?? undefined,
  }
}

async function getBookingTimeline(bookingId) {
  const [messages, events] = await Promise.all([
    many(
      `SELECT m.*, a.full_name AS author_name, a.username AS author_username
       FROM booking_messages m LEFT JOIN admin_users a ON a.id = m.sender_admin_id
       WHERE m.booking_id = $1`,
      [bookingId],
    ),
    many('SELECT * FROM booking_events WHERE booking_id = $1', [bookingId]),
  ])
  const items = [
    ...messages.map((m) => toBookingMessage({ ...m, author_name: m.author_name ?? m.author_username })),
    ...events.map(toBookingEvent),
  ]
  items.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
  return items
}

adminRouter.get('/bookings/:id/messages', async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed) return res.status(403).json({ error: 'forbidden' })
  const timeline = await getBookingTimeline(req.params.id)
  await query('UPDATE bookings SET staff_read_at = now() WHERE id = $1', [req.params.id])
  res.json(timeline)
})

adminRouter.post('/bookings/:id/upload', chatUploadSingle, async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed) return res.status(403).json({ error: 'forbidden' })
  if (!req.file) return res.status(400).json({ error: 'invalid_file' })
  res.json({ url: `/img/uploads/${req.file.filename}`, type: attachmentTypeFor(req.file.mimetype), name: req.file.originalname })
})

adminRouter.post('/bookings/:id/messages', async (req, res) => {
  const { booking, allowed } = await loadBookingForScope(req)
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!allowed) return res.status(403).json({ error: 'forbidden' })
  const body = String(req.body?.body ?? '').trim()
  const { attachmentUrl, attachmentType, attachmentName } = req.body || {}
  if (!body && !attachmentUrl) return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  await query(
    'INSERT INTO booking_messages (id, booking_id, sender_type, sender_admin_id, body, attachment_url, attachment_type, attachment_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [id, req.params.id, 'staff', req.admin.id, body, attachmentUrl || null, attachmentType || null, attachmentName || null],
  )
  await query('UPDATE bookings SET staff_read_at = now() WHERE id = $1', [req.params.id])
  const row = await one(
    `SELECT m.*, a.full_name AS author_name, a.username AS author_username
     FROM booking_messages m LEFT JOIN admin_users a ON a.id = m.sender_admin_id WHERE m.id = $1`,
    [id],
  )
  res.status(201).json(toBookingMessage({ ...row, author_name: row.author_name ?? row.author_username }))

  // Fire-and-forget, same pattern as the booking/order confirmation emails — a slow or failing
  // push send should never hold up or fail the message itself.
  const pushBody = body || (attachmentType === 'image' ? '📷 Фото' : attachmentType === 'video' ? '🎥 Видео' : attachmentUrl ? '📎 Файл' : '')
  sendUserPush(booking.user_id, {
    title: 'Новое сообщение по записи',
    body: pushBody.length > 120 ? `${pushBody.slice(0, 117)}...` : pushBody,
    url: '/account/bookings',
  }).catch((err) => console.error('booking message push failed:', err))
})

// ---- categories (for product edit form) ----

adminRouter.get('/categories', async (req, res) => {
  const rows = await many('SELECT id, slug, title FROM categories ORDER BY title')
  res.json(rows)
})

// ---- push campaigns (главный админ only — role 'admin') ----

function requireMainAdmin(req, res, next) {
  if (req.admin.role !== 'admin') return res.status(403).json({ error: 'forbidden' })
  next()
}

const WEEKDAY_LABELS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота']

function toPushCampaign(c) {
  return {
    id: c.id,
    title: c.title,
    body: c.body,
    imageUrl: c.image_url ?? undefined,
    clickUrl: c.click_url ?? undefined,
    audience: c.audience,
    scheduleType: c.schedule_type,
    weekday: c.weekday ?? undefined,
    weekdayLabel: c.weekday != null ? WEEKDAY_LABELS[c.weekday] : undefined,
    sendTime: c.send_time?.slice(0, 5) ?? undefined,
    active: c.active,
    lastSentAt: c.last_sent_at ?? undefined,
    lastSentCount: c.last_sent_count ?? undefined,
    createdAt: c.created_at,
  }
}

// Personal opt-in (any staff role, not just the main admin — unlike the campaign-constructor
// routes below) so a customer's chat message can push straight to whoever handles it.
adminRouter.post('/push/subscribe', async (req, res) => {
  const { endpoint, keys } = req.body || {}
  if (!endpoint || !keys?.p256dh || !keys?.auth) return res.status(400).json({ error: 'invalid_request' })
  await query(
    `INSERT INTO admin_push_subscriptions (id, admin_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (endpoint) DO UPDATE SET admin_id = $2, p256dh = $4, auth = $5`,
    [newId(), req.admin.id, endpoint, keys.p256dh, keys.auth],
  )
  res.json({ ok: true })
})

adminRouter.post('/push/unsubscribe', async (req, res) => {
  const { endpoint } = req.body || {}
  if (endpoint) await query('DELETE FROM admin_push_subscriptions WHERE endpoint = $1', [endpoint])
  res.json({ ok: true })
})

adminRouter.get('/push/subscriber-counts', requireMainAdmin, async (req, res) => {
  res.json({
    all: await countSubscribersForAudience('all'),
    hasCard: await countSubscribersForAudience('has_card'),
    consented: await countSubscribersForAudience('consented'),
  })
})

adminRouter.get('/push/campaigns', requireMainAdmin, async (req, res) => {
  const rows = await many('SELECT * FROM push_campaigns ORDER BY created_at DESC')
  res.json(rows.map(toPushCampaign))
})

adminRouter.post('/push/campaigns', requireMainAdmin, async (req, res) => {
  const b = req.body || {}
  if (!b.title || !b.body) return res.status(400).json({ error: 'invalid_request' })
  const audience = ['all', 'has_card', 'consented'].includes(b.audience) ? b.audience : 'all'
  const scheduleType = b.scheduleType === 'weekly' ? 'weekly' : 'now'
  const id = newId()
  await query(
    `INSERT INTO push_campaigns (id, title, body, image_url, click_url, audience, schedule_type, weekday, send_time, active, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      id,
      b.title,
      b.body,
      b.imageUrl || null,
      b.clickUrl || null,
      audience,
      scheduleType,
      scheduleType === 'weekly' ? Number(b.weekday) : null,
      scheduleType === 'weekly' ? b.sendTime : null,
      scheduleType === 'weekly',
      req.admin.id,
    ],
  )

  if (scheduleType === 'now') {
    const campaign = await one('SELECT * FROM push_campaigns WHERE id = $1', [id])
    const sent = await sendCampaign(campaign)
    await query('UPDATE push_campaigns SET last_sent_at = now(), last_sent_count = $1, active = false WHERE id = $2', [sent, id])
  }

  const row = await one('SELECT * FROM push_campaigns WHERE id = $1', [id])
  res.status(201).json(toPushCampaign(row))
})

adminRouter.patch('/push/campaigns/:id', requireMainAdmin, async (req, res) => {
  const existing = await one('SELECT * FROM push_campaigns WHERE id = $1', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'not_found' })
  const b = req.body || {}
  const active = typeof b.active === 'boolean' ? b.active : existing.active
  await query('UPDATE push_campaigns SET active = $1 WHERE id = $2', [active, req.params.id])
  const row = await one('SELECT * FROM push_campaigns WHERE id = $1', [req.params.id])
  res.json(toPushCampaign(row))
})

adminRouter.delete('/push/campaigns/:id', requireMainAdmin, async (req, res) => {
  await query('DELETE FROM push_campaigns WHERE id = $1', [req.params.id])
  res.json({ ok: true })
})

// ---- «Режим мастера» (shop-floor terminal) ----
// Masters have no accounts. A branch admin's session opens a master-scoped terminal session;
// every /terminal/* call below needs BOTH that admin session and the terminal token, and only
// ever sees bookings assigned to that master in that branch — enforced here, not in the UI.

const TERMINAL_IDLE_MIN = 5
const TERMINAL_STATUSES = ['arrived', 'in_progress', 'completed']

adminRouter.post('/terminal/sessions', requirePermission('terminal.use'), async (req, res) => {
  const shopId = req.admin.role === 'sto_admin' ? req.admin.shop_id : String(req.body?.shopId || '')
  const masterId = String(req.body?.masterId || '')
  if (!shopId || !(await isMasterInShop(masterId, shopId))) return res.status(400).json({ error: 'invalid_master' })
  const token = randomToken()
  await query(
    `INSERT INTO terminal_sessions (token_hash, admin_id, master_id, shop_id, expires_at) VALUES ($1,$2,$3,$4, now() + interval '${TERMINAL_IDLE_MIN} minutes')`,
    [hashWithPepper(token), req.admin.id, masterId, shopId],
  )
  res.status(201).json({ token, idleMinutes: TERMINAL_IDLE_MIN })
})

async function requireTerminal(req, res, next) {
  const token = req.headers['x-terminal-token']
  if (typeof token !== 'string' || !token) return res.status(401).json({ error: 'terminal_session_required' })
  const t = await one(
    `UPDATE terminal_sessions SET expires_at = now() + interval '${TERMINAL_IDLE_MIN} minutes'
     WHERE token_hash = $1 AND admin_id = $2 AND ended_at IS NULL AND expires_at > now() RETURNING *`,
    [hashWithPepper(token), req.admin.id],
  )
  if (!t) return res.status(401).json({ error: 'terminal_session_expired' })
  req.terminal = t
  next()
}

// Only the terminal master's own booking in the terminal's branch — anything else is a 404.
async function terminalBooking(req, res) {
  const b = await one('SELECT * FROM bookings WHERE id = $1 AND master_id = $2 AND shop_id = $3', [req.params.id, req.terminal.master_id, req.terminal.shop_id])
  if (!b) res.status(404).json({ error: 'not_found' })
  return b
}

adminRouter.delete('/terminal/session', requireTerminal, async (req, res) => {
  await query('UPDATE terminal_sessions SET ended_at = now() WHERE token_hash = $1', [req.terminal.token_hash])
  res.json({ ok: true })
})

adminRouter.get('/terminal/bookings', requireTerminal, async (req, res) => {
  // Today and tomorrow only — the terminal is for the work at hand.
  const rows = await listBookings(
    "WHERE b.master_id = $1 AND b.shop_id = $2 AND b.date BETWEEN current_date AND current_date + 1 AND b.status <> 'cancelled'",
    [req.terminal.master_id, req.terminal.shop_id],
    'ORDER BY b.date, b.time',
  )
  res.json(rows.map(toAdminBooking))
})

adminRouter.get('/terminal/bookings/:id/notes', requireTerminal, async (req, res) => {
  const b = await terminalBooking(req, res)
  if (!b) return
  const rows = await many(
    `SELECT n.*, a.full_name AS author_name FROM booking_notes n LEFT JOIN admin_users a ON a.id = n.admin_id
     WHERE n.booking_id = $1 ORDER BY n.created_at`,
    [b.id],
  )
  res.json(rows.map(toBookingNote))
})

adminRouter.get('/terminal/bookings/:id/messages', requireTerminal, async (req, res) => {
  const b = await terminalBooking(req, res)
  if (!b) return
  res.json(await getBookingTimeline(b.id))
})

adminRouter.post('/terminal/bookings/:id/upload', requireTerminal, chatUploadSingle, async (req, res) => {
  const b = await terminalBooking(req, res)
  if (!b) return
  if (!req.file) return res.status(400).json({ error: 'invalid_file' })
  res.json({ url: `/img/uploads/${req.file.filename}`, type: attachmentTypeFor(req.file.mimetype), name: req.file.originalname })
})

adminRouter.post('/terminal/bookings/:id/messages', requireTerminal, async (req, res) => {
  const b = await terminalBooking(req, res)
  if (!b) return
  const body = String(req.body?.body ?? '').trim()
  const { attachmentUrl, attachmentType, attachmentName } = req.body || {}
  if (!body && !attachmentUrl) return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  // Written as the master (their admin_users row), so the client sees who is doing the work.
  await query(
    'INSERT INTO booking_messages (id, booking_id, sender_type, sender_admin_id, body, attachment_url, attachment_type, attachment_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [id, b.id, 'staff', req.terminal.master_id, body, attachmentUrl || null, attachmentType || null, attachmentName || null],
  )
  const row = await one(
    `SELECT m.*, a.full_name AS author_name, a.username AS author_username
     FROM booking_messages m LEFT JOIN admin_users a ON a.id = m.sender_admin_id WHERE m.id = $1`,
    [id],
  )
  res.status(201).json(toBookingMessage({ ...row, author_name: row.author_name ?? row.author_username }))
  sendUserPush(b.user_id, { title: 'Сообщение от мастера', body: (body || '📎 Файл').slice(0, 120), url: '/account/bookings' }).catch(() => {})
})

adminRouter.patch('/terminal/bookings/:id/status', requireTerminal, async (req, res) => {
  const b = await terminalBooking(req, res)
  if (!b) return
  const status = String(req.body?.status || '')
  if (!TERMINAL_STATUSES.includes(status)) return res.status(400).json({ error: 'invalid_status' })
  if (['cancelled', 'no_show'].includes(b.status)) return res.status(409).json({ error: 'booking_closed' })
  await query('UPDATE bookings SET status = $1 WHERE id = $2', [status, b.id])
  if (status !== b.status) {
    const master = await one('SELECT full_name FROM admin_users WHERE id = $1', [req.terminal.master_id])
    await logBookingEvent(
      b.id,
      'status',
      `Статус записи изменён: ${STATUS_LABELS_RU[b.status] ?? b.status} → ${STATUS_LABELS_RU[status]}`,
      `${master?.full_name ?? 'Мастер'} (режим мастера)`,
      req.terminal.master_id,
    )
  }
  res.json({ ok: true })
})
