import { Router } from 'express'
import { one, many } from './db.js'
import { computeAvailability, serviceInShop } from './scheduling.js'
import { getSiteSettings } from './settings.js'

export const catalogRouter = Router()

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
  }
}

function toCategory(c) {
  return {
    id: c.id,
    slug: c.slug,
    title: c.title,
    image: c.image,
    icon: c.icon ?? undefined,
    productCount: c.product_count,
  }
}

function toShop(s) {
  return {
    id: s.id,
    name: s.name,
    type: s.type,
    address: s.address,
    city: s.city,
    phone: s.phone,
    hours: s.hours,
    services: s.services,
    lat: s.lat,
    lng: s.lng,
    image: s.image,
    openTime: s.open_time ? String(s.open_time).slice(0, 5) : undefined,
    closeTime: s.close_time ? String(s.close_time).slice(0, 5) : undefined,
    onlineBookingEnabled: s.online_booking_enabled,
    bookingHorizonDays: s.booking_horizon_days,
  }
}

function toService(s) {
  return {
    id: s.id,
    slug: s.slug,
    title: s.title,
    shortDescription: s.short_description,
    description: s.description,
    priceFrom: s.price_from,
    durationMinutes: s.duration_minutes,
    includes: s.includes,
    benefits: s.benefits,
    image: s.image,
  }
}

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

catalogRouter.get('/articles', async (req, res) => {
  const rows = await many('SELECT * FROM articles ORDER BY date DESC')
  res.json(rows.map(toArticle))
})

catalogRouter.get('/articles/:slug', async (req, res) => {
  const row = await one('SELECT * FROM articles WHERE slug = $1', [req.params.slug])
  if (!row) return res.status(404).json({ error: 'not_found' })
  res.json(toArticle(row))
})

catalogRouter.get('/offers', async (req, res) => {
  const rows = await many('SELECT * FROM offers ORDER BY valid_until ASC NULLS LAST')
  res.json(rows.map(toOffer))
})

// Hides categories with 0 products from listings (e.g. flagged-for-site items in 1C that have
// no retail price set under any known price type, so nothing to actually sell) — the category
// row itself stays in the DB so it reappears automatically once real priced products land in it
// on a future 1C re-import, no manual re-enabling needed.
catalogRouter.get('/categories', async (req, res) => {
  const rows = await many('SELECT * FROM categories WHERE product_count > 0 ORDER BY product_count DESC')
  res.json(rows.map(toCategory))
})

catalogRouter.get('/categories/:slug', async (req, res) => {
  const row = await one('SELECT * FROM categories WHERE slug = $1', [req.params.slug])
  res.json(row ? toCategory(row) : null)
})

catalogRouter.get('/products', async (req, res) => {
  const { category, brands, priceMin, priceMax, inStock, q, sort } = req.query
  const page = Math.max(1, parseInt(req.query.page, 10) || 1)
  const pageSize = Math.max(1, Math.min(60, parseInt(req.query.pageSize, 10) || 12))

  const where = []
  const params = []
  if (category) {
    params.push(category)
    where.push(`category_slug = $${params.length}`)
  }
  if (brands) {
    const list = String(brands).split(',').filter(Boolean)
    if (list.length) {
      params.push(list)
      where.push(`brand = ANY($${params.length})`)
    }
  }
  if (priceMin) {
    params.push(Number(priceMin))
    where.push(`price >= $${params.length}`)
  }
  if (priceMax) {
    params.push(Number(priceMax))
    where.push(`price <= $${params.length}`)
  }
  if (inStock === 'true') {
    where.push(`stock = 'in_stock'`)
  }
  if (q) {
    params.push(`%${String(q).toLowerCase()}%`)
    where.push(`(lower(title) LIKE $${params.length} OR lower(brand) LIKE $${params.length} OR lower(sku) LIKE $${params.length})`)
  }
  const { vehicleMake, vehicleModel } = req.query
  if (vehicleMake) {
    params.push(vehicleMake)
    let clause = `id IN (SELECT product_id FROM product_fitment WHERE make = $${params.length}`
    if (vehicleModel) {
      params.push(vehicleModel)
      clause += ` AND (model = '' OR model = $${params.length})`
    }
    clause += ')'
    where.push(clause)
  }
  // Attribute (specs jsonb) filters — one `specs` query param carrying JSON like
  //   {"Тип":["бескаркасная"], "Длина, мм":{"min":400,"max":550}}
  // Enum values match exactly; {min,max} is a numeric range over rows whose value
  // parses as a number. Both key and values are passed as bind params (never
  // interpolated) so arbitrary spec names are safe.
  let specFilter = {}
  if (req.query.specs) {
    try {
      const parsed = JSON.parse(String(req.query.specs))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) specFilter = parsed
    } catch {
      /* ignore malformed specs param */
    }
  }
  for (const [key, sel] of Object.entries(specFilter)) {
    if (Array.isArray(sel)) {
      const vals = sel.map(String).filter(Boolean)
      if (!vals.length) continue
      params.push(key)
      const keyIdx = params.length
      params.push(vals)
      where.push(`specs->>$${keyIdx} = ANY($${params.length}::text[])`)
    } else if (sel && typeof sel === 'object' && (sel.min != null || sel.max != null)) {
      params.push(key)
      const keyIdx = params.length
      let clause = `(specs->>$${keyIdx}) ~ '^[0-9]+(\\.[0-9]+)?$'`
      if (sel.min != null) {
        params.push(Number(sel.min))
        clause += ` AND (specs->>$${keyIdx})::numeric >= $${params.length}`
      }
      if (sel.max != null) {
        params.push(Number(sel.max))
        clause += ` AND (specs->>$${keyIdx})::numeric <= $${params.length}`
      }
      where.push(`(${clause})`)
    }
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  let orderSql = `ORDER BY (stock = 'in_stock') DESC`
  if (sort === 'price_asc') orderSql = 'ORDER BY price ASC'
  else if (sort === 'price_desc') orderSql = 'ORDER BY price DESC'
  else if (sort === 'rating') orderSql = 'ORDER BY rating DESC'

  const countRow = await one(`SELECT count(*)::int AS total FROM products ${whereSql}`, params)
  const offset = (page - 1) * pageSize
  const items = await many(
    `SELECT * FROM products ${whereSql} ${orderSql} LIMIT ${pageSize} OFFSET ${offset}`,
    params,
  )

  const brandRows = await many(
    category
      ? `SELECT DISTINCT brand FROM products WHERE category_slug = $1 AND brand IS NOT NULL AND brand != '' ORDER BY brand`
      : `SELECT DISTINCT brand FROM products WHERE brand IS NOT NULL AND brand != '' ORDER BY brand`,
    category ? [category] : [],
  )

  // Attribute facets for the current category: every specs key with its value
  // distribution. A key whose every value is numeric becomes a {min,max} range
  // facet; otherwise an enum facet with per-value counts. Computed per-category
  // (like `brands`), independent of the currently-applied filters.
  let specFacets = []
  if (category) {
    const facetRows = await many(
      `SELECT kv.key AS key, kv.value AS value, count(*)::int AS n
         FROM products p, jsonb_each_text(p.specs) kv
        WHERE p.category_slug = $1 AND kv.value <> ''
        GROUP BY kv.key, kv.value`,
      [category],
    )
    // kept in specs (shown on the product page) but not worth a filter control
    const FACET_HIDE = new Set(['Длина, дюйм'])
    const byKey = new Map()
    for (const r of facetRows) {
      if (FACET_HIDE.has(r.key)) continue
      if (!byKey.has(r.key)) byKey.set(r.key, [])
      byKey.get(r.key).push({ value: r.value, count: r.n })
    }
    const isNum = (s) => /^[0-9]+(\.[0-9]+)?$/.test(s)
    specFacets = [...byKey.entries()].map(([key, values]) => {
      if (values.every((v) => isNum(v.value))) {
        const nums = values.map((v) => Number(v.value))
        return { key, type: 'range', min: Math.min(...nums), max: Math.max(...nums) }
      }
      values.sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ru'))
      return { key, type: 'enum', values }
    })
  }

  res.json({
    items: items.map(toProduct),
    total: countRow.total,
    page,
    pageSize,
    brands: brandRows.map((r) => r.brand),
    specFacets,
  })
})

catalogRouter.get('/products/:id', async (req, res) => {
  const row = await one('SELECT * FROM products WHERE id = $1', [req.params.id])
  if (!row) return res.status(404).json({ error: 'not_found' })
  const fitment = await many('SELECT make, model FROM product_fitment WHERE product_id = $1 ORDER BY make, model', [req.params.id])
  res.json({ ...toProduct(row), fitment: fitment.map((f) => ({ make: f.make, model: f.model || undefined })) })
})

catalogRouter.get('/products/:id/reviews', async (req, res) => {
  const rows = await many('SELECT * FROM reviews WHERE product_id = $1 ORDER BY created_at DESC', [req.params.id])
  res.json(
    rows.map((r) => ({
      id: r.id,
      productId: r.product_id,
      author: r.author,
      rating: r.rating,
      date: r.created_at.toISOString().slice(0, 10),
      text: r.text,
    })),
  )
})

catalogRouter.get('/products/:id/recommended', async (req, res) => {
  const limit = Math.min(12, parseInt(req.query.limit, 10) || 4)
  const product = await one('SELECT category_slug FROM products WHERE id = $1', [req.params.id])
  let rows = []
  if (product) {
    rows = await many(
      'SELECT * FROM products WHERE id != $1 AND category_slug = $2 ORDER BY reviews_count DESC LIMIT $3',
      [req.params.id, product.category_slug, limit],
    )
  }
  if (!rows.length) {
    rows = await many('SELECT * FROM products WHERE id != $1 ORDER BY reviews_count DESC LIMIT $2', [req.params.id, limit])
  }
  res.json(rows.map(toProduct))
})

catalogRouter.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase()
  if (!q) return res.json({ products: [], categories: [] })
  const products = await many(
    `SELECT * FROM products WHERE lower(title) LIKE $1 OR lower(sku) LIKE $1 OR lower(brand) LIKE $1 LIMIT 30`,
    [`%${q}%`],
  )
  const categories = await many(`SELECT * FROM categories WHERE lower(title) LIKE $1`, [`%${q}%`])
  res.json({ products: products.map(toProduct), categories: categories.map(toCategory) })
})

catalogRouter.get('/push/vapid-public-key', (req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY })
})

catalogRouter.get('/settings', async (req, res) => {
  const s = await getSiteSettings()
  res.json({
    companyName: s.company_name,
    phone: s.phone,
    email: s.email ?? undefined,
    vkUrl: s.vk_url ?? undefined,
    telegramUrl: s.telegram_url ?? undefined,
    whatsappUrl: s.whatsapp_url ?? undefined,
    maxUrl: s.max_url ?? undefined,
    yookassaEnabled: Boolean(s.yookassa_enabled && s.yookassa_shop_id && s.yookassa_secret_key),
  })
})

catalogRouter.get('/shops', async (req, res) => {
  const rows = await many('SELECT * FROM shops ORDER BY name')
  res.json(rows.map(toShop))
})

catalogRouter.get('/shops/:id', async (req, res) => {
  const row = await one('SELECT * FROM shops WHERE id = $1', [req.params.id])
  if (!row) return res.status(404).json({ error: 'not_found' })
  res.json(toShop(row))
})

catalogRouter.get('/shops/:id/product-availability/:productId', async (req, res) => {
  const product = await one('SELECT * FROM products WHERE id = $1', [req.params.productId])
  if (!product) return res.json({ quantity: 0 })
  const seed = req.params.productId.charCodeAt(req.params.productId.length - 1)
  res.json({ quantity: product.stock === 'out_of_stock' ? 0 : (seed + 3) % 12 })
})

// Public list only shows what a customer can book online. With ?shopId the list is narrowed to
// that branch and carries the branch's own price/duration (see service_shop_effective).
catalogRouter.get('/services', async (req, res) => {
  const rows = req.query.shopId
    ? await many(
        `SELECT s.*, se.price_from, se.duration_minutes FROM service_types s
         JOIN service_shop_effective se ON se.service_id = s.id AND se.shop_id = $1
         WHERE se.offered AND s.online_booking ORDER BY s.title`,
        [String(req.query.shopId)],
      )
    : req.query.all
      ? await many('SELECT * FROM service_types ORDER BY title')
      : await many('SELECT * FROM service_types WHERE is_active AND online_booking ORDER BY title')
  res.json(rows.map(toService))
})

catalogRouter.get('/services/:slug', async (req, res) => {
  const row = await one('SELECT * FROM service_types WHERE slug = $1', [req.params.slug])
  if (!row) return res.status(404).json({ error: 'not_found' })
  res.json(toService(row))
})

catalogRouter.get('/services/:serviceId/slots', async (req, res) => {
  const { shopId, date, masterId } = req.query
  if (!shopId || !date) return res.status(400).json({ error: 'invalid_request' })
  const service = await serviceInShop(req.params.serviceId, String(shopId))
  const { slots, masters } = await computeAvailability({
    shopId: String(shopId),
    date: String(date),
    durationMinutes: service?.duration_minutes,
    masterId: masterId ? String(masterId) : undefined,
    serviceId: req.params.serviceId,
  })
  res.json({
    slots: slots.map((s) => ({ date, time: s.time, available: s.available, masterIds: s.masterIds })),
    masters,
  })
})
