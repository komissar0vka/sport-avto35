import { describe, it, expect } from 'vitest'
import type { AdminBooking, Employee, ScheduleRule } from '../../api/admin'
import { affectedByShift, bookingConflict, cycleDates, longestStreak, normFor, resolveDay, restShortfall, shortTime } from './scheduleLogic'

const master = { id: 'm1', shopId: 'sh3', shopIds: ['sh3', 'sh1'], normHoursMonth: 40 } as Employee
const weekly = (weekday: number, start = '09:00', end = '18:00', extra: Partial<ScheduleRule> = {}): ScheduleRule =>
  ({ id: `w${weekday}`, masterId: 'm1', weekday, startTime: start, endTime: end, isDayOff: false, shiftType: 'work', breakMinutes: 60, status: 'published', ...extra }) as ScheduleRule
const dated = (date: string, extra: Partial<ScheduleRule>): ScheduleRule =>
  ({ id: `d${date}`, masterId: 'm1', date, isDayOff: false, shiftType: 'work', breakMinutes: 0, status: 'published', ...extra }) as ScheduleRule
const booking = (date: string, time: string, extra: Partial<AdminBooking> = {}) =>
  ({ id: `b${date}${time}`, date, time, status: 'confirmed', masterId: 'm1', shopId: 'sh3', serviceDurationMinutes: 60, userEmail: 'x@y', contactName: 'X', ...extra }) as AdminBooking

// 2026-09-21 is a Monday (weekday 1).
describe('resolveDay', () => {
  it('uses the weekly template when there is no dated row', () => {
    const s = resolveDay([weekly(1)], master, '2026-09-21')
    expect(s).toMatchObject({ type: 'work', start: '09:00', end: '18:00', shopId: 'sh3', fromTemplate: true })
  })
  it('a dated row beats the template, and drafts can be excluded', () => {
    const rules = [weekly(1), dated('2026-09-21', { isDayOff: true, shiftType: 'vacation', status: 'draft' })]
    expect(resolveDay(rules, master, '2026-09-21').type).toBe('vacation')
    expect(resolveDay(rules, master, '2026-09-21', false).type).toBe('work')
  })
  it('keeps the branch of a shift worked elsewhere', () => {
    const s = resolveDay([dated('2026-09-21', { startTime: '10:00', endTime: '19:00', shopId: 'sh1' })], master, '2026-09-21')
    expect(s.shopId).toBe('sh1')
  })
})

describe('conflicts with client bookings', () => {
  const rules = [weekly(1)]
  const name = () => 'Ильюшина'
  it('flags a booking past the end of the shift', () => {
    expect(bookingConflict(booking('2026-09-21', '17:30'), rules, master, false, name)).toContain('вне смены')
    expect(bookingConflict(booking('2026-09-21', '10:00'), rules, master, false, name)).toBeNull()
  })
  it('flags a booking when the master works at another branch that day', () => {
    const r = [dated('2026-09-21', { startTime: '09:00', endTime: '21:00', shopId: 'sh1' })]
    expect(bookingConflict(booking('2026-09-21', '10:00'), r, master, false, name)).toContain('Ильюшина')
  })
  it('previews which bookings a shortened shift strands', () => {
    const list = [booking('2026-09-21', '10:00'), booking('2026-09-21', '17:00'), booking('2026-09-21', '12:00', { status: 'cancelled' })]
    const hit = affectedByShift(list, 'm1', '2026-09-21', { working: true, start: '09:00', end: '16:00', shopId: 'sh3' })
    expect(hit.map((b) => b.time)).toEqual(['17:00'])
    expect(affectedByShift(list, 'm1', '2026-09-21', { working: false })).toHaveLength(2)
  })
})

describe('norm, rest, streaks, templates', () => {
  it('sums hours minus breaks against the norm', () => {
    const days = ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27']
    const n = normFor([1, 2, 3, 4, 5].map((d) => weekly(d)), master, days)
    expect(n).toMatchObject({ planned: 40, diff: 0, shifts: 5 })
    expect(n.byType.none).toBe(2)
  })
  it('detects short rest between shifts', () => {
    const rules = [weekly(1, '10:00', '23:00'), weekly(2, '07:00', '18:00')]
    expect(restShortfall(rules, master, '2026-09-22', 11)).toBe(8)
  })
  it('counts the longest run of working days', () => {
    const all = [0, 1, 2, 3, 4, 5, 6].map((d) => weekly(d))
    const days = Array.from({ length: 7 }, (_, i) => `2026-09-2${i + 1}`)
    expect(longestStreak(all, master, days)).toBe(7)
  })
  it('builds 2/2 cycles', () => {
    const { work, off } = cycleDates('2026-09-21', 8, 2, 2)
    expect(work).toEqual(['2026-09-21', '2026-09-22', '2026-09-25', '2026-09-26'])
    expect(off).toHaveLength(4)
  })
  it('shortens times for compact cells', () => {
    expect(shortTime('09:00')).toBe('9')
    expect(shortTime('10:30')).toBe('10:30')
  })
})
