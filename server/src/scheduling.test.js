import { describe, it, expect, vi, beforeEach } from 'vitest'

// db.js opens a real pg.Pool at import time (see its own module body), so any file that imports
// scheduling.js transitively needs this mocked out *before* that import happens — vi.mock is
// hoisted above imports by vitest, which is what makes this ordering safe.
vi.mock('./db.js', () => ({
  many: vi.fn(),
  one: vi.fn(),
}))

const { many, one } = await import('./db.js')
const { isMasterFree, computeAvailability } = await import('./scheduling.js')

// Routes each fake row-set by matching a keyword against the query text, instead of relying on
// call order — call order is an implementation detail that's already shifted once today (see the
// duration_override_minutes additions to these same queries) and would make brittle tests.
function fakeDb({ shop, masters = [], bookings = [], scheduleRows = [], serviceDurations = [], masterServicesForService = [], masterServicesConfigured = [], offering = null } = {}) {
  // Booking durations are resolved in SQL (COALESCE of the override and service_shop_effective),
  // which this fake can't run — mirror that resolution here as the `duration` column.
  const withDuration = (b) => ({
    ...b,
    duration: b.duration_override_minutes || serviceDurations.find((d) => d.id === b.service_id)?.duration_minutes || null,
  })
  one.mockImplementation(async (sql, params) => {
    if (sql.includes('service_shop_effective')) return offering
    if (sql.includes('FROM shops')) return shop ?? null
    if (sql.includes('FROM master_schedules') && sql.includes('date = $2')) {
      const [masterId, date] = params
      return scheduleRows.find((r) => r.master_id === masterId && r.date === date) ?? null
    }
    if (sql.includes('FROM master_schedules') && sql.includes('weekday = $2')) {
      const [masterId, weekday] = params
      return scheduleRows.find((r) => r.master_id === masterId && r.weekday === weekday && r.date == null) ?? null
    }
    return null
  })
  many.mockImplementation(async (sql, params) => {
    if (sql.includes("role = 'master'") && sql.includes('online_booking_enabled')) return masters.filter((m) => m.online_booking_enabled !== false)
    if (sql.includes("role = 'master'")) return masters
    // computeAvailability's busy query: every booking of these masters that day, in any branch.
    if (sql.includes('FROM bookings') && Array.isArray(params?.[1])) {
      return bookings.filter((b) => params[1].includes(b.master_id)).map(withDuration)
    }
    // No-masters fallback: plain per-shop booked times.
    if (sql.includes('FROM bookings') && sql.includes('WHERE shop_id')) return bookings
    if (sql.includes('FROM bookings')) {
      // isMasterFree's "others" query — already excludes the booking being moved via SQL, but our
      // fake DB has no WHERE engine, so honor excludeBookingId (params[2]) here explicitly.
      const [masterId, date, excludeId] = params
      return bookings.filter((b) => b.master_id === masterId && b.date === date && b.id !== excludeId).map(withDuration)
    }
    if (sql.includes('master_services')) {
      // Two different queries both touch this table: "capable of this specific service" vs.
      // "configured for any service at all" — distinguished by the DISTINCT keyword, since the
      // real business rule ("no rows at all = capable of everything") depends on telling them apart.
      return sql.includes('DISTINCT') ? masterServicesConfigured : masterServicesForService
    }
    return []
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

const SHOP = { id: 'sh1', open_time: '09:00', close_time: '21:00', slot_step_minutes: 30 }

describe('isMasterFree', () => {
  it('is false when the master has no schedule at all for that day', async () => {
    fakeDb({ scheduleRows: [] })
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '10:00', durationMinutes: 60 })).toBe(false)
  })

  it('is false when the master has that day off (date override)', async () => {
    fakeDb({ scheduleRows: [{ master_id: 'm1', date: '2026-08-25', is_day_off: true }] })
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '10:00', durationMinutes: 60 })).toBe(false)
  })

  it('date override beats the weekly template even when the template would allow it', async () => {
    // Tuesday 2026-08-25 -> weekday 2. Weekly template says working 09-21, but a specific-date
    // override for that exact date says day off — override must win.
    fakeDb({
      scheduleRows: [
        { master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' },
        { master_id: 'm1', date: '2026-08-25', is_day_off: true },
      ],
    })
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '10:00', durationMinutes: 60 })).toBe(false)
  })

  it('is false outside working hours', async () => {
    fakeDb({ scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }] })
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '08:00', durationMinutes: 60 })).toBe(false)
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '20:30', durationMinutes: 60 })).toBe(false)
  })

  it('is false when it overlaps an existing booking using the service default duration', async () => {
    fakeDb({
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }],
      bookings: [{ master_id: 'm1', date: '2026-08-25', time: '10:00', service_id: 's1', duration_override_minutes: null }],
      serviceDurations: [{ id: 's1', duration_minutes: 90 }],
    })
    // existing booking occupies 10:00-11:30 -> 11:00 start for 60min overlaps it
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '11:00', durationMinutes: 60 })).toBe(false)
    // 11:30 onward is clear
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '11:30', durationMinutes: 60 })).toBe(true)
  })

  it('respects a resized booking duration_override_minutes when checking conflicts against it', async () => {
    // Booking's real service is 30 min, but it was manually dragged/resized to 120 min — the
    // override, not the service default, must be what blocks overlapping slots.
    fakeDb({
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }],
      bookings: [{ master_id: 'm1', date: '2026-08-25', time: '10:00', service_id: 's1', duration_override_minutes: 120 }],
      serviceDurations: [{ id: 's1', duration_minutes: 30 }],
    })
    // 11:00 would be free if the (wrong) 30-min service default were used, but the real 120-min
    // override extends the booking to 12:00 — 11:00 must still be blocked.
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '11:00', durationMinutes: 30 })).toBe(false)
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '12:00', durationMinutes: 30 })).toBe(true)
  })

  it('excludes the booking being moved from its own conflict check', async () => {
    fakeDb({
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }],
      bookings: [{ id: 'b1', master_id: 'm1', date: '2026-08-25', time: '10:00', service_id: 's1', duration_override_minutes: null }],
      serviceDurations: [{ id: 's1', duration_minutes: 90 }],
    })
    // Rescheduling b1 to overlap its own current slot should not conflict with itself.
    expect(
      await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '10:00', durationMinutes: 90, excludeBookingId: 'b1' }),
    ).toBe(true)
  })

  it('is true for a genuinely free slot', async () => {
    fakeDb({
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }],
      bookings: [],
    })
    expect(await isMasterFree({ masterId: 'm1', date: '2026-08-25', time: '14:00', durationMinutes: 60 })).toBe(true)
  })
})

describe('computeAvailability', () => {
  it('returns no slots/masters when the shop does not exist', async () => {
    fakeDb({ shop: null })
    const result = await computeAvailability({ shopId: 'nope', date: '2026-08-25' })
    expect(result).toEqual({ slots: [], masters: [] })
  })

  it('falls back to shop-level capacity-1 slots when no masters are onboarded at all', async () => {
    fakeDb({ shop: SHOP, masters: [], bookings: [] })
    const result = await computeAvailability({ shopId: 'sh1', date: '2026-08-25', durationMinutes: 60 })
    expect(result.masters).toEqual([])
    expect(result.slots.length).toBeGreaterThan(0)
    expect(result.slots.every((s) => s.available)).toBe(true)
  })

  it('a slot is unavailable once every eligible master is booked, respecting duration overrides', async () => {
    fakeDb({
      shop: SHOP,
      masters: [{ id: 'm1', full_name: 'Master One', online_booking_enabled: true }],
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }],
      bookings: [{ master_id: 'm1', service_id: 's1', time: '10:00', duration_override_minutes: 120 }],
      serviceDurations: [{ id: 's1', duration_minutes: 30 }],
    })
    const result = await computeAvailability({ shopId: 'sh1', date: '2026-08-25', durationMinutes: 30 })
    const at1100 = result.slots.find((s) => s.time === '11:00')
    const at1200 = result.slots.find((s) => s.time === '12:00')
    // With the 30-min service default (wrong), 11:00 would look free; the 120-min override
    // correctly keeps the master busy until 12:00.
    expect(at1100.available).toBe(false)
    expect(at1200.available).toBe(true)
  })

  it("counts a multi-branch master's bookings in another branch as busy", async () => {
    fakeDb({
      shop: SHOP,
      masters: [{ id: 'm1', full_name: 'Works in sh1 and sh2', online_booking_enabled: true }],
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }],
      // Booked at the *other* branch — the busy query is per master, not per shop.
      bookings: [{ master_id: 'm1', shop_id: 'sh2', service_id: 's1', time: '10:00', duration_override_minutes: null }],
      serviceDurations: [{ id: 's1', duration_minutes: 60 }],
    })
    const result = await computeAvailability({ shopId: 'sh1', date: '2026-08-25', durationMinutes: 30 })
    expect(result.slots.find((s) => s.time === '10:30').available).toBe(false)
    expect(result.slots.find((s) => s.time === '11:00').available).toBe(true)
  })

  it('offers no slots at a branch when the master works at another branch that day', async () => {
    fakeDb({
      shop: SHOP,
      masters: [{ id: 'm1', full_name: 'Home sh1, today at sh2', online_booking_enabled: true, shop_id: 'sh1' }],
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00', shop_id: 'sh2' }],
    })
    const result = await computeAvailability({ shopId: 'sh1', date: '2026-08-25', durationMinutes: 30 })
    expect(result.slots.every((s) => !s.available)).toBe(true)
    const atSh2 = await computeAvailability({ shopId: 'sh2', date: '2026-08-25', durationMinutes: 30 })
    expect(atSh2.slots.some((s) => s.available)).toBe(true)
  })

  it('returns no slots for a service this branch does not offer', async () => {
    fakeDb({
      shop: SHOP,
      masters: [{ id: 'm1', full_name: 'Master One', online_booking_enabled: true }],
      scheduleRows: [{ master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' }],
      offering: { offered: false, duration_minutes: 30 },
    })
    const result = await computeAvailability({ shopId: 'sh1', date: '2026-08-25', durationMinutes: 30, serviceId: 's1' })
    expect(result).toEqual({ slots: [], masters: [] })
  })

  it('excludes a master configured for other services but not this one', async () => {
    // Per schema.sql's own rule: zero master_services rows at all = capable of everything
    // (m3 below). Having rows for *other* services but not this one is what should exclude a
    // master (m2) — that's the case this test guards, not "any row missing".
    fakeDb({
      shop: SHOP,
      masters: [
        { id: 'm1', full_name: 'Capable of s1', online_booking_enabled: true },
        { id: 'm2', full_name: 'Configured, but only for s2', online_booking_enabled: true },
        { id: 'm3', full_name: 'Never configured at all', online_booking_enabled: true },
      ],
      scheduleRows: [
        { master_id: 'm1', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' },
        { master_id: 'm2', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' },
        { master_id: 'm3', weekday: 2, is_day_off: false, start_time: '09:00', end_time: '21:00' },
      ],
      bookings: [],
      masterServicesForService: [{ master_id: 'm1' }],
      masterServicesConfigured: [{ master_id: 'm1' }, { master_id: 'm2' }],
    })
    const result = await computeAvailability({ shopId: 'sh1', date: '2026-08-25', durationMinutes: 30, serviceId: 's1' })
    expect(result.masters.map((m) => m.id).sort()).toEqual(['m1', 'm3'])
  })
})
