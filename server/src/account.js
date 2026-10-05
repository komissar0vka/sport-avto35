import { Router } from 'express'
import { one, many, query } from './db.js'
import { requireAuth } from './auth.js'
import { newId } from './crypto.js'
import { sendBookingConfirmationEmail, sendOrderConfirmationEmail, sendStaffNewBookingEmail } from './mailer.js'
import { getSiteSettings } from './settings.js'
import { resolveContragentByPhone, findBonusCard, getBonusDetails } from './oneCLoyalty.js'
import { sendAdminPush } from './push.js'
import { chatUploadSingle, attachmentTypeFor } from './uploads.js'
import { isMasterInShop } from './scheduling.js'
import { createYookassaPayment, isYookassaEnabled } from './payments.js'

export const accountRouter = Router()
accountRouter.use(requireAuth)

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

function toVehicle(v) {
  return {
    id: v.id,
    make: v.make,
    model: v.model,
    generation: v.generation ?? undefined,
    year: v.year,
    engine: v.engine,
    transmission: v.transmission,
    vin: v.vin ?? undefined,
    plate: v.plate ?? undefined,
    mileage: v.mileage,
    image: v.image || '/img/car-generic.jpg',
    nextServiceKm: v.next_service_km ?? undefined,
    nextServiceDate: v.next_service_date ?? undefined,
  }
}

function toOrder(o, items) {
  return {
    id: o.id,
    number: o.number,
    date: String(o.date),
    status: o.status,
    items: items.map((i) => ({
      product: { id: i.product_id, title: i.title, sku: i.sku, images: i.image ? [i.image] : [] },
      quantity: i.quantity,
      price: i.price,
    })),
    total: o.total,
    deliveryMethod: o.delivery_method,
    shopId: o.shop_id ?? undefined,
    address: o.address ?? undefined,
    paymentMethod: o.payment_method ?? undefined,
    paymentStatus: o.payment_status,
  }
}

function toBooking(b) {
  return {
    id: b.id,
    vehicleId: b.vehicle_id,
    serviceId: b.service_id,
    shopId: b.shop_id,
    masterId: b.master_id ?? undefined,
    date: String(b.date),
    time: b.time,
    status: b.status,
    contactName: b.contact_name,
    contactPhone: b.contact_phone,
    comment: b.comment ?? undefined,
    hasUnreadMessage: (b.unread_count ?? 0) > 0,
    unreadCount: Number(b.unread_count ?? 0),
  }
}

// ---- vehicles ----

accountRouter.get('/vehicles', async (req, res) => {
  const rows = await many('SELECT * FROM vehicles WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id])
  res.json(rows.map(toVehicle))
})

accountRouter.get('/vehicles/:id', async (req, res) => {
  const row = await one('SELECT * FROM vehicles WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id])
  if (!row) return res.status(404).json({ error: 'not_found' })
  res.json(toVehicle(row))
})

accountRouter.post('/vehicles', async (req, res) => {
  const b = req.body || {}
  const id = newId()
  await query(
    `INSERT INTO vehicles (id, user_id, make, model, generation, year, engine, transmission, vin, plate, mileage, image, next_service_km, next_service_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [id, req.user.id, b.make, b.model, b.generation ?? null, b.year ?? null, b.engine, b.transmission, b.vin ?? null,
      b.plate ?? null, b.mileage ?? 0, b.image || '/img/car-generic.jpg', b.nextServiceKm ?? null, b.nextServiceDate ?? null],
  )
  const row = await one('SELECT * FROM vehicles WHERE id = $1', [id])
  res.json(toVehicle(row))
})

accountRouter.delete('/vehicles/:id', async (req, res) => {
  await query('DELETE FROM vehicles WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id])
  res.json({ ok: true })
})

// ---- orders ----

accountRouter.get('/orders', async (req, res) => {
  const orders = await many('SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id])
  const result = []
  for (const o of orders) {
    const items = await many('SELECT * FROM order_items WHERE order_id = $1', [o.id])
    result.push(toOrder(o, items))
  }
  res.json(result)
})

accountRouter.get('/orders/:idOrNumber', async (req, res) => {
  const o = await one('SELECT * FROM orders WHERE user_id = $1 AND (id = $2 OR number = $2)', [req.user.id, req.params.idOrNumber])
  if (!o) return res.status(404).json({ error: 'not_found' })
  const items = await many('SELECT * FROM order_items WHERE order_id = $1', [o.id])
  res.json(toOrder(o, items))
})

accountRouter.post('/orders', async (req, res) => {
  const b = req.body || {}
  const items = Array.isArray(b.items) ? b.items : []
  if (!items.length) return res.status(400).json({ error: 'empty_cart' })

  let total = 0
  const resolved = []
  for (const ci of items) {
    const product = await one('SELECT * FROM products WHERE id = $1', [ci.productId])
    if (!product) return res.status(400).json({ error: 'product_not_found' })
    const qty = Math.max(1, Number(ci.quantity) || 1)
    resolved.push({ product, quantity: qty })
    total += product.price * qty
  }
  total = Math.max(0, total - (Number(b.bonusesUsed) || 0))

  const id = newId()
  const countRow = await one('SELECT count(*)::int AS c FROM orders')
  const number = String(10000 + countRow.c + 1)

  await query(
    `INSERT INTO orders (id, number, user_id, status, total, delivery_method, shop_id, address, bonuses_used, promo_code, payment_method)
     VALUES ($1,$2,$3,'new',$4,$5,$6,$7,$8,$9,$10)`,
    [id, number, req.user.id, total, b.deliveryMethod, b.shopId ?? null, b.address ?? null, b.bonusesUsed ?? 0, b.promoCode ?? null, b.paymentMethod ?? null],
  )
  for (const item of resolved) {
    await query(
      `INSERT INTO order_items (order_id, product_id, title, sku, image, quantity, price)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, item.product.id, item.product.title, item.product.sku, item.product.images?.[0] ?? null, item.quantity, item.product.price],
    )
  }

  const o = await one('SELECT * FROM orders WHERE id = $1', [id])
  const savedItems = await many('SELECT * FROM order_items WHERE order_id = $1', [id])
  res.json(toOrder(o, savedItems))

  const shop = b.shopId ? await one('SELECT name, address FROM shops WHERE id = $1', [b.shopId]) : null
  getSiteSettings().then((settings) => {
    if (!settings.notify_order_email) return
    sendOrderConfirmationEmail(req.user.email, {
      number,
      total,
      deliveryMethod: b.deliveryMethod,
      address: b.address ?? undefined,
      shopName: shop?.name,
      shopAddress: shop?.address,
      items: resolved.map((item) => ({ title: item.product.title, quantity: item.quantity, price: item.product.price })),
    }).catch((err) => console.error('order confirmation email failed:', err.message))
  })
})

// Starts an online payment for an already-created order and returns YooKassa's redirect URL.
// The order's payment_status only ever moves to 'paid' from the webhook (paymentsWebhook.js),
// never from this endpoint — this call just hands the customer off to YooKassa's payment page.
accountRouter.post('/orders/:id/pay', async (req, res) => {
  if (!(await isYookassaEnabled())) return res.status(400).json({ error: 'payment_not_available' })

  const order = await one('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id])
  if (!order) return res.status(404).json({ error: 'not_found' })
  if (order.payment_status === 'paid') return res.status(400).json({ error: 'already_paid' })

  const returnUrl = req.body?.returnUrl || `${req.protocol}://${req.get('host')}/account/orders/${order.id}`
  try {
    const payment = await createYookassaPayment({
      orderId: order.id,
      amount: order.total,
      description: `Заказ №${order.number}`,
      returnUrl,
    })
    await query('UPDATE orders SET payment_id = $1, payment_status = $2 WHERE id = $3', [payment.id, 'pending', order.id])
    res.json({ confirmationUrl: payment.confirmation?.confirmation_url })
  } catch (err) {
    console.error('yookassa payment creation failed:', err.message)
    res.status(502).json({ error: 'payment_provider_error' })
  }
})

// ---- bookings ----

// A booking belongs to req.user either directly, or indirectly when it was made by staff for a
// phone-only walk-in before the customer had a real account: findOrCreateGuestUser (admin.js)
// synthesizes a throwaway "@guest.sportavto35.local" user keyed by phone for those. Surfacing
// those here (read + reply) by matching on the account's own phone — same soft-linking approach
// already used for the loyalty card — is what makes "Диагностика от 15.05, записанная по
// телефону" show up once the customer actually logs in, instead of silently staying orphaned on
// a guest row forever. Real user_id-owned bookings are unaffected; this only ever adds guest rows.
async function bookingOwnershipClause(req, paramOffset = 2) {
  return {
    sql: `(b.user_id = $1 OR ($${paramOffset}::text IS NOT NULL AND b.user_id IN (
      SELECT id FROM users WHERE phone = $${paramOffset} AND email LIKE '%@guest.sportavto35.local'
    )))`,
    params: [req.user.id, req.user.phone ?? null],
  }
}

accountRouter.get('/bookings', async (req, res) => {
  const { sql, params } = await bookingOwnershipClause(req)
  const rows = await many(
    `SELECT b.*, (
       SELECT count(*) FROM booking_messages bm WHERE bm.booking_id = b.id AND bm.sender_type = 'staff'
         AND bm.created_at > COALESCE(b.customer_read_at, '-infinity')
     ) AS unread_count
     FROM bookings b WHERE ${sql} ORDER BY b.created_at DESC`,
    params,
  )
  res.json(rows.map(toBooking))
})

accountRouter.get('/bookings/:id', async (req, res) => {
  const { sql, params } = await bookingOwnershipClause(req, 3)
  const row = await one(`SELECT * FROM bookings b WHERE b.id = $2 AND ${sql}`, [params[0], req.params.id, params[1]])
  if (!row) return res.status(404).json({ error: 'not_found' })
  res.json(toBooking(row))
})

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
  }
}

accountRouter.get('/bookings/:id/messages', async (req, res) => {
  const { sql, params } = await bookingOwnershipClause(req, 3)
  const booking = await one(`SELECT id FROM bookings b WHERE b.id = $2 AND ${sql}`, [params[0], req.params.id, params[1]])
  if (!booking) return res.status(404).json({ error: 'not_found' })
  const [rows, events] = await Promise.all([
    many(
      `SELECT m.*, a.full_name AS author_name, a.username AS author_username
       FROM booking_messages m LEFT JOIN admin_users a ON a.id = m.sender_admin_id
       WHERE m.booking_id = $1`,
      [req.params.id],
    ),
    many('SELECT * FROM booking_events WHERE booking_id = $1', [req.params.id]),
  ])
  await query('UPDATE bookings SET customer_read_at = now() WHERE id = $1', [req.params.id])
  const timeline = [
    ...rows.map((m) => toBookingMessage({ ...m, author_name: m.author_name ?? m.author_username })),
    ...events.map(toBookingEvent),
  ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
  res.json(timeline)
})

accountRouter.post('/bookings/:id/upload', chatUploadSingle, async (req, res) => {
  const { sql, params } = await bookingOwnershipClause(req, 3)
  const booking = await one(`SELECT id FROM bookings b WHERE b.id = $2 AND ${sql}`, [params[0], req.params.id, params[1]])
  if (!booking) return res.status(404).json({ error: 'not_found' })
  if (!req.file) return res.status(400).json({ error: 'invalid_file' })
  res.json({ url: `/img/uploads/${req.file.filename}`, type: attachmentTypeFor(req.file.mimetype), name: req.file.originalname })
})

accountRouter.post('/bookings/:id/messages', async (req, res) => {
  const { sql, params } = await bookingOwnershipClause(req, 3)
  const booking = await one(`SELECT id, shop_id, master_id FROM bookings b WHERE b.id = $2 AND ${sql}`, [params[0], req.params.id, params[1]])
  if (!booking) return res.status(404).json({ error: 'not_found' })
  const body = String(req.body?.body ?? '').trim()
  const { attachmentUrl, attachmentType, attachmentName } = req.body || {}
  if (!body && !attachmentUrl) return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  await query(
    'INSERT INTO booking_messages (id, booking_id, sender_type, sender_user_id, body, attachment_url, attachment_type, attachment_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [id, req.params.id, 'customer', req.user.id, body, attachmentUrl || null, attachmentType || null, attachmentName || null],
  )
  await query('UPDATE bookings SET customer_read_at = now() WHERE id = $1', [req.params.id])
  const row = await one('SELECT * FROM booking_messages WHERE id = $1', [id])
  res.status(201).json(toBookingMessage(row))

  // Fire-and-forget, mirrors the staff->customer push in admin.js's own message route.
  const pushBody = body || (attachmentType === 'image' ? '📷 Фото' : attachmentType === 'video' ? '🎥 Видео' : attachmentUrl ? '📎 Файл' : '')
  sendAdminPush(booking.shop_id, booking.master_id, {
    title: 'Новое сообщение от клиента',
    body: pushBody.length > 120 ? `${pushBody.slice(0, 117)}...` : pushBody,
    url: '/admin/bookings',
  }).catch((err) => console.error('booking message push (staff) failed:', err))
})

accountRouter.post('/bookings', async (req, res) => {
  const b = req.body || {}
  // Branch-level online booking switch and "how far ahead" horizon (sto. «Филиал» settings).
  const shopRules = await one('SELECT online_booking_enabled, booking_horizon_days FROM shops WHERE id = $1', [b.shopId])
  if (!shopRules) return res.status(400).json({ error: 'invalid_shop' })
  if (!shopRules.online_booking_enabled) return res.status(400).json({ error: 'online_booking_disabled' })
  const daysAhead = Math.round((new Date(`${b.date}T00:00:00`) - new Date(new Date().toDateString())) / 86400000)
  if (!(daysAhead >= 0 && daysAhead <= shopRules.booking_horizon_days)) return res.status(400).json({ error: 'date_out_of_range' })
  let masterId = b.masterId ?? null
  if (masterId) {
    if (!(await isMasterInShop(masterId, b.shopId))) return res.status(400).json({ error: 'invalid_master' })
  }
  const id = newId()
  await query(
    `INSERT INTO bookings (id, user_id, vehicle_id, service_id, shop_id, master_id, date, time, status, contact_name, contact_phone, comment)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10,$11)`,
    [id, req.user.id, b.vehicleId ?? null, b.serviceId, b.shopId, masterId, b.date, b.time, b.contactName, b.contactPhone, b.comment ?? null],
  )
  const row = await one('SELECT * FROM bookings WHERE id = $1', [id])
  res.json(toBooking(row))

  const [service, shop] = await Promise.all([
    one('SELECT title FROM service_types WHERE id = $1', [b.serviceId]),
    one('SELECT name, address FROM shops WHERE id = $1', [b.shopId]),
  ])
  getSiteSettings().then((settings) => {
    if (!settings.notify_booking_email) return
    sendBookingConfirmationEmail(req.user.email, {
      serviceTitle: service?.title ?? 'Услуга',
      shopName: shop?.name ?? '',
      shopAddress: shop?.address ?? '',
      date: b.date,
      time: b.time,
    }).catch((err) => console.error('booking confirmation email failed:', err.message))

    many(
      "SELECT email FROM admin_users WHERE email IS NOT NULL AND (role IN ('admin', 'call_center') OR (role = 'sto_admin' AND shop_id = $1))",
      [b.shopId],
    ).then((staff) => {
      const emails = staff.map((s) => s.email)
      if (!emails.length) return
      sendStaffNewBookingEmail(emails, {
        serviceTitle: service?.title ?? 'Услуга',
        shopName: shop?.name ?? '',
        shopAddress: shop?.address ?? '',
        date: b.date,
        time: b.time,
        contactName: b.contactName,
        contactPhone: b.contactPhone,
      }).catch((err) => console.error('staff new-booking email failed:', err.message))
    })
  })
})

// ---- favorites ----

accountRouter.get('/favorites', async (req, res) => {
  const rows = await many(
    `SELECT p.* FROM favorites f JOIN products p ON p.id = f.product_id
     WHERE f.user_id = $1 ORDER BY f.created_at DESC`,
    [req.user.id],
  )
  res.json(rows.map(toProduct))
})

accountRouter.post('/favorites/:productId', async (req, res) => {
  const product = await one('SELECT id FROM products WHERE id = $1', [req.params.productId])
  if (!product) return res.status(404).json({ error: 'product_not_found' })
  await query(
    'INSERT INTO favorites (user_id, product_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
    [req.user.id, req.params.productId],
  )
  res.status(201).json({ ok: true })
})

accountRouter.delete('/favorites/:productId', async (req, res) => {
  await query('DELETE FROM favorites WHERE user_id = $1 AND product_id = $2', [req.user.id, req.params.productId])
  res.json({ ok: true })
})

// ---- reviews ----

accountRouter.post('/reviews', async (req, res) => {
  const b = req.body || {}
  const rating = Number(b.rating)
  const text = String(b.text ?? '').trim()
  if (!b.productId || !Number.isInteger(rating) || rating < 1 || rating > 5 || !text) {
    return res.status(400).json({ error: 'invalid_request' })
  }
  const product = await one('SELECT id FROM products WHERE id = $1', [b.productId])
  if (!product) return res.status(404).json({ error: 'product_not_found' })

  const existing = await one('SELECT id FROM reviews WHERE product_id = $1 AND user_id = $2', [b.productId, req.user.id])
  if (existing) return res.status(409).json({ error: 'already_reviewed' })

  const id = newId()
  await query(
    'INSERT INTO reviews (id, product_id, user_id, author, rating, text) VALUES ($1,$2,$3,$4,$5,$6)',
    [id, b.productId, req.user.id, req.user.name || 'Покупатель', rating, text],
  )

  const agg = await one('SELECT avg(rating)::numeric(10,1) AS avg, count(*)::int AS count FROM reviews WHERE product_id = $1', [b.productId])
  await query('UPDATE products SET rating = $1, reviews_count = $2 WHERE id = $3', [agg.avg, agg.count, b.productId])

  const row = await one('SELECT * FROM reviews WHERE id = $1', [id])
  res.status(201).json({
    id: row.id,
    productId: row.product_id,
    author: row.author,
    rating: row.rating,
    date: row.created_at.toISOString().slice(0, 10),
    text: row.text,
  })
})

// ---- service history ----

accountRouter.get('/service-history', async (req, res) => {
  const { vehicleId } = req.query
  const rows = vehicleId
    ? await many(
        `SELECT h.* FROM service_history h JOIN vehicles v ON v.id = h.vehicle_id
         WHERE v.user_id = $1 AND h.vehicle_id = $2 ORDER BY h.date DESC`,
        [req.user.id, vehicleId],
      )
    : await many(
        `SELECT h.* FROM service_history h JOIN vehicles v ON v.id = h.vehicle_id
         WHERE v.user_id = $1 ORDER BY h.date DESC`,
        [req.user.id],
      )
  res.json(
    rows.map((h) => ({
      id: h.id,
      vehicleId: h.vehicle_id,
      date: String(h.date),
      shopName: h.shop_name,
      works: h.works,
      parts: h.parts,
      total: h.total,
      documentUrl: h.document_url ?? undefined,
    })),
  )
})

// ---- bonuses ----

accountRouter.get('/bonuses/balance', async (req, res) => {
  const user = await one('SELECT bonus_balance FROM users WHERE id = $1', [req.user.id])
  res.json({ balance: user.bonus_balance })
})

accountRouter.get('/bonuses/history', async (req, res) => {
  const rows = await many('SELECT * FROM bonus_transactions WHERE user_id = $1 ORDER BY date DESC', [req.user.id])
  res.json(
    rows.map((t) => ({
      id: t.id,
      date: t.date.toISOString().slice(0, 10),
      type: t.type,
      amount: t.amount,
      description: t.description,
    })),
  )
})

// Physical in-store loyalty card, synced from 1C by scripts/sync_loyalty.mjs (cron, not live —
// see that file and project memory). Most customers don't have a card yet, so the frontend
// falls back to showing the phone number as the scannable QR identifier instead.
accountRouter.get('/loyalty-card', async (req, res) => {
  let contragentKey = req.user.onec_contragent_key

  // Not linked yet — try a live resolve right now instead of waiting for the next cron sync.
  if (!contragentKey && req.user.phone) {
    contragentKey = await resolveContragentByPhone(req.user.phone)
    if (contragentKey) await query('UPDATE users SET onec_contragent_key = $1 WHERE id = $2', [contragentKey, req.user.id])
  }

  // Try a live card+balance lookup (fast — a couple of OData calls over the persistent tunnel).
  // Falls back to the last cron-synced row if 1C/the tunnel isn't reachable right now.
  if (contragentKey) {
    const card = await findBonusCard(contragentKey)
    if (card) {
      const details = await getBonusDetails(card.cardNumber)
      if (details !== null) {
        await query(
          `INSERT INTO loyalty_cards (contragent_key, card_number, balance, updated_at)
           VALUES ($1, $2, $3, now())
           ON CONFLICT (contragent_key) DO UPDATE SET card_number = $2, balance = $3, updated_at = now()`,
          [contragentKey, card.cardNumber, details.balance],
        )
        return res.json({
          linked: true,
          cardNumber: card.cardNumber,
          balance: details.balance,
          batches: details.batches,
          updatedAt: new Date().toISOString(),
        })
      }
    }
  }

  const cached = contragentKey
    ? await one('SELECT card_number, balance, updated_at FROM loyalty_cards WHERE contragent_key = $1', [contragentKey])
    : null
  // Fall back to the customer's manually-entered card number if phone-based resolution hasn't
  // found (or found the wrong) contragent — see users.manual_card_number.
  const manualCard =
    !cached && req.user.manual_card_number
      ? await one('SELECT card_number, balance, updated_at FROM loyalty_cards WHERE card_number = $1', [req.user.manual_card_number])
      : null
  const row = cached ?? manualCard
  if (!row) return res.json({ linked: false })
  res.json({ linked: true, cardNumber: row.card_number, balance: Number(row.balance), updatedAt: row.updated_at })
})

// ---- push notifications ----

accountRouter.post('/push/subscribe', async (req, res) => {
  const { endpoint, keys } = req.body || {}
  if (!endpoint || !keys?.p256dh || !keys?.auth) return res.status(400).json({ error: 'invalid_request' })
  await query(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = $2, p256dh = $4, auth = $5`,
    [newId(), req.user.id, endpoint, keys.p256dh, keys.auth],
  )
  res.json({ ok: true })
})

accountRouter.post('/push/unsubscribe', async (req, res) => {
  const { endpoint } = req.body || {}
  if (endpoint) await query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint])
  res.json({ ok: true })
})
