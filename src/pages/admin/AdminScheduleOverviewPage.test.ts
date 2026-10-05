import { describe, it, expect } from 'vitest'
import { hoursForDate } from './AdminScheduleOverviewPage'
import type { ScheduleRule } from '../../api/admin'

// This is the third independent copy of the same "date override beats weekly template" rule in
// the codebase (server/src/scheduling.js's masterHoursForDate is the canonical one; see its own
// test file for the deeper conflict-detection coverage) - this one only needs to prove it resolves
// hours the same way, since it drives what staff actually see/click in the grid.
function rule(partial: Partial<ScheduleRule>): ScheduleRule {
  return { id: 'r1', masterId: 'm1', isDayOff: false, shiftType: 'work', breakMinutes: 0, status: 'published', ...partial }
}

describe('hoursForDate (schedule overview grid)', () => {
  it('returns null with no rules at all', () => {
    expect(hoursForDate([], '2026-08-25', 2)).toBeNull()
  })

  it('uses the weekly template when there is no date override', () => {
    const rules = [rule({ weekday: 2, startTime: '09:00:00', endTime: '21:00:00' })]
    expect(hoursForDate(rules, '2026-08-25', 2)).toEqual({ start: '09:00', end: '21:00' })
  })

  it('returns null (day off) when the weekly template marks that weekday off', () => {
    const rules = [rule({ weekday: 2, isDayOff: true })]
    expect(hoursForDate(rules, '2026-08-25', 2)).toBeNull()
  })

  it('a date override overrides the weekly template, in both directions', () => {
    const workingTemplateButDayOff = [
      rule({ weekday: 2, startTime: '09:00:00', endTime: '21:00:00' }),
      rule({ date: '2026-08-25', isDayOff: true }),
    ]
    expect(hoursForDate(workingTemplateButDayOff, '2026-08-25', 2)).toBeNull()

    const dayOffTemplateButWorkingOverride = [
      rule({ weekday: 2, isDayOff: true }),
      rule({ date: '2026-08-25', isDayOff: false, startTime: '10:00:00', endTime: '14:00:00' }),
    ]
    expect(hoursForDate(dayOffTemplateButWorkingOverride, '2026-08-25', 2)).toEqual({ start: '10:00', end: '14:00' })
  })

  it('an override for a different date does not leak into this one', () => {
    const rules = [rule({ weekday: 2, startTime: '09:00:00', endTime: '21:00:00' }), rule({ date: '2026-08-26', isDayOff: true })]
    expect(hoursForDate(rules, '2026-08-25', 2)).toEqual({ start: '09:00', end: '21:00' })
  })
})
