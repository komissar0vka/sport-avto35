import type { AdminBooking, Employee, ScheduleRule, ShiftType } from '../../api/admin'

// Pure schedule math for the sto. /testnewdesign "График" page — resolving a master's day,
// hours/norm, and every "требует внимания" check. Kept free of React so it can be unit-tested.

export const WORKING: ReadonlySet<ShiftType> = new Set<ShiftType>(['work', 'remote'])
const ACTIVE_BOOKING = new Set(['pending', 'confirmed', 'arrived', 'in_progress'])

export function pad(n: number) {
  return String(n).padStart(2, '0')
}
export function toIso(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export function fromIso(iso: string) {
  return new Date(`${iso}T00:00:00`)
}
export function addDays(iso: string, delta: number) {
  const d = fromIso(iso)
  d.setDate(d.getDate() + delta)
  return toIso(d)
}
export function startOfWeek(iso: string) {
  const d = fromIso(iso)
  const dow = d.getDay()
  d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow))
  return toIso(d)
}
export function monthDays(iso: string) {
  const d = fromIso(iso)
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  return Array.from({ length: n }, (_, i) => toIso(new Date(d.getFullYear(), d.getMonth(), i + 1)))
}
export function toMin(hhmm: string) {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number)
  return h * 60 + m
}
// "09:00" → "9", "10:30" → "10:30" — the compact form for 2-week/month cells.
export function shortTime(hhmm: string) {
  const [h, m] = hhmm.slice(0, 5).split(':')
  return m === '00' ? String(Number(h)) : `${Number(h)}:${m}`
}

export type ViewMode = 'week' | '2weeks' | 'month'

export function buildDays(mode: ViewMode, anchor: string) {
  if (mode === 'week') return Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i))
  if (mode === '2weeks') return Array.from({ length: 14 }, (_, i) => addDays(startOfWeek(anchor), i))
  return monthDays(anchor)
}

export interface DayState {
  // The explicit per-date row, if any (else the weekly template decides).
  rule?: ScheduleRule
  type?: ShiftType
  start?: string
  end?: string
  breakMinutes: number
  // Branch this day is worked in (explicit on the shift, else the master's home branch).
  shopId?: string
  draft: boolean
  fromTemplate: boolean
}

// Same resolution as the server's masterHoursForDate: a date row beats the weekly template.
// includeDrafts=false gives what's live for customers right now; true gives the planned view.
export function resolveDay(rules: ScheduleRule[], master: Employee, dateIso: string, includeDrafts = true): DayState {
  const usable = includeDrafts ? rules : rules.filter((r) => r.status !== 'draft')
  const weekday = fromIso(dateIso).getDay()
  const dated = usable.find((r) => r.date === dateIso)
  const weekly = usable.find((r) => r.weekday === weekday && !r.date)
  const src = dated ?? weekly
  if (!src) return { breakMinutes: 0, draft: false, fromTemplate: false }
  const type: ShiftType = dated ? dated.shiftType : weekly!.isDayOff ? 'day_off' : 'work'
  const working = WORKING.has(type) && !src.isDayOff
  return {
    rule: dated,
    type,
    start: working ? src.startTime?.slice(0, 5) : undefined,
    end: working ? src.endTime?.slice(0, 5) : undefined,
    breakMinutes: src.breakMinutes ?? 0,
    shopId: src.shopId ?? master.shopId,
    draft: dated?.status === 'draft',
    fromTemplate: !dated,
  }
}

export function dayHours(s: DayState) {
  if (!s.start || !s.end) return 0
  return Math.max(0, (toMin(s.end) - toMin(s.start) - s.breakMinutes) / 60)
}

// Hours of rest between the previous day's end and this day's start, if under the minimum.
export function restShortfall(rules: ScheduleRule[], master: Employee, dateIso: string, minRest: number): number | null {
  const today = resolveDay(rules, master, dateIso)
  const prev = resolveDay(rules, master, addDays(dateIso, -1))
  if (!today.start || !prev.end) return null
  const rest = (24 * 60 - toMin(prev.end) + toMin(today.start)) / 60
  return rest < minRest ? rest : null
}

export interface NormSummary {
  norm: number
  planned: number
  diff: number
  shifts: number
  byType: Partial<Record<ShiftType | 'none', number>>
}

export function normFor(rules: ScheduleRule[], master: Employee, days: string[]): NormSummary {
  let planned = 0
  let shifts = 0
  const byType: NormSummary['byType'] = {}
  for (const d of days) {
    const s = resolveDay(rules, master, d)
    const key = s.type ?? 'none'
    byType[key] = (byType[key] ?? 0) + 1
    const h = dayHours(s)
    if (h > 0) {
      planned += h
      shifts++
    }
  }
  planned = Math.round(planned * 10) / 10
  return { norm: master.normHoursMonth, planned, diff: Math.round((planned - master.normHoursMonth) * 10) / 10, shifts, byType }
}

// Longest run of consecutive working days inside `days`.
export function longestStreak(rules: ScheduleRule[], master: Employee, days: string[]) {
  let best = 0
  let cur = 0
  for (const d of days) {
    if (resolveDay(rules, master, d).start) {
      cur++
      best = Math.max(best, cur)
    } else cur = 0
  }
  return best
}

export interface BookingConflict {
  booking: AdminBooking
  reason: string
}

// Why a live booking can't be served by its master's (published, or planned if includeDrafts)
// shift that day — or null if it's covered.
export function bookingConflict(b: AdminBooking, rules: ScheduleRule[], master: Employee, includeDrafts: boolean, shopName: (id?: string) => string): string | null {
  const s = resolveDay(rules, master, b.date, includeDrafts)
  if (!s.type) return 'у мастера нет смены'
  if (!s.start || !s.end) return `у мастера ${TYPE_SHORT[s.type].toLowerCase()}`
  if (b.shopId && s.shopId && b.shopId !== s.shopId) return `мастер работает в филиале «${shopName(s.shopId)}»`
  const start = toMin(b.time)
  const end = start + (b.serviceDurationMinutes && b.serviceDurationMinutes > 0 ? b.serviceDurationMinutes : 60)
  if (start < toMin(s.start) || end > toMin(s.end)) return `вне смены ${s.start}–${s.end}`
  return null
}

export function findConflicts(
  bookings: AdminBooking[],
  rulesByMaster: Record<string, ScheduleRule[]>,
  masters: Employee[],
  includeDrafts: boolean,
  shopName: (id?: string) => string,
): BookingConflict[] {
  const byId = new Map(masters.map((m) => [m.id, m]))
  const out: BookingConflict[] = []
  for (const b of bookings) {
    if (!b.masterId || !ACTIVE_BOOKING.has(b.status)) continue
    const m = byId.get(b.masterId)
    if (!m) continue
    const reason = bookingConflict(b, rulesByMaster[m.id] ?? [], m, includeDrafts, shopName)
    if (reason) out.push({ booking: b, reason })
  }
  return out.sort((a, b) => a.booking.date.localeCompare(b.booking.date) || a.booking.time.localeCompare(b.booking.time))
}

// Bookings a single-day shift change would strand (live preview inside the shift dialog).
export function affectedByShift(
  bookings: AdminBooking[],
  masterId: string,
  dateIso: string,
  next: { working: boolean; start?: string; end?: string; shopId?: string },
): AdminBooking[] {
  return bookings.filter((b) => {
    if (b.masterId !== masterId || b.date !== dateIso || !ACTIVE_BOOKING.has(b.status)) return false
    if (!next.working || !next.start || !next.end) return true
    if (next.shopId && b.shopId && b.shopId !== next.shopId) return true
    const start = toMin(b.time)
    const end = start + (b.serviceDurationMinutes && b.serviceDurationMinutes > 0 ? b.serviceDurationMinutes : 60)
    return start < toMin(next.start) || end > toMin(next.end)
  })
}

export const TYPE_SHORT: Record<ShiftType, string> = {
  work: 'Работа',
  remote: 'Удалённо',
  day_off: 'Выходной',
  vacation: 'Отпуск',
  sick: 'Больничный',
  business_trip: 'Командировка',
  training: 'Обучение',
  absence: 'Отсутствие',
}
export const TYPE_TINY: Record<ShiftType, string> = {
  work: 'Раб',
  remote: 'Удал',
  day_off: 'Вых',
  vacation: 'Отп',
  sick: 'Бол',
  business_trip: 'Ком',
  training: 'Обуч',
  absence: 'Отс',
}

// Cycle templates ("5/2", "2/2") → which dates are work vs rest, starting at `from`.
export function cycleDates(from: string, count: number, workDays: number, offDays: number) {
  const work: string[] = []
  const off: string[] = []
  for (let i = 0; i < count; i++) {
    const d = addDays(from, i)
    if (i % (workDays + offDays) < workDays) work.push(d)
    else off.push(d)
  }
  return { work, off }
}
