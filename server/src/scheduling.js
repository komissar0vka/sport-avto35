import { many, one } from './db.js'

function toMinutes(time) {
  const [h, m] = String(time).slice(0, 5).split(':').map(Number)
  return h * 60 + m
}

// Matches a master (aliased `e`) who works in shop $1 — their home shop_id or an extra branch
// from master_shops. Shared by availability, the admin calendar and booking validation.
export const MASTER_IN_SHOP_SQL = '(e.shop_id = $1 OR EXISTS (SELECT 1 FROM master_shops ms WHERE ms.master_id = e.id AND ms.shop_id = $1))'

// Effective duration/price/availability of a service in one branch (see service_shop_effective).
export async function serviceInShop(serviceId, shopId) {
  return one('SELECT * FROM service_shop_effective WHERE service_id = $1 AND shop_id = $2', [serviceId, shopId])
}

export async function isMasterInShop(masterId, shopId) {
  return !!(await one(`SELECT id FROM admin_users e WHERE e.id = $2 AND e.role = 'master' AND e.is_active AND ${MASTER_IN_SHOP_SQL}`, [shopId, masterId]))
}

function toHHMM(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0')
  const m = String(minutes % 60).padStart(2, '0')
  return `${h}:${m}`
}

// Working hours for one master on one date: an explicit date override wins over the
// weekly template; if neither exists the master has no schedule set for that day at all.
// Only 'published' rows count toward real availability — a 'draft' shift from the planner
// (bulk-assign/template/copy, before the admin hits "Опубликовать") must never let a customer
// book against it. See schema.sql's note on master_schedules.status.
// shopId on the result is the branch that shift is worked in (NULL in the row = home branch).
async function masterHoursForDate(masterId, dateStr, weekday) {
  const override = await one("SELECT * FROM master_schedules WHERE master_id = $1 AND date = $2 AND status = 'published'", [masterId, dateStr])
  if (override) return override.is_day_off ? null : { start: override.start_time, end: override.end_time, shopId: override.shop_id ?? null }
  const weekly = await one("SELECT * FROM master_schedules WHERE master_id = $1 AND weekday = $2 AND status = 'published'", [masterId, weekday])
  if (weekly) return weekly.is_day_off ? null : { start: weekly.start_time, end: weekly.end_time, shopId: weekly.shop_id ?? null }
  return null
}

// Whether a resolved shift is worked in `shopId`: an explicit branch on the shift wins, otherwise
// it's the master's home branch. (No home branch known → don't exclude.)
function shiftInShop(hours, masterHomeShopId, shopId) {
  return (hours.shopId ?? masterHomeShopId ?? shopId) === shopId
}

// Returns { slots: [{ time, available, masterIds: [] }], masters: [{id, fullName}] }
// masterIds on a slot lists which masters are free at that time; a slot is available if that list is non-empty.
export async function computeAvailability({ shopId, date, durationMinutes, masterId, serviceId }) {
  const shop = await one('SELECT * FROM shops WHERE id = $1', [shopId])
  if (!shop) return { slots: [], masters: [] }

  const duration = durationMinutes && durationMinutes > 0 ? durationMinutes : shop.slot_step_minutes
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()

  // Inactive masters (is_active = false) are gone from booking entirely.
  const allMasters = await many(`SELECT id, full_name FROM admin_users e WHERE role = 'master' AND is_active AND ${MASTER_IN_SHOP_SQL}`, [shopId])
  let masters = await many(
    `SELECT id, full_name, shop_id FROM admin_users e WHERE role = 'master' AND is_active AND ${MASTER_IN_SHOP_SQL} AND online_booking_enabled = true`,
    [shopId],
  )
  if (masterId) masters = masters.filter((m) => m.id === masterId)
  if (serviceId) {
    const offering = await serviceInShop(serviceId, shopId)
    if (offering && !offering.offered) return { slots: [], masters: [] }
    // No master_services rows at all for a master = capable of every service (see schema.sql).
    const capable = new Set((await many('SELECT master_id FROM master_services WHERE service_id = $1', [serviceId])).map((r) => r.master_id))
    const configured = new Set((await many('SELECT DISTINCT master_id FROM master_services')).map((r) => r.master_id))
    masters = masters.filter((m) => !configured.has(m.id) || capable.has(m.id))
  }

  const openMin = toMinutes(shop.open_time)
  const closeMin = toMinutes(shop.close_time)
  const step = shop.slot_step_minutes

  // No staff onboarded yet for this shop at all: fall back to shop-level hours, capacity 1, no
  // master attached. Distinct from "masters exist but none matched the filters above" (online
  // booking disabled / wrong service) — that case should correctly show zero slots, not this fallback.
  if (allMasters.length === 0) {
    const existing = await many(
      "SELECT time FROM bookings WHERE shop_id = $1 AND date = $2 AND status != 'cancelled'",
      [shopId, date],
    )
    const taken = new Set(existing.map((b) => b.time))
    const slots = []
    for (let t = openMin; t + duration <= closeMin; t += step) {
      const time = toHHMM(t)
      slots.push({ time, available: !taken.has(time), masterIds: [] })
    }
    return { slots, masters: [] }
  }

  // A master can work in several branches, so their busy time is every booking of theirs that
  // day regardless of which branch it's in — not just this shop's.
  const bookings = await many(
    `SELECT b.time, b.master_id, COALESCE(b.duration_override_minutes, se.duration_minutes) AS duration
     FROM bookings b LEFT JOIN service_shop_effective se ON se.service_id = b.service_id AND se.shop_id = b.shop_id
     WHERE b.date = $1 AND b.status != 'cancelled' AND b.master_id = ANY($2::text[])`,
    [date, masters.map((m) => m.id)],
  )

  const busyByMaster = new Map()
  for (const b of bookings) {
    const start = toMinutes(b.time)
    const end = start + (b.duration || step)
    if (!busyByMaster.has(b.master_id)) busyByMaster.set(b.master_id, [])
    busyByMaster.get(b.master_id).push([start, end])
  }

  const masterHours = new Map()
  for (const m of masters) {
    masterHours.set(m.id, await masterHoursForDate(m.id, date, weekday))
  }

  const slots = []
  for (let t = openMin; t + duration <= closeMin; t += step) {
    const time = toHHMM(t)
    const freeMasterIds = []
    for (const m of masters) {
      const hours = masterHours.get(m.id)
      if (!hours || !shiftInShop(hours, m.shop_id, shopId)) continue
      if (t < toMinutes(hours.start) || t + duration > toMinutes(hours.end)) continue
      const busy = busyByMaster.get(m.id) || []
      const overlaps = busy.some(([bStart, bEnd]) => t < bEnd && t + duration > bStart)
      if (!overlaps) freeMasterIds.push(m.id)
    }
    slots.push({ time, available: freeMasterIds.length > 0, masterIds: freeMasterIds })
  }

  return { slots, masters: masters.map((m) => ({ id: m.id, fullName: m.full_name ?? undefined })) }
}

// Whether a master is free for [time, time+durationMinutes) on date, ignoring one booking (the one being moved).
// With shopId, the master's shift that day must also be worked in that branch.
export async function isMasterFree({ masterId, date, time, durationMinutes, excludeBookingId, shopId }) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
  const hours = await masterHoursForDate(masterId, date, weekday)
  if (!hours) return false
  if (shopId) {
    const master = await one('SELECT shop_id FROM admin_users WHERE id = $1', [masterId])
    if (!shiftInShop(hours, master?.shop_id, shopId)) return false
  }

  const start = toMinutes(time)
  const end = start + durationMinutes
  if (start < toMinutes(hours.start) || end > toMinutes(hours.end)) return false

  const others = await many(
    `SELECT b.time, COALESCE(b.duration_override_minutes, se.duration_minutes) AS duration
     FROM bookings b LEFT JOIN service_shop_effective se ON se.service_id = b.service_id AND se.shop_id = b.shop_id
     WHERE b.master_id = $1 AND b.date = $2 AND b.status != 'cancelled' AND ($3::text IS NULL OR b.id != $3)`,
    [masterId, date, excludeBookingId ?? null],
  )
  for (const b of others) {
    const bStart = toMinutes(b.time)
    const bEnd = bStart + (b.duration || durationMinutes)
    if (start < bEnd && end > bStart) return false
  }
  return true
}

// Whether a master has a published shift in `shopId` on `date` (sto. «Филиал» dashboard).
export async function masterWorksInShopOn(master, shopId, date) {
  const hours = await masterHoursForDate(master.id, date, new Date(`${date}T00:00:00Z`).getUTCDay())
  return !!hours && shiftInShop(hours, master.shop_id, shopId)
}
