import { Router } from 'express'
import { one, many, query } from './db.js'
import { newId } from './crypto.js'
import { requireRole } from './adminAuth.js'
import { MASTER_IN_SHOP_SQL, masterWorksInShopOn } from './scheduling.js'
import { logAudit } from './audit.js'
import { requirePermission } from './permissions.js'

// Backing API for the sto. "new design" workspace (/testnewdesign): service catalog with
// per-branch price/duration, branch overview, client base and a chat inbox. Mounted behind
// requireAdmin at /api/admin/sto. sto_admin is pinned to their own shop everywhere below.
export const stoDeskRouter = Router()
stoDeskRouter.use(requireRole('admin', 'sto_admin', 'call_center'))

// sto_admin always sees just their shop; admin/call_center may narrow with ?shopId.
function scopedShopId(req) {
  if (req.admin.role === 'sto_admin') return req.admin.shop_id
  return req.query.shopId ? String(req.query.shopId) : null
}

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
}
async function uniqueSlug(title) {
  const base =
    String(title)
      .toLowerCase()
      .split('')
      .map((c) => TRANSLIT[c] ?? c)
      .join('')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'service'
  let slug = base
  for (let i = 2; await one('SELECT id FROM service_types WHERE slug = $1', [slug]); i++) slug = `${base}-${i}`
  return slug
}

function positiveIntOrNull(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : undefined
}

// ---- services ----

async function loadServices() {
  const services = await many('SELECT * FROM service_types ORDER BY category NULLS LAST, title')
  const shops = await many('SELECT id FROM shops ORDER BY id')
  const rows = await many('SELECT * FROM shop_services')
  const effective = await many('SELECT * FROM service_shop_effective')
  const masterLinks = await many('SELECT service_id, count(*)::int AS n FROM master_services GROUP BY service_id')
  const mastersByService = new Map(masterLinks.map((r) => [r.service_id, r.n]))
  // Who can actually be booked for each service in each branch: works in the branch (home or
  // master_shops) and either has this service or has no service list at all (= does everything).
  const masters = await many(
    `SELECT e.id, e.full_name, e.username, e.shop_id, e.online_booking_enabled,
            ARRAY(SELECT ms.shop_id FROM master_shops ms WHERE ms.master_id = e.id) AS extra_shops,
            ARRAY(SELECT sv.service_id FROM master_services sv WHERE sv.master_id = e.id) AS service_ids
     FROM admin_users e WHERE e.role = 'master' ORDER BY e.display_order, e.full_name`,
  )
  return services.map((s) => ({
    id: s.id,
    slug: s.slug,
    title: s.title,
    category: s.category ?? undefined,
    shortDescription: s.short_description ?? undefined,
    durationMinutes: s.duration_minutes,
    priceFrom: s.price_from,
    isActive: s.is_active,
    onlineBooking: s.online_booking,
    mastersCount: mastersByService.get(s.id) ?? 0,
    shops: shops.map((sh) => {
      const own = rows.find((r) => r.service_id === s.id && r.shop_id === sh.id)
      const eff = effective.find((r) => r.service_id === s.id && r.shop_id === sh.id)
      return {
        shopId: sh.id,
        offered: !!eff?.offered,
        durationMinutes: own?.duration_minutes ?? undefined,
        priceFrom: own?.price_from ?? undefined,
        effectiveDurationMinutes: eff?.duration_minutes ?? s.duration_minutes,
        effectivePriceFrom: eff?.price_from ?? s.price_from,
        masters: masters
          .filter((m) => (m.shop_id === sh.id || m.extra_shops.includes(sh.id)) && (m.service_ids.length === 0 || m.service_ids.includes(s.id)))
          .map((m) => ({ id: m.id, fullName: m.full_name ?? m.username, onlineBookingEnabled: m.online_booking_enabled })),
      }
    }),
  }))
}

// Writes the per-branch rows for one service. Once a service has been saved through here every
// branch gets an explicit row, so "unchecked" reliably means "not offered" (see shop_services).
async function writeShopRows(serviceId, shops, onlyShopId) {
  const allShops = await many('SELECT id FROM shops')
  const hasRows = !!(await one('SELECT 1 FROM shop_services WHERE service_id = $1 LIMIT 1', [serviceId]))
  // First write for a service that was implicitly offered everywhere: materialize that state for
  // every branch first, so narrowing one branch doesn't silently switch off the others.
  if (!hasRows) {
    for (const sh of allShops) {
      await query('INSERT INTO shop_services (service_id, shop_id, is_active) VALUES ($1, $2, true) ON CONFLICT DO NOTHING', [serviceId, sh.id])
    }
  }
  for (const entry of shops) {
    if (!allShops.some((sh) => sh.id === entry.shopId)) continue
    if (onlyShopId && entry.shopId !== onlyShopId) continue
    const duration = positiveIntOrNull(entry.durationMinutes)
    const price = entry.priceFrom === null || entry.priceFrom === undefined || entry.priceFrom === '' ? null : Math.max(0, Math.round(Number(entry.priceFrom)) || 0)
    await query(
      `INSERT INTO shop_services (service_id, shop_id, duration_minutes, price_from, is_active) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (service_id, shop_id) DO UPDATE SET duration_minutes = $3, price_from = $4, is_active = $5`,
      [serviceId, entry.shopId, duration ?? null, price, entry.offered !== false],
    )
  }
}

function validateServiceBody(b, partial) {
  if (!partial || 'title' in b) {
    if (typeof b.title !== 'string' || !b.title.trim()) return 'invalid_title'
  }
  if (!partial || 'durationMinutes' in b) {
    const d = Number(b.durationMinutes)
    if (!Number.isInteger(d) || d < 5 || d > 600) return 'invalid_duration'
  }
  if (!partial || 'priceFrom' in b) {
    const p = Number(b.priceFrom)
    if (!Number.isFinite(p) || p < 0) return 'invalid_price'
  }
  if ('shops' in b && !Array.isArray(b.shops)) return 'invalid_shops'
  return null
}

stoDeskRouter.get('/services', async (req, res) => {
  res.json(await loadServices())
})

stoDeskRouter.post('/services', requireRole('admin'), requirePermission('services.edit'), async (req, res) => {
  const b = req.body || {}
  const error = validateServiceBody(b, false)
  if (error) return res.status(400).json({ error })
  const id = newId()
  await query(
    `INSERT INTO service_types (id, slug, title, category, short_description, description, price_from, duration_minutes, is_active, online_booking)
     VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9)`,
    [
      id,
      await uniqueSlug(b.title),
      b.title.trim(),
      b.category?.trim() || null,
      b.shortDescription?.trim() || null,
      Math.round(Number(b.priceFrom)),
      Number(b.durationMinutes),
      b.isActive !== false,
      b.onlineBooking !== false,
    ],
  )
  if (Array.isArray(b.shops)) await writeShopRows(id, b.shops)
  await logAudit(req.admin, { entity: 'service', entityId: id, message: `Добавлена услуга «${b.title.trim()}»: ${Number(b.durationMinutes)} мин, от ${Math.round(Number(b.priceFrom))} ₽` })
  res.status(201).json((await loadServices()).find((s) => s.id === id))
})

stoDeskRouter.patch('/services/:id', requireRole('admin', 'sto_admin'), requirePermission('services.edit'), async (req, res) => {
  const service = await one('SELECT * FROM service_types WHERE id = $1', [req.params.id])
  if (!service) return res.status(404).json({ error: 'not_found' })
  const b = req.body || {}
  const error = validateServiceBody(b, true)
  if (error) return res.status(400).json({ error })

  // sto_admin tunes only their own branch's row (offered / duration / price there); the shared
  // catalog entry itself belongs to the main admin.
  if (req.admin.role === 'sto_admin') {
    if (Array.isArray(b.shops)) {
      await writeShopRows(service.id, b.shops, req.admin.shop_id)
      const mine = b.shops.find((x) => x.shopId === req.admin.shop_id)
      if (mine) {
        await logAudit(req.admin, {
          shopId: req.admin.shop_id,
          entity: 'service',
          entityId: service.id,
          message: `«${service.title}» в филиале: ${mine.offered === false ? 'выключена' : 'включена'}${mine.durationMinutes ? `, ${mine.durationMinutes} мин` : ''}${mine.priceFrom ? `, от ${mine.priceFrom} ₽` : ''}`,
        })
      }
    }
    return res.json((await loadServices()).find((s) => s.id === service.id))
  }

  await query(
    `UPDATE service_types SET title = $1, category = $2, short_description = $3, price_from = $4, duration_minutes = $5,
       is_active = $6, online_booking = $7 WHERE id = $8`,
    [
      'title' in b ? b.title.trim() : service.title,
      'category' in b ? b.category?.trim() || null : service.category,
      'shortDescription' in b ? b.shortDescription?.trim() || null : service.short_description,
      'priceFrom' in b ? Math.round(Number(b.priceFrom)) : service.price_from,
      'durationMinutes' in b ? Number(b.durationMinutes) : service.duration_minutes,
      'isActive' in b ? b.isActive !== false : service.is_active,
      'onlineBooking' in b ? b.onlineBooking !== false : service.online_booking,
      service.id,
    ],
  )
  if (Array.isArray(b.shops)) await writeShopRows(service.id, b.shops)
  const after = await one('SELECT * FROM service_types WHERE id = $1', [service.id])
  const changes = [
    after.title !== service.title && `название «${after.title}»`,
    after.duration_minutes !== service.duration_minutes && `${service.duration_minutes} → ${after.duration_minutes} мин`,
    after.price_from !== service.price_from && `цена ${service.price_from} → ${after.price_from} ₽`,
    after.is_active !== service.is_active && (after.is_active ? 'включена' : 'выключена'),
    after.online_booking !== service.online_booking && `онлайн-запись ${after.online_booking ? 'включена' : 'выключена'}`,
    Array.isArray(b.shops) && 'настройки по филиалам',
  ].filter(Boolean)
  if (changes.length) await logAudit(req.admin, { entity: 'service', entityId: service.id, message: `Услуга «${service.title}»: ${changes.join(', ')}` })
  res.json((await loadServices()).find((s) => s.id === service.id))
})

stoDeskRouter.delete('/services/:id', requireRole('admin'), requirePermission('services.edit'), async (req, res) => {
  const used = await one('SELECT count(*)::int AS n FROM bookings WHERE service_id = $1', [req.params.id])
  // Deleting would blank the service on every past booking (FK is ON DELETE SET NULL) — make the
  // admin switch it off instead once it has history.
  if (used.n > 0) return res.status(409).json({ error: 'has_bookings', count: used.n })
  const gone = await one('SELECT title FROM service_types WHERE id = $1', [req.params.id])
  await query('DELETE FROM service_types WHERE id = $1', [req.params.id])
  if (gone) await logAudit(req.admin, { entity: 'service', entityId: req.params.id, message: `Удалена услуга «${gone.title}»` })
  res.json({ ok: true })
})

// ---- branches ----

stoDeskRouter.get('/branches', async (req, res) => {
  const scoped = req.admin.role === 'sto_admin' ? req.admin.shop_id : null
  const shops = await many(`SELECT * FROM shops ${scoped ? 'WHERE id = $1' : ''} ORDER BY id`, scoped ? [scoped] : [])
  const result = []
  for (const sh of shops) {
    const admins = await many(
      "SELECT id, full_name, username, role, position FROM admin_users WHERE role = 'sto_admin' AND shop_id = $1 ORDER BY display_order",
      [sh.id],
    )
    const masters = await many(
      `SELECT e.id, e.full_name, e.username, e.position, e.online_booking_enabled, e.shop_id FROM admin_users e
       WHERE e.role = 'master' AND ${MASTER_IN_SHOP_SQL} ORDER BY e.display_order`,
      [sh.id],
    )
    const today = await one(
      "SELECT count(*)::int AS n FROM bookings WHERE shop_id = $1 AND date = current_date AND status != 'cancelled'",
      [sh.id],
    )
    const services = await one('SELECT count(*)::int AS n FROM service_shop_effective WHERE shop_id = $1 AND offered', [sh.id])
    // Today's state of the branch: who's on shift and what's wrong right now.
    const todayIso = (await one("SELECT to_char(current_date, 'YYYY-MM-DD') AS d")).d
    let mastersToday = 0
    for (const m of masters) if (await masterWorksInShopOn(m, sh.id, todayIso)) mastersToday++
    const problems = await one(
      `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
              count(*) FILTER (WHERE master_id IS NULL AND status IN ('pending', 'confirmed', 'arrived'))::int AS no_master,
              count(*) FILTER (WHERE status IN ('pending', 'confirmed') AND (date + time::time + interval '10 minutes') < localtimestamp)::int AS late
       FROM bookings WHERE shop_id = $1 AND date = current_date`,
      [sh.id],
    )
    result.push({
      id: sh.id,
      name: sh.name,
      address: sh.address ?? undefined,
      phone: sh.phone ?? undefined,
      openTime: String(sh.open_time).slice(0, 5),
      closeTime: String(sh.close_time).slice(0, 5),
      admins: admins.map((a) => ({ id: a.id, fullName: a.full_name ?? a.username, position: a.position ?? undefined })),
      masters: masters.map((m) => ({
        id: m.id,
        fullName: m.full_name ?? m.username,
        position: m.position ?? undefined,
        onlineBookingEnabled: m.online_booking_enabled,
        homeShop: m.shop_id === sh.id,
      })),
      todayBookings: today.n,
      servicesOffered: services.n,
      mastersToday,
      problemsToday: { pending: problems.pending, noMaster: problems.no_master, late: problems.late },
      slotStepMinutes: sh.slot_step_minutes,
      onlineBookingEnabled: sh.online_booking_enabled,
      bookingHorizonDays: sh.booking_horizon_days,
    })
  }
  res.json(result)
})

// ---- clients ----

stoDeskRouter.get('/clients', requirePermission('clients.view'), async (req, res) => {
  const shopId = scopedShopId(req)
  const q = String(req.query.q ?? '').trim()
  const params = []
  const conds = []
  if (shopId) {
    params.push(shopId)
    conds.push(`b.shop_id = $${params.length}`)
  }
  if (q) {
    params.push(`%${q}%`)
    const p = `$${params.length}`
    const text = `u.name ILIKE ${p} OR b.contact_name ILIKE ${p} OR u.email ILIKE ${p} OR v.plate ILIKE ${p}`
    const digits = q.replace(/\D/g, '')
    if (digits.length >= 3) {
      params.push(`%${digits}%`)
      conds.push(`(${text} OR regexp_replace(COALESCE(b.contact_phone, u.phone, ''), '\\D', '', 'g') LIKE $${params.length})`)
    } else {
      conds.push(`(${text})`)
    }
  }
  const rows = await many(
    `SELECT u.id, u.email, u.bonus_balance,
            COALESCE(max(u.name), max(b.contact_name)) AS name,
            COALESCE(max(b.contact_phone), max(u.phone)) AS phone,
            count(DISTINCT b.id)::int AS bookings_total,
            count(DISTINCT b.id) FILTER (WHERE b.status IN ('arrived', 'in_progress', 'completed'))::int AS visits,
            count(DISTINCT b.id) FILTER (WHERE b.status = 'no_show')::int AS no_shows,
            max(b.date) FILTER (WHERE b.status IN ('arrived', 'in_progress', 'completed')) AS last_visit,
            min(b.date) FILTER (WHERE b.date >= current_date AND b.status IN ('pending', 'confirmed')) AS next_visit,
            array_remove(array_agg(DISTINCT NULLIF(trim(concat_ws(' ', v.make, v.model)), '')), NULL) AS vehicles,
            max(b.date) AS last_booking
     FROM users u
     JOIN bookings b ON b.user_id = u.id
     LEFT JOIN vehicles v ON v.id = b.vehicle_id
     ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
     GROUP BY u.id
     ORDER BY last_booking DESC
     LIMIT 300`,
    params,
  )
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name ?? undefined,
      phone: r.phone ?? undefined,
      email: r.email.endsWith('@guest.sportavto35.local') ? undefined : r.email,
      bonusBalance: r.bonus_balance,
      bookingsTotal: r.bookings_total,
      visits: r.visits,
      noShows: r.no_shows,
      lastVisit: r.last_visit ? String(r.last_visit) : undefined,
      nextVisit: r.next_visit ? String(r.next_visit) : undefined,
      vehicles: r.vehicles ?? [],
    })),
  )
})

// ---- chats inbox ----

stoDeskRouter.get('/chats', requirePermission('chats.use'), async (req, res) => {
  const shopId = scopedShopId(req)
  const rows = await many(
    `SELECT b.id, b.date, b.time, b.status, b.contact_name, b.contact_phone, s.title AS service_title, sh.name AS shop_name,
            lm.body AS last_body, lm.sender_type AS last_sender, lm.created_at AS last_at, lm.attachment_type AS last_attachment,
            (SELECT count(*)::int FROM booking_messages bm WHERE bm.booking_id = b.id AND bm.sender_type = 'customer'
               AND bm.created_at > COALESCE(b.staff_read_at, '-infinity')) AS unread
     FROM bookings b
     JOIN LATERAL (SELECT * FROM booking_messages m WHERE m.booking_id = b.id ORDER BY m.created_at DESC LIMIT 1) lm ON true
     LEFT JOIN service_types s ON s.id = b.service_id
     LEFT JOIN shops sh ON sh.id = b.shop_id
     ${shopId ? 'WHERE b.shop_id = $1' : ''}
     ORDER BY lm.created_at DESC
     LIMIT 200`,
    shopId ? [shopId] : [],
  )
  res.json(
    rows.map((r) => ({
      bookingId: r.id,
      date: String(r.date),
      time: r.time,
      status: r.status,
      contactName: r.contact_name ?? undefined,
      contactPhone: r.contact_phone ?? undefined,
      serviceTitle: r.service_title ?? undefined,
      shopName: r.shop_name ?? undefined,
      lastBody: r.last_body,
      lastSender: r.last_sender,
      lastAt: r.last_at,
      lastAttachment: r.last_attachment ?? undefined,
      unread: r.unread,
    })),
  )
})

// ---- master summary (profile card) ----

stoDeskRouter.get('/masters/:id/summary', async (req, res) => {
  const m = await one(
    `SELECT e.*, ARRAY(SELECT ms.shop_id FROM master_shops ms WHERE ms.master_id = e.id) AS extra_shops
     FROM admin_users e WHERE e.id = $1 AND e.role = 'master'`,
    [req.params.id],
  )
  if (!m) return res.status(404).json({ error: 'not_found' })
  if (req.admin.role === 'sto_admin' && m.shop_id !== req.admin.shop_id && !m.extra_shops.includes(req.admin.shop_id)) {
    return res.status(403).json({ error: 'forbidden' })
  }
  const stats = await one(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'completed')::int AS completed,
            count(*) FILTER (WHERE status = 'no_show')::int AS no_show,
            count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
     FROM bookings WHERE master_id = $1 AND date BETWEEN current_date - 30 AND current_date`,
    [m.id],
  )
  const future = await one(
    "SELECT count(*)::int AS n, min(date) AS first FROM bookings WHERE master_id = $1 AND date >= current_date AND status IN ('pending', 'confirmed')",
    [m.id],
  )
  res.json({
    last30: { total: stats.total, completed: stats.completed, noShow: stats.no_show, cancelled: stats.cancelled },
    futureBookings: future.n,
    firstFutureDate: future.first ? String(future.first) : undefined,
  })
})

// ---- action history («История»): booking events + schedule changes + admin_audit ----

stoDeskRouter.get('/history', requirePermission('history.view'), async (req, res) => {
  const shopId = scopedShopId(req)
  const limit = Math.min(Number(req.query.limit) || 150, 500)
  const rows = await many(
    `SELECT * FROM (
       SELECT ev.created_at, ev.actor_name, 'booking' AS kind, ev.message,
              concat_ws(' · ', b.contact_name, to_char(b.date, 'DD.MM'), left(b.time, 5)) AS subject, b.id AS ref_id, b.shop_id,
              NULL::jsonb AS before_json, NULL::jsonb AS after_json
       FROM booking_events ev JOIN bookings b ON b.id = ev.booking_id
       UNION ALL
       SELECT h.created_at, h.actor_name, 'schedule', h.action, concat_ws(' · ', m.full_name, to_char(h.date, 'DD.MM')), h.master_id,
              m.shop_id, h.before_json, h.after_json
       FROM schedule_history h JOIN admin_users m ON m.id = h.master_id
       UNION ALL
       SELECT a.created_at, a.actor_name, a.entity, a.message, NULL, a.entity_id, a.shop_id, NULL, NULL FROM admin_audit a
     ) x
     WHERE ($1::text IS NULL OR x.shop_id = $1 OR x.shop_id IS NULL)
       AND ($3::text IS NULL OR x.ref_id = $3)
     ORDER BY created_at DESC LIMIT $2`,
    [shopId, limit, req.query.entityId ? String(req.query.entityId) : null],
  )
  res.json(
    rows.map((r) => ({
      at: r.created_at,
      actor: r.actor_name ?? undefined,
      kind: r.kind,
      message: r.message,
      subject: r.subject ?? undefined,
      refId: r.ref_id ?? undefined,
      before: r.before_json ?? undefined,
      after: r.after_json ?? undefined,
    })),
  )
})
