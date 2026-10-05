import { useMemo } from 'react'
import * as adminApi from '../../api/admin'
import type { AdminBooking, Employee, ScheduleRule } from '../../api/admin'
import { useAsync } from '../../hooks/useAsync'
import { worksInShop } from '../admin/AdminBookingsPage'
import { findConflicts, resolveDay } from './scheduleLogic'
import { useDesk } from './shared'

// The branch's masters with their shifts over [from, to] — what the desk, the booking calendar and
// the master card need to answer "who works when" and "which bookings are outside a shift".
export function useShopSchedule(shopId: string | null, from: string, to: string, bookings?: AdminBooking[] | null, opts: { includeInactive?: boolean } = {}) {
  const { version } = useDesk()
  const { data: employees } = useAsync(() => adminApi.getEmployees(), [version])
  const masters = useMemo(
    () => (employees ?? []).filter((e) => e.role === 'master' && worksInShop(e, shopId, opts.includeInactive)),
    [employees, shopId, opts.includeInactive],
  )
  const key = masters.map((m) => m.id).join(',')
  const { data: rulesByMaster } = useAsync(
    () => (masters.length ? adminApi.getScheduleRange(masters.map((m) => m.id), from, to) : Promise.resolve({} as Record<string, ScheduleRule[]>)),
    [key, from, to, version],
  )
  const conflictIds = useMemo(() => {
    if (!rulesByMaster || !bookings) return new Set<string>()
    return new Set(findConflicts(bookings, rulesByMaster, masters, false, () => '').map((c) => c.booking.id))
  }, [rulesByMaster, bookings, masters])

  function day(master: Employee, date: string) {
    return resolveDay(rulesByMaster?.[master.id] ?? [], master, date, false)
  }
  // Masters whose published shift that day is in this branch.
  function workingOn(date: string) {
    return masters.filter((m) => {
      const s = day(m, date)
      return !!s.start && (s.shopId ?? m.shopId) === shopId
    })
  }
  return { employees: employees ?? [], masters, rulesByMaster, conflictIds, day, workingOn, loaded: !!rulesByMaster }
}
