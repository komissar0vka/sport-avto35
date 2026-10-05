import { Router } from 'express'
import { many, one, query } from './db.js'

// Pull-style API for 1C: 1C calls this from the office LAN (or wherever it's configured) to
// fetch orders placed on the site, instead of the site pushing to a not-yet-built 1C endpoint.
// Auth is a single static service credential (Basic Auth), separate from the admin panel's JWT
// session auth since the caller here is a machine, not a browser.
const API_USER = process.env.ONEC_ORDERS_API_USER
const API_PASS = process.env.ONEC_ORDERS_API_PASS

function requireOnecAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const [scheme, encoded] = header.split(' ')
  if (scheme !== 'Basic' || !encoded) {
    res.set('WWW-Authenticate', 'Basic realm="1c-orders"')
    return res.status(401).json({ error: 'unauthorized' })
  }
  const [user, pass] = Buffer.from(encoded, 'base64').toString('utf8').split(':')
  if (!API_USER || !API_PASS || user !== API_USER || pass !== API_PASS) {
    res.set('WWW-Authenticate', 'Basic realm="1c-orders"')
    return res.status(401).json({ error: 'unauthorized' })
  }
  next()
}

export const onecOrdersRouter = Router()
onecOrdersRouter.use(requireOnecAuth)

function toOnecOrder(o, items) {
  return {
    order: {
      id: o.id,
      number: o.number,
      date: String(o.date),
      status: o.status,
      total: o.total,
      bonusesUsed: o.bonuses_used,
      promoCode: o.promo_code ?? null,
      // null = not yet acknowledged by 1C — see POST /:id/ack below.
      onecSyncedAt: o.onec_synced_at ?? null,
    },
    customer: {
      cardNumber: o.card_number ?? null,
      email: o.user_email,
      phone: o.user_phone ?? null,
      name: o.user_name ?? null,
    },
    delivery: {
      method: o.delivery_method,
      shopName: o.shop_name ?? null,
      shopAddress: o.shop_address ?? null,
      address: o.address ?? null,
    },
    payment: {
      method: o.payment_method ?? null,
      status: o.payment_status,
      paymentId: o.payment_id ?? null,
      paidAt: o.paid_at ?? null,
    },
    items: items.map((i) => ({ sku: i.sku, title: i.title, quantity: i.quantity, price: i.price })),
  }
}

const ORDER_SELECT = `
  SELECT o.*, u.email AS user_email, u.name AS user_name, u.phone AS user_phone,
         sh.name AS shop_name, sh.address AS shop_address,
         COALESCE(lc.card_number, u.manual_card_number) AS card_number
  FROM orders o
  JOIN users u ON u.id = o.user_id
  LEFT JOIN shops sh ON sh.id = o.shop_id
  LEFT JOIN loyalty_cards lc ON lc.contragent_key = u.onec_contragent_key
`

// GET /api/1c/orders?since=2026-08-01&status=new&unsynced=true — list, newest first, capped at 500.
// unsynced=true is the recommended way for 1C to poll: it only returns orders it hasn't
// acknowledged yet (see POST /:id/ack), so 1C doesn't need to track its own `since` cursor.
onecOrdersRouter.get('/orders', async (req, res) => {
  const { since, status, unsynced } = req.query
  const conditions = []
  const params = []
  if (since) {
    params.push(since)
    conditions.push(`o.created_at >= $${params.length}`)
  }
  if (status) {
    params.push(status)
    conditions.push(`o.status = $${params.length}`)
  }
  if (unsynced === 'true') {
    conditions.push(`o.onec_synced_at IS NULL`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const rows = await many(`${ORDER_SELECT} ${where} ORDER BY o.created_at DESC LIMIT 500`, params)
  const out = []
  for (const o of rows) {
    const items = await many('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [o.id])
    out.push(toOnecOrder(o, items))
  }
  res.json(out)
})

// GET /api/1c/orders/:idOrNumber — single order, by internal id or by the human-facing number.
onecOrdersRouter.get('/orders/:idOrNumber', async (req, res) => {
  const o = await one(`${ORDER_SELECT} WHERE o.id = $1 OR o.number = $1`, [req.params.idOrNumber])
  if (!o) return res.status(404).json({ error: 'not_found' })
  const items = await many('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [o.id])
  res.json(toOnecOrder(o, items))
})

// POST /api/1c/orders/:idOrNumber/ack — 1C calls this once it has successfully imported the
// order, so it drops out of ?unsynced=true on future polls. Safe to call more than once.
onecOrdersRouter.post('/orders/:idOrNumber/ack', async (req, res) => {
  const o = await one('SELECT id FROM orders WHERE id = $1 OR number = $1', [req.params.idOrNumber])
  if (!o) return res.status(404).json({ error: 'not_found' })
  await query('UPDATE orders SET onec_synced_at = now() WHERE id = $1', [o.id])
  res.json({ ok: true, onecSyncedAt: new Date().toISOString() })
})

const VALID_ORDER_STATUSES = ['new', 'processing', 'ready', 'shipped', 'completed', 'cancelled']
const VALID_PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'failed']

// PATCH /api/1c/orders/:idOrNumber — the write-back direction: 1C fills in what it knows on the
// site's own order (fulfillment status, and for cash orders — since there's no gateway webhook to
// confirm those — payment confirmation once the cashier registers the payment in 1C). Every field
// is optional; only the ones present in the body are updated. Example bodies:
//   { "status": "ready" }                                          — ready for pickup
//   { "paymentStatus": "paid", "paidAt": "2026-08-27T10:00:00Z" }   — cash received
//   { "status": "completed", "paymentStatus": "paid" }              — picked up + paid, in one call
onecOrdersRouter.patch('/orders/:idOrNumber', async (req, res) => {
  const o = await one('SELECT id FROM orders WHERE id = $1 OR number = $1', [req.params.idOrNumber])
  if (!o) return res.status(404).json({ error: 'not_found' })

  const { status, paymentStatus, paymentId, paidAt } = req.body || {}
  if (status !== undefined && !VALID_ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'invalid_status', allowed: VALID_ORDER_STATUSES })
  }
  if (paymentStatus !== undefined && !VALID_PAYMENT_STATUSES.includes(paymentStatus)) {
    return res.status(400).json({ error: 'invalid_payment_status', allowed: VALID_PAYMENT_STATUSES })
  }

  const sets = []
  const params = []
  if (status !== undefined) { params.push(status); sets.push(`status = $${params.length}`) }
  if (paymentStatus !== undefined) { params.push(paymentStatus); sets.push(`payment_status = $${params.length}`) }
  if (paymentId !== undefined) { params.push(paymentId); sets.push(`payment_id = $${params.length}`) }
  if (paidAt !== undefined) { params.push(paidAt); sets.push(`paid_at = $${params.length}`) }
  if (!sets.length) return res.status(400).json({ error: 'no_fields' })

  params.push(o.id)
  await query(`UPDATE orders SET ${sets.join(', ')} WHERE id = $${params.length}`, params)

  const updated = await one(`${ORDER_SELECT} WHERE o.id = $1`, [o.id])
  const items = await many('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [o.id])
  res.json(toOnecOrder(updated, items))
})
