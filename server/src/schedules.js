import { Router } from 'express'
import { one, many, query } from './db.js'
import { newId } from './crypto.js'
import { requireAdmin } from './adminAuth.js'
import { sendAdminPush } from './push.js'
import { requirePermission } from './permissions.js'

export const schedulesRouter = Router()
schedulesRouter.use(requireAdmin)
// Reading the schedule vs changing it (permissions.js).
schedulesRouter.use((req, res, next) => requirePermission(req.method === 'GET' ? 'schedule.view' : 'schedule.edit')(req, res, next))

const SHIFT_TYPES = ['work', 'remote', 'day_off', 'vacation', 'sick', 'business_trip', 'training', 'absence']
const WORKING_TYPES = new Set(['work', 'remote'])

function toRule(r) {
  return {
    id: r.id,
    masterId: r.master_id,
    weekday: r.weekday ?? undefined,
    date: r.date ? String(r.date) : undefined,
    startTime: r.start_time ?? undefined,
    endTime: r.end_time ?? undefined,
    isDayOff: r.is_day_off,
    shiftType: r.shift_type ?? 'work',
    breakMinutes: r.break_minutes ?? 0,
    comment: r.comment ?? undefined,
    status: r.status ?? 'published',
    updatedAt: r.updated_at ?? undefined,
    // Branch this shift is worked in; undefined = the master's home branch.
    shopId: r.shop_id ?? undefined,
  }
}

function toHistory(h) {
  return {
    id: h.id,
    masterId: h.master_id,
    date: h.date ? String(h.date) : undefined,
    action: h.action,
    before: h.before_json ?? undefined,
    after: h.after_json ?? undefined,
    actorName: h.actor_name ?? undefined,
    createdAt: h.created_at,
  }
}

async function logHistory(masterId, date, action, before, after, admin) {
  await query(
    `INSERT INTO schedule_history (id, master_id, date, action, before_json, after_json, actor_id, actor_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [newId(), masterId, date ?? null, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, admin.id, admin.full_name ?? admin.username],
  )
}

// Masters come with extra_shop_ids (master_shops) so the checks below can see every branch a
// master works in, not just their home one.
const SELECT_MASTER = `SELECT e.*, ARRAY(SELECT ms.shop_id FROM master_shops ms WHERE ms.master_id = e.id) AS extra_shop_ids
  FROM admin_users e WHERE e.role = 'master'`

async function loadMaster(id) {
  return one(`${SELECT_MASTER} AND e.id = $1`, [id])
}

function worksInShop(master, shopId) {
  return !!shopId && (master.shop_id === shopId || (master.extra_shop_ids ?? []).includes(shopId))
}

// admin: any master. sto_admin: masters working in their shop (home or extra branch). master: own record.
function canView(req, master) {
  if (req.admin.role === 'admin') return true
  if (req.admin.role === 'sto_admin') return worksInShop(master, req.admin.shop_id)
  if (req.admin.role === 'master') return master.id === req.admin.id
  return false
}

function canEdit(req, master) {
  return canView(req, master)
}

// Which branch a new/updated shift is worked in, stored as NULL when it's the home branch.
// sto_admin always writes shifts for their own branch; admin may pass any branch the master
// works in. Returns { shopId } or { error }.
function resolveShiftShop(req, master, requested) {
  const target = req.admin.role === 'sto_admin' ? req.admin.shop_id : requested || master.shop_id
  if (target && !worksInShop(master, target)) return { error: 'master_not_in_shop' }
  return { shopId: target && target !== master.shop_id ? target : null }
}

// sto_admin may not overwrite a shift another branch has already planned for that day.
function ownsExistingShift(req, master, existing) {
  if (!existing || req.admin.role !== 'sto_admin') return true
  return (existing.shop_id ?? master.shop_id) === req.admin.shop_id
}

function toMinutes(time) {
  const [h, m] = String(time).slice(0, 5).split(':').map(Number)
  return h * 60 + m
}

// Bookings that would fall outside [startTime, endTime) on that date (or ALL non-cancelled
// bookings, if the day is being marked a non-working day) — the real, meaningful "conflict" for
// this schema, since a master only ever has one shift per day (see uq_master_schedules_date).
// shiftShopId (effective branch of the new shift) — a booking at a different branch that day is
// stranded too, since the master will be somewhere else.
async function findBookingConflicts(masterId, date, isDayOff, startTime, endTime, shiftShopId) {
  const bookings = await many(
    `SELECT b.id, b.time, b.contact_name, b.shop_id, COALESCE(b.duration_override_minutes, se.duration_minutes, 60) AS duration
     FROM bookings b LEFT JOIN service_shop_effective se ON se.service_id = b.service_id AND se.shop_id = b.shop_id
     WHERE b.master_id = $1 AND b.date = $2 AND b.status NOT IN ('cancelled', 'no_show', 'completed')`,
    [masterId, date],
  )
  const toConflict = (b) => ({ id: b.id, time: b.time, contactName: b.contact_name ?? undefined })
  if (isDayOff) return bookings.map(toConflict)
  const startMin = toMinutes(startTime)
  const endMin = toMinutes(endTime)
  return bookings
    .filter((b) => {
      const bStart = toMinutes(b.time)
      const bEnd = bStart + Number(b.duration)
      return bStart < startMin || bEnd > endMin || (shiftShopId && b.shop_id && b.shop_id !== shiftShopId)
    })
    .map(toConflict)
}

// Non-blocking heads-up when the gap to the adjacent day's shift is under the org's minimum rest
// setting — informational only, never prevents a save (see section 19 of the redesign brief).
async function restWarning(masterId, date, startTime, endTime) {
  if (!startTime || !endTime) return null
  const settings = await one('SELECT schedule_min_rest_hours FROM site_settings WHERE id = 1')
  const minRest = settings?.schedule_min_rest_hours ?? 11
  const prevDate = new Date(`${date}T00:00:00Z`)
  prevDate.setUTCDate(prevDate.getUTCDate() - 1)
  const prevIso = prevDate.toISOString().slice(0, 10)
  const prev = await one(
    "SELECT end_time FROM master_schedules WHERE master_id = $1 AND date = $2 AND status = 'published' AND is_day_off = false",
    [masterId, prevIso],
  )
  if (prev?.end_time) {
    const gap = 24 - toMinutes(prev.end_time) / 60 + toMinutes(startTime) / 60
    if (gap < minRest) return `Отдых между сменами ${gap.toFixed(1)} ч — меньше нормы (${minRest} ч)`
  }
  return null
}

// ---- templates ----

schedulesRouter.get('/templates', async (req, res) => {
  const shopId = req.query.shopId
  const rows = shopId
    ? await many('SELECT * FROM schedule_templates WHERE shop_id = $1 OR shop_id IS NULL ORDER BY name', [shopId])
    : await many('SELECT * FROM schedule_templates ORDER BY name')
  res.json(
    rows.map((t) => ({
      id: t.id,
      name: t.name,
      shopId: t.shop_id ?? undefined,
      workDays: t.work_days,
      offDays: t.off_days,
      startTime: t.start_time?.slice(0, 5),
      endTime: t.end_time?.slice(0, 5),
      breakMinutes: t.break_minutes,
    })),
  )
})

schedulesRouter.post('/templates', async (req, res) => {
  const b = req.body || {}
  if (typeof b.name !== 'string' || !b.name.trim()) return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  await query(
    `INSERT INTO schedule_templates (id, name, shop_id, work_days, off_days, start_time, end_time, break_minutes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, b.name.trim(), b.shopId ?? null, Number(b.workDays) || 1, Number(b.offDays) || 0, b.startTime || '09:00', b.endTime || '21:00', Number(b.breakMinutes) || 0],
  )
  const row = await one('SELECT * FROM schedule_templates WHERE id = $1', [id])
  res.status(201).json({
    id: row.id,
    name: row.name,
    shopId: row.shop_id ?? undefined,
    workDays: row.work_days,
    offDays: row.off_days,
    startTime: row.start_time?.slice(0, 5),
    endTime: row.end_time?.slice(0, 5),
    breakMinutes: row.break_minutes,
  })
})

schedulesRouter.delete('/templates/:id', async (req, res) => {
  await query('DELETE FROM schedule_templates WHERE id = $1', [req.params.id])
  res.json({ ok: true })
})

// ---- holidays ----

schedulesRouter.get('/holidays', async (req, res) => {
  const shopId = req.query.shopId
  const rows = shopId
    ? await many('SELECT * FROM schedule_holidays WHERE shop_id = $1 OR shop_id IS NULL ORDER BY date', [shopId])
    : await many('SELECT * FROM schedule_holidays ORDER BY date')
  res.json(rows.map((h) => ({ id: h.id, date: String(h.date), name: h.name, shopId: h.shop_id ?? undefined })))
})

schedulesRouter.post('/holidays', async (req, res) => {
  const b = req.body || {}
  if (typeof b.date !== 'string' || typeof b.name !== 'string') return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  await query('INSERT INTO schedule_holidays (id, date, name, shop_id) VALUES ($1,$2,$3,$4) ON CONFLICT (date, shop_id) DO UPDATE SET name = $3', [
    id,
    b.date,
    b.name,
    b.shopId ?? null,
  ])
  res.status(201).json({ ok: true })
})

schedulesRouter.delete('/holidays/:id', async (req, res) => {
  await query('DELETE FROM schedule_holidays WHERE id = $1', [req.params.id])
  res.json({ ok: true })
})

// ---- day-off requests ----

schedulesRouter.get('/day-off-requests', async (req, res) => {
  let rows
  if (req.admin.role === 'master') {
    rows = await many('SELECT * FROM day_off_requests WHERE master_id = $1 ORDER BY created_at DESC', [req.admin.id])
  } else if (req.admin.role === 'sto_admin') {
    rows = await many(
      `SELECT r.* FROM day_off_requests r JOIN admin_users m ON m.id = r.master_id
       WHERE m.shop_id = $1 ORDER BY r.created_at DESC`,
      [req.admin.shop_id],
    )
  } else {
    rows = await many('SELECT * FROM day_off_requests ORDER BY created_at DESC')
  }
  res.json(
    rows.map((r) => ({
      id: r.id,
      masterId: r.master_id,
      date: String(r.date),
      reason: r.reason ?? undefined,
      status: r.status,
      createdAt: r.created_at,
    })),
  )
})

schedulesRouter.post('/day-off-requests', async (req, res) => {
  if (req.admin.role !== 'master') return res.status(403).json({ error: 'forbidden' })
  const { date, reason } = req.body || {}
  if (typeof date !== 'string') return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  await query('INSERT INTO day_off_requests (id, master_id, date, reason) VALUES ($1,$2,$3,$4)', [id, req.admin.id, date, reason ?? null])
  await sendAdminPush(req.admin.shop_id, req.admin.id, {
    title: 'Запрос на выходной',
    body: `${req.admin.full_name ?? req.admin.username} просит выходной ${date}`,
    url: '/admin/schedule',
  })
  res.status(201).json({ ok: true })
})

schedulesRouter.patch('/day-off-requests/:id', async (req, res) => {
  if (req.admin.role === 'master') return res.status(403).json({ error: 'forbidden' })
  const request = await one('SELECT * FROM day_off_requests WHERE id = $1', [req.params.id])
  if (!request) return res.status(404).json({ error: 'not_found' })
  const master = await loadMaster(request.master_id)
  if (!master || !canEdit(req, master)) return res.status(403).json({ error: 'forbidden' })
  const status = req.body?.status
  if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'invalid_request' })

  await query('UPDATE day_off_requests SET status = $1, resolved_by = $2, resolved_at = now() WHERE id = $3', [status, req.admin.id, req.params.id])
  if (status === 'approved') {
    await query(
      `INSERT INTO master_schedules (id, master_id, date, is_day_off, shift_type, status, updated_by)
       VALUES ($1,$2,$3,true,'day_off','published',$4)
       ON CONFLICT (master_id, date) WHERE date IS NOT NULL
       DO UPDATE SET is_day_off = true, shift_type = 'day_off', start_time = NULL, end_time = NULL, status = 'published', updated_by = $4, updated_at = now()`,
      [newId(), request.master_id, request.date, req.admin.id],
    )
    await logHistory(request.master_id, request.date, 'day_off_approved', null, { isDayOff: true }, req.admin)
  }
  await sendAdminPush(master.shop_id, master.id, {
    title: status === 'approved' ? 'Выходной одобрен' : 'Выходной отклонён',
    body: `${String(request.date)}`,
    url: '/schedule',
  })
  res.json({ ok: true })
})

// ---- shift swap requests ----

schedulesRouter.get('/swap-requests', async (req, res) => {
  let rows
  if (req.admin.role === 'master') {
    rows = await many('SELECT * FROM shift_swap_requests WHERE from_master_id = $1 OR to_master_id = $1 ORDER BY created_at DESC', [req.admin.id])
  } else if (req.admin.role === 'sto_admin') {
    rows = await many(
      `SELECT r.* FROM shift_swap_requests r
       JOIN admin_users m1 ON m1.id = r.from_master_id
       WHERE m1.shop_id = $1 ORDER BY r.created_at DESC`,
      [req.admin.shop_id],
    )
  } else {
    rows = await many('SELECT * FROM shift_swap_requests ORDER BY created_at DESC')
  }
  res.json(
    rows.map((r) => ({
      id: r.id,
      fromMasterId: r.from_master_id,
      toMasterId: r.to_master_id,
      date: String(r.date),
      status: r.status,
      createdAt: r.created_at,
    })),
  )
})

schedulesRouter.post('/swap-requests', async (req, res) => {
  if (req.admin.role !== 'master') return res.status(403).json({ error: 'forbidden' })
  const { toMasterId, date } = req.body || {}
  if (typeof toMasterId !== 'string' || typeof date !== 'string') return res.status(400).json({ error: 'invalid_request' })
  const id = newId()
  await query('INSERT INTO shift_swap_requests (id, from_master_id, to_master_id, date) VALUES ($1,$2,$3,$4)', [id, req.admin.id, toMasterId, date])
  await sendAdminPush(req.admin.shop_id, toMasterId, {
    title: 'Предложение обмена сменой',
    body: `${req.admin.full_name ?? req.admin.username} предлагает обменяться сменой ${date}`,
    url: '/schedule',
  })
  res.status(201).json({ ok: true })
})

// The target master accepts/declines first; only after that can an admin approve and actually
// swap the two masters' hours for that date.
schedulesRouter.patch('/swap-requests/:id', async (req, res) => {
  const request = await one('SELECT * FROM shift_swap_requests WHERE id = $1', [req.params.id])
  if (!request) return res.status(404).json({ error: 'not_found' })
  const action = req.body?.action
  const fromMaster = await loadMaster(request.from_master_id)
  const toMaster = await loadMaster(request.to_master_id)

  if (action === 'accept' || action === 'decline') {
    if (req.admin.id !== request.to_master_id) return res.status(403).json({ error: 'forbidden' })
    await query('UPDATE shift_swap_requests SET status = $1 WHERE id = $2', [action === 'accept' ? 'accepted' : 'declined', req.params.id])
    if (action === 'accept') {
      await sendAdminPush(fromMaster.shop_id, null, {
        title: 'Обмен сменой принят — нужно подтверждение',
        body: `${toMaster.full_name ?? toMaster.username} принял(а) обмен на ${String(request.date)}`,
        url: '/admin/schedule',
      })
    }
    return res.json({ ok: true })
  }

  if (action === 'approve') {
    if (!canEdit(req, fromMaster) || !canEdit(req, toMaster)) return res.status(403).json({ error: 'forbidden' })
    if (request.status !== 'accepted') return res.status(400).json({ error: 'not_accepted_yet' })
    const dateStr = String(request.date)
    const weekday = new Date(`${dateStr}T00:00:00Z`).getUTCDay()
    const shiftFor = async (masterId) => {
      const override = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [masterId, dateStr])
      if (override) return override
      return one('SELECT * FROM master_schedules WHERE master_id = $1 AND weekday = $2', [masterId, weekday])
    }
    const shiftA = await shiftFor(request.from_master_id)
    const shiftB = await shiftFor(request.to_master_id)
    const upsert = async (masterId, source) => {
      const isDayOff = source ? source.is_day_off : true
      const shiftType = source ? source.shift_type : 'day_off'
      await query(
        `INSERT INTO master_schedules (id, master_id, date, is_day_off, shift_type, start_time, end_time, break_minutes, status, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'published',$9)
         ON CONFLICT (master_id, date) WHERE date IS NOT NULL
         DO UPDATE SET is_day_off = $4, shift_type = $5, start_time = $6, end_time = $7, break_minutes = $8, status = 'published', updated_by = $9, updated_at = now()`,
        [newId(), masterId, dateStr, isDayOff, shiftType, isDayOff ? null : source.start_time, isDayOff ? null : source.end_time, source?.break_minutes ?? 0, req.admin.id],
      )
    }
    await upsert(request.from_master_id, shiftB)
    await upsert(request.to_master_id, shiftA)
    await query("UPDATE shift_swap_requests SET status = 'approved', resolved_at = now() WHERE id = $1", [req.params.id])
    await logHistory(request.from_master_id, dateStr, 'swap_approved', null, { withMasterId: request.to_master_id }, req.admin)
    await logHistory(request.to_master_id, dateStr, 'swap_approved', null, { withMasterId: request.from_master_id }, req.admin)
    await sendAdminPush(fromMaster.shop_id, fromMaster.id, { title: 'Обмен сменой подтверждён', body: dateStr, url: '/schedule' })
    await sendAdminPush(toMaster.shop_id, toMaster.id, { title: 'Обмен сменой подтверждён', body: dateStr, url: '/schedule' })
    return res.json({ ok: true })
  }

  if (action === 'reject') {
    if (!canEdit(req, fromMaster)) return res.status(403).json({ error: 'forbidden' })
    await query("UPDATE shift_swap_requests SET status = 'rejected', resolved_at = now() WHERE id = $1", [req.params.id])
    return res.json({ ok: true })
  }

  res.status(400).json({ error: 'invalid_action' })
})

// ---- bulk range read (one round trip for the whole grid instead of one call per master) ----

schedulesRouter.get('/range', async (req, res) => {
  const ids = String(req.query.masterIds || '').split(',').filter(Boolean)
  if (ids.length === 0) return res.json({})
  const masters = await many(`${SELECT_MASTER} AND e.id = ANY($1::text[])`, [ids])
  const visibleIds = masters.filter((m) => canView(req, m)).map((m) => m.id)
  if (visibleIds.length === 0) return res.json({})

  const { from, to } = req.query
  const rows = await many(
    `SELECT * FROM master_schedules WHERE master_id = ANY($1::text[])
       AND (weekday IS NOT NULL OR (($2::date IS NULL OR date >= $2) AND ($3::date IS NULL OR date <= $3)))
       AND (status = 'published' OR master_id = $4 OR $5)`,
    [visibleIds, from || null, to || null, req.admin.role === 'master' ? req.admin.id : '', req.admin.role !== 'master'],
  )
  const byMaster = {}
  for (const id of visibleIds) byMaster[id] = []
  for (const r of rows) byMaster[r.master_id].push(toRule(r))
  res.json(byMaster)
})

// ---- history ----

schedulesRouter.get('/:masterId/history', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canView(req, master)) return res.status(403).json({ error: 'forbidden' })
  const { from, to } = req.query
  const rows = await many(
    `SELECT * FROM schedule_history WHERE master_id = $1
       AND ($2::date IS NULL OR date IS NULL OR date >= $2) AND ($3::date IS NULL OR date IS NULL OR date <= $3)
       ORDER BY created_at DESC LIMIT 200`,
    [req.params.masterId, from || null, to || null],
  )
  res.json(rows.map(toHistory))
})

// ---- single master weekly template + single-day CRUD (existing flow, extended) ----

schedulesRouter.get('/:masterId', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canView(req, master)) return res.status(403).json({ error: 'forbidden' })
  const rows = await many(
    'SELECT * FROM master_schedules WHERE master_id = $1 ORDER BY weekday NULLS LAST, date NULLS LAST',
    [req.params.masterId],
  )
  res.json(rows.map(toRule))
})

// Replace the full weekly template in one call: [{ weekday, startTime, endTime, isDayOff }, ...]
schedulesRouter.put('/:masterId/weekly', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canEdit(req, master)) return res.status(403).json({ error: 'forbidden' })
  // The weekly template spans every branch the master works in — it belongs to the home branch.
  if (req.admin.role === 'sto_admin' && master.shop_id !== req.admin.shop_id) return res.status(403).json({ error: 'forbidden' })

  const days = Array.isArray(req.body?.days) ? req.body.days : []
  await query('DELETE FROM master_schedules WHERE master_id = $1 AND weekday IS NOT NULL', [req.params.masterId])
  for (const d of days) {
    const weekday = Number(d.weekday)
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) continue
    const isDayOff = Boolean(d.isDayOff)
    const shiftType = isDayOff ? 'day_off' : 'work'
    const dayShop = d.shopId && d.shopId !== master.shop_id && worksInShop(master, d.shopId) ? d.shopId : null
    await query(
      `INSERT INTO master_schedules (id, master_id, weekday, start_time, end_time, is_day_off, shift_type, break_minutes, updated_by, shop_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [newId(), req.params.masterId, weekday, isDayOff ? null : d.startTime, isDayOff ? null : d.endTime, isDayOff, shiftType, Number(d.breakMinutes) || 0, req.admin.id, dayShop],
    )
  }
  await logHistory(req.params.masterId, null, 'weekly_template_saved', null, { days }, req.admin)
  const rows = await many(
    'SELECT * FROM master_schedules WHERE master_id = $1 ORDER BY weekday NULLS LAST, date NULLS LAST',
    [req.params.masterId],
  )
  res.json(rows.map(toRule))
})

// One-off shift for a specific date: work/remote/vacation/sick/etc, with break + comment.
// Body: { date, isDayOff, shiftType, startTime, endTime, breakMinutes, comment, status, force }
// Returns 409 { error: 'conflict', conflicts } if it would leave existing bookings stranded,
// unless force:true is passed (the client re-submits after the admin confirms).
schedulesRouter.post('/:masterId/overrides', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canEdit(req, master)) return res.status(403).json({ error: 'forbidden' })

  const b = req.body || {}
  if (typeof b.date !== 'string') return res.status(400).json({ error: 'invalid_request' })
  const isDayOff = Boolean(b.isDayOff)
  const shiftType = SHIFT_TYPES.includes(b.shiftType) ? b.shiftType : isDayOff ? 'day_off' : 'work'
  if (isDayOff === WORKING_TYPES.has(shiftType)) return res.status(400).json({ error: 'invalid_shift_type' })
  const shop = resolveShiftShop(req, master, b.shopId)
  if (shop.error) return res.status(400).json({ error: shop.error })

  const before = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, b.date])
  if (!ownsExistingShift(req, master, before)) return res.status(409).json({ error: 'other_shop', shopId: before.shop_id ?? master.shop_id })
  const status = b.status === 'draft' ? 'draft' : 'published'

  if (!b.force) {
    const conflicts = await findBookingConflicts(req.params.masterId, b.date, isDayOff, b.startTime, b.endTime, shop.shopId ?? master.shop_id)
    if (conflicts.length > 0) return res.status(409).json({ error: 'conflict', conflicts })
  }

  await query(
    `INSERT INTO master_schedules (id, master_id, date, start_time, end_time, is_day_off, shift_type, break_minutes, comment, status, updated_by, shop_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (master_id, date) WHERE date IS NOT NULL
     DO UPDATE SET start_time = $4, end_time = $5, is_day_off = $6, shift_type = $7, break_minutes = $8, comment = $9, status = $10, updated_by = $11, shop_id = $12, updated_at = now()`,
    [
      newId(),
      req.params.masterId,
      b.date,
      isDayOff ? null : b.startTime,
      isDayOff ? null : b.endTime,
      isDayOff,
      shiftType,
      Number(b.breakMinutes) || 0,
      b.comment || null,
      status,
      req.admin.id,
      shop.shopId,
    ],
  )
  const row = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, b.date])
  await logHistory(req.params.masterId, b.date, before ? 'shift_updated' : 'shift_created', before ? toRule(before) : null, toRule(row), req.admin)
  if (status === 'published') {
    await sendAdminPush(master.shop_id, master.id, {
      title: 'Смена изменена',
      body: `${b.date}: ${isDayOff ? shiftType : `${b.startTime}–${b.endTime}`}`,
      url: '/schedule',
    })
  }
  const warning = status === 'published' && !isDayOff ? await restWarning(req.params.masterId, b.date, b.startTime, b.endTime) : null
  res.json({ ...toRule(row), warning: warning ?? undefined })
})

schedulesRouter.delete('/:masterId/overrides/:date', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canEdit(req, master)) return res.status(403).json({ error: 'forbidden' })
  const before = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, req.params.date])
  if (!ownsExistingShift(req, master, before)) return res.status(409).json({ error: 'other_shop' })
  await query('DELETE FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, req.params.date])
  if (before) await logHistory(req.params.masterId, req.params.date, 'shift_deleted', toRule(before), null, req.admin)
  res.json({ ok: true })
})

// Move a shift from one date to another for the same master (drag & drop). Requires an existing
// override at fromDate; the target date is overwritten (with the same conflict/force protocol).
const SHIFT_TYPES_LABELS_RU = {
  day_off: 'выходной',
  vacation: 'отпуск',
  sick: 'больничный',
  business_trip: 'командировка',
  training: 'обучение',
  absence: 'отсутствие',
}

// Manual "send notification" button on a shift — reuses whatever is currently saved for that date.
schedulesRouter.post('/:masterId/notify', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canEdit(req, master)) return res.status(403).json({ error: 'forbidden' })
  const { date } = req.body || {}
  const row = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, date])
  if (!row) return res.status(404).json({ error: 'not_found' })
  const sent = await sendAdminPush(master.shop_id, master.id, {
    title: 'Напоминание о смене',
    body: `${date}: ${row.is_day_off ? SHIFT_TYPES_LABELS_RU[row.shift_type] ?? 'нерабочий день' : `${row.start_time?.slice(0, 5)}–${row.end_time?.slice(0, 5)}`}`,
    url: '/schedule',
  })
  res.json({ ok: true, sent })
})

schedulesRouter.post('/:masterId/move', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canEdit(req, master)) return res.status(403).json({ error: 'forbidden' })
  const { fromDate, toDate, force } = req.body || {}
  const source = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, fromDate])
  if (!source) return res.status(404).json({ error: 'nothing_to_move' })

  if (!ownsExistingShift(req, master, source)) return res.status(409).json({ error: 'other_shop' })
  if (!force) {
    const conflicts = await findBookingConflicts(req.params.masterId, toDate, source.is_day_off, source.start_time, source.end_time, source.shop_id ?? master.shop_id)
    if (conflicts.length > 0) return res.status(409).json({ error: 'conflict', conflicts })
  }

  await query('DELETE FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, fromDate])
  await query(
    `INSERT INTO master_schedules (id, master_id, date, start_time, end_time, is_day_off, shift_type, break_minutes, comment, status, updated_by, shop_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (master_id, date) WHERE date IS NOT NULL
     DO UPDATE SET start_time = $4, end_time = $5, is_day_off = $6, shift_type = $7, break_minutes = $8, comment = $9, status = $10, updated_by = $11, shop_id = $12, updated_at = now()`,
    [newId(), req.params.masterId, toDate, source.start_time, source.end_time, source.is_day_off, source.shift_type, source.break_minutes, source.comment, source.status, req.admin.id, source.shop_id],
  )
  await logHistory(req.params.masterId, toDate, 'shift_moved', { date: fromDate }, { date: toDate }, req.admin)
  if (source.status === 'published') {
    await sendAdminPush(master.shop_id, master.id, { title: 'Смена перенесена', body: `${fromDate} → ${toDate}`, url: '/schedule' })
  }
  res.json({ ok: true })
})

// Copy one shift onto many dates for the same master.
schedulesRouter.post('/:masterId/copy', async (req, res) => {
  const master = await loadMaster(req.params.masterId)
  if (!master) return res.status(404).json({ error: 'not_found' })
  if (!canEdit(req, master)) return res.status(403).json({ error: 'forbidden' })
  const { fromDate, toDates } = req.body || {}
  const source = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [req.params.masterId, fromDate])
  if (!source) return res.status(404).json({ error: 'nothing_to_copy' })
  if (!Array.isArray(toDates) || toDates.length === 0) return res.status(400).json({ error: 'invalid_request' })

  for (const date of toDates) {
    await query(
      `INSERT INTO master_schedules (id, master_id, date, start_time, end_time, is_day_off, shift_type, break_minutes, comment, status, updated_by, shop_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (master_id, date) WHERE date IS NOT NULL
       DO UPDATE SET start_time = $4, end_time = $5, is_day_off = $6, shift_type = $7, break_minutes = $8, comment = $9, status = $10, updated_by = $11, shop_id = $12, updated_at = now()`,
      [newId(), req.params.masterId, date, source.start_time, source.end_time, source.is_day_off, source.shift_type, source.break_minutes, source.comment, source.status, req.admin.id, source.shop_id],
    )
    await logHistory(req.params.masterId, date, 'shift_copied', { from: fromDate }, { date }, req.admin)
  }
  res.json({ ok: true, count: toDates.length })
})

// ---- multi-employee bulk actions (mass-assign / apply template / delete range) ----
// New rows default to 'draft' so a big batch can be reviewed before it goes live — see
// schema.sql's note on master_schedules.status. Pass status:'published' to skip the review step.

schedulesRouter.post('/bulk-assign', async (req, res) => {
  const b = req.body || {}
  const masterIds = Array.isArray(b.masterIds) ? b.masterIds : []
  const dates = Array.isArray(b.dates) ? b.dates : []
  if (masterIds.length === 0 || dates.length === 0) return res.status(400).json({ error: 'invalid_request' })
  const isDayOff = Boolean(b.isDayOff)
  const shiftType = SHIFT_TYPES.includes(b.shiftType) ? b.shiftType : isDayOff ? 'day_off' : 'work'
  const status = b.status === 'published' ? 'published' : 'draft'

  let written = 0
  for (const masterId of masterIds) {
    const master = await loadMaster(masterId)
    if (!master || !canEdit(req, master)) continue
    const shop = resolveShiftShop(req, master, b.shopId)
    if (shop.error) continue
    for (const date of dates) {
      const existing = await one('SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2', [masterId, date])
      if (!ownsExistingShift(req, master, existing)) continue
      await query(
        `INSERT INTO master_schedules (id, master_id, date, start_time, end_time, is_day_off, shift_type, break_minutes, comment, status, updated_by, shop_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (master_id, date) WHERE date IS NOT NULL
         DO UPDATE SET start_time = $4, end_time = $5, is_day_off = $6, shift_type = $7, break_minutes = $8, comment = $9, status = $10, updated_by = $11, shop_id = $12, updated_at = now()`,
        [newId(), masterId, date, isDayOff ? null : b.startTime, isDayOff ? null : b.endTime, isDayOff, shiftType, Number(b.breakMinutes) || 0, b.comment || null, status, req.admin.id, shop.shopId],
      )
      written++
    }
    await logHistory(masterId, null, 'bulk_assign', null, { dates, shiftType, status }, req.admin)
  }
  res.json({ ok: true, count: written })
})

schedulesRouter.post('/bulk-delete', async (req, res) => {
  const b = req.body || {}
  const masterIds = Array.isArray(b.masterIds) ? b.masterIds : []
  const dates = Array.isArray(b.dates) ? b.dates : []
  if (masterIds.length === 0 || dates.length === 0) return res.status(400).json({ error: 'invalid_request' })
  let deleted = 0
  for (const masterId of masterIds) {
    const master = await loadMaster(masterId)
    if (!master || !canEdit(req, master)) continue
    const ownShop = req.admin.role === 'sto_admin' ? req.admin.shop_id : null
    const result = await query(
      'DELETE FROM master_schedules WHERE master_id = $1 AND date = ANY($2::date[]) AND ($3::text IS NULL OR COALESCE(shop_id, $4) = $3)',
      [masterId, dates, ownShop, master.shop_id],
    )
    deleted += result.rowCount
    await logHistory(masterId, null, 'bulk_delete', { dates }, null, req.admin)
  }
  res.json({ ok: true, count: deleted })
})

// Flip every 'draft' row for the given masters/period to 'published' — this is what actually
// makes a bulk-planned schedule live for booking availability, and notifies each master once.
schedulesRouter.post('/publish', async (req, res) => {
  const b = req.body || {}
  const masterIds = Array.isArray(b.masterIds) ? b.masterIds : []
  if (masterIds.length === 0 || !b.from || !b.to) return res.status(400).json({ error: 'invalid_request' })
  let publishedCount = 0
  for (const masterId of masterIds) {
    const master = await loadMaster(masterId)
    if (!master || !canEdit(req, master)) continue
    // sto_admin publishes only the drafts planned for their own branch.
    const ownShop = req.admin.role === 'sto_admin' ? req.admin.shop_id : null
    const result = await query(
      `UPDATE master_schedules SET status = 'published', updated_by = $1, updated_at = now()
       WHERE master_id = $2 AND date BETWEEN $3 AND $4 AND status = 'draft'
         AND ($5::text IS NULL OR COALESCE(shop_id, $6) = $5)`,
      [req.admin.id, masterId, b.from, b.to, ownShop, master.shop_id],
    )
    if (result.rowCount > 0) {
      publishedCount += result.rowCount
      await logHistory(masterId, null, 'published', null, { from: b.from, to: b.to, count: result.rowCount }, req.admin)
      await sendAdminPush(master.shop_id, master.id, {
        title: 'График опубликован',
        body: `Ваш график на ${b.from} — ${b.to} опубликован`,
        url: '/schedule',
      })
    }
  }
  res.json({ ok: true, count: publishedCount })
})
