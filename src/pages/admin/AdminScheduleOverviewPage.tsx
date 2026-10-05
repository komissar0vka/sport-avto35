import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { AAvatar, AButton, AInput, ASelect } from '../../components/admin-ui'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import { ScheduleConflictError, SHIFT_TYPE_LABELS, SHIFT_TYPE_COLORS, type ShiftType, type ScheduleRule } from '../../api/admin'
import { getSettings } from '../../api/settings'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'
// This page shows staffing only — never client bookings (name/phone/service/status). It reuses
// just the booking calendar's pixel-grid *geometry* primitives (sizing/sticky-header mechanics),
// not anything booking-specific — see AdminBookingsPage.tsx. Nothing there changes behavior;
// these were simply exported for this page to import.
import { useFitHeight, MiniCalendar, HEADER_HEIGHT, toMinutes } from './AdminBookingsPage'

const IS_STO_HOST = typeof window !== 'undefined' && window.location.hostname.startsWith('sto.')
const WEEKDAY_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const WEEKDAY_FULL = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота']
const WORKING_TYPES = new Set<ShiftType>(['work', 'remote'])
type ViewMode = 'day' | 'week' | '2weeks' | 'month'

// Measures how much viewport height is left below the grid's own top offset (so the table fills
// it with only its own internal scroll, never a page-level one) AND the grid's actual rendered
// width — the latter drives the column-width math below (perDayWidth/employeeColWidth) so the
// table can distribute real leftover space across its own columns instead of relying on the
// browser's table auto-layout algorithm, which is what quietly left the table narrower than its
// wrapper and produced the "graph in a sea of empty space" bug. Same idea as useFitHeight
// (AdminBookingsPage.tsx), just against a plain table instead of a pixel-timeline.
function useAvailableSize(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 900, height: 420 })

  useEffect(() => {
    function measure() {
      if (!ref.current) return
      const rect = ref.current.getBoundingClientRect()
      setSize({
        width: Math.max(320, Math.floor(rect.width)),
        height: Math.max(320, Math.floor(window.innerHeight - rect.top - 16)),
      })
    }
    measure()
    const settle = setTimeout(measure, 300)
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('resize', measure)
      clearTimeout(settle)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return { ref, ...size }
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}
function toIso(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function fromIso(iso: string) {
  return new Date(`${iso}T00:00:00`)
}
function addDays(iso: string, delta: number) {
  const d = fromIso(iso)
  d.setDate(d.getDate() + delta)
  return toIso(d)
}
function startOfWeek(iso: string) {
  const d = fromIso(iso)
  const dow = d.getDay() // 0=Sun
  const diff = dow === 0 ? -6 : 1 - dow
  d.setDate(d.getDate() + diff)
  return toIso(d)
}
function startOfMonth(iso: string) {
  const d = fromIso(iso)
  return toIso(new Date(d.getFullYear(), d.getMonth(), 1))
}

// Same "override wins, else weekly template, else no schedule set" resolution as the server's
// masterHoursForDate (scheduling.js) — reimplemented here purely for display since we already have
// every master's full rule set loaded and don't want a day-by-day round trip per cell.
export function hoursForDate(rules: ScheduleRule[], dateIso: string, weekday: number): { start: string; end: string } | null {
  const override = rules.find((r) => r.date === dateIso)
  if (override) return override.isDayOff ? null : { start: override.startTime!.slice(0, 5), end: override.endTime!.slice(0, 5) }
  const weekly = rules.find((r) => r.weekday === weekday && !r.date)
  if (weekly) return weekly.isDayOff ? null : { start: weekly.startTime!.slice(0, 5), end: weekly.endTime!.slice(0, 5) }
  return null
}

function ruleForDate(rules: ScheduleRule[], dateIso: string): ScheduleRule | undefined {
  return rules.find((r) => r.date === dateIso)
}

function hoursBetween(start: string, end: string) {
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  return (eh * 60 + em - (sh * 60 + sm)) / 60
}

// Client-side mirror of the server's restWarning() (schedules.js) — that check only ever runs on
// single-cell save, never on the bulk /range load the grid uses, so it can't reach the grid as
// data. Recomputing it here from rules we already have avoids new backend work for a purely
// visual indicator; the authoritative block/warning-on-save behavior server-side is unchanged.
const DEFAULT_MIN_REST_HOURS = 11
function restWarningHours(rules: ScheduleRule[], dateIso: string, minRestHours = DEFAULT_MIN_REST_HOURS): number | null {
  const prevDay = addDays(dateIso, -1)
  const prevHours = hoursForDate(rules, prevDay, fromIso(prevDay).getDay())
  const hours = hoursForDate(rules, dateIso, fromIso(dateIso).getDay())
  if (!prevHours || !hours) return null
  const restMin = 24 * 60 - toMinutes(prevHours.end) + toMinutes(hours.start)
  const restHours = restMin / 60
  return restHours < minRestHours ? restHours : null
}

function buildDays(viewMode: ViewMode, anchor: string): string[] {
  if (viewMode === 'day') return [anchor]
  if (viewMode === 'week') {
    const start = startOfWeek(anchor)
    return Array.from({ length: 7 }, (_, i) => addDays(start, i))
  }
  if (viewMode === '2weeks') {
    const start = startOfWeek(anchor)
    return Array.from({ length: 14 }, (_, i) => addDays(start, i))
  }
  const start = startOfMonth(anchor)
  const d = fromIso(start)
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  return Array.from({ length: daysInMonth }, (_, i) => addDays(start, i))
}

function periodLabel(viewMode: ViewMode, days: string[]) {
  if (viewMode === 'day') {
    return fromIso(days[0]).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' })
  }
  if (viewMode === 'month') {
    return fromIso(days[0]).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
  }
  const first = fromIso(days[0])
  const last = fromIso(days[days.length - 1])
  const sameMonth = first.getMonth() === last.getMonth()
  const fromLabel = first.toLocaleDateString('ru-RU', { day: 'numeric', month: sameMonth ? undefined : 'long' })
  const toLabel = last.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  return `${fromLabel} – ${toLabel}`
}

function changeAnchor(viewMode: ViewMode, anchor: string, delta: number): string {
  if (viewMode === 'day') return addDays(anchor, delta)
  if (viewMode === 'week') return addDays(anchor, 7 * delta)
  if (viewMode === '2weeks') return addDays(anchor, 14 * delta)
  const d = fromIso(anchor)
  return toIso(new Date(d.getFullYear(), d.getMonth() + delta, 1))
}

interface MasterStats {
  shiftCount: number
  totalHours: number
  draftCount: number
  filledDays: number
  typesPresent: Set<ShiftType>
}

function computeStats(rules: ScheduleRule[], days: string[]): MasterStats {
  let shiftCount = 0
  let totalHours = 0
  let draftCount = 0
  let filledDays = 0
  const typesPresent = new Set<ShiftType>()
  for (const day of days) {
    const weekday = fromIso(day).getDay()
    const rule = ruleForDate(rules, day)
    const hours = hoursForDate(rules, day, weekday)
    // "Filled" means *some* schedule decision exists for this exact day — an override, or the
    // recurring weekly template covering that weekday — not just an explicit per-date override.
    // Otherwise almost every day looked "empty" whenever a master just relies on their weekly
    // template (the common case), which is wrong: an empty cell should mean "not decided yet".
    if (rule || rules.some((r) => r.weekday === weekday && !r.date)) filledDays++
    if (rule?.status === 'draft') draftCount++
    if (rule) typesPresent.add(rule.shiftType)
    else if (hours) typesPresent.add('work')
    if (hours) {
      shiftCount++
      totalHours += hoursBetween(hours.start, hours.end) - (rule?.breakMinutes ?? 0) / 60
    }
  }
  return { shiftCount, totalHours: Math.round(totalHours * 10) / 10, draftCount, filledDays, typesPresent }
}

// ---- Shift modal: create/edit one day, plus copy/move/delete/notify ----

function ShiftEditModal({
  masterId: initialMasterId,
  masterName: initialMasterName,
  dateIso: initialDateIso,
  masters,
  existing,
  otherDaysInView,
  defaults,
  onClose,
  onSaved,
}: {
  // Both left undefined when opened from the top-level "+ Добавить смену" button — in that
  // case `masters` must be supplied so the form can offer an employee picker; when opened from
  // a specific grid cell, masterId/dateIso/masterName come pre-filled and read-only instead.
  masterId?: string
  masterName?: string
  dateIso?: string
  masters?: adminApi.Employee[]
  existing: ScheduleRule | undefined
  otherDaysInView: string[]
  defaults: { start: string; end: string }
  onClose: () => void
  onSaved: (opts?: { undo?: () => void }) => void
}) {
  const pushToast = useToastStore((s) => s.push)
  const [masterId, setMasterId] = useState(initialMasterId ?? '')
  const [dateIso, setDateIso] = useState(initialDateIso ?? toIso(new Date()))
  const isPicking = !initialMasterId
  const masterName = initialMasterId ? initialMasterName! : (masters?.find((m) => m.id === masterId)?.fullName ?? masters?.find((m) => m.id === masterId)?.username ?? 'Новая смена')
  const [shiftType, setShiftType] = useState<ShiftType>(existing?.shiftType ?? 'work')
  const [start, setStart] = useState(existing?.startTime ?? defaults.start)
  const [end, setEnd] = useState(existing?.endTime ?? defaults.end)
  const [breakMinutes, setBreakMinutes] = useState(existing?.breakMinutes ?? 60)
  const [comment, setComment] = useState(existing?.comment ?? '')
  const [asDraft, setAsDraft] = useState(existing?.status === 'draft')
  const [saving, setSaving] = useState(false)
  const [conflicts, setConflicts] = useState<adminApi.ScheduleConflict[] | null>(null)
  const [subPanel, setSubPanel] = useState<'copy' | 'move' | null>(null)
  const [copyDates, setCopyDates] = useState<Set<string>>(new Set())
  const [moveDate, setMoveDate] = useState('')
  const dateLabel = fromIso(dateIso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' })
  const isWorking = WORKING_TYPES.has(shiftType)

  async function doSave(force = false) {
    setSaving(true)
    try {
      await adminApi.setScheduleOverride(masterId, {
        date: dateIso,
        isDayOff: !isWorking,
        shiftType,
        startTime: isWorking ? start : undefined,
        endTime: isWorking ? end : undefined,
        breakMinutes: isWorking ? breakMinutes : 0,
        comment: comment || undefined,
        status: asDraft ? 'draft' : 'published',
        force,
      })
      pushToast('Смена сохранена')
      onSaved()
      onClose()
    } catch (err) {
      if (err instanceof ScheduleConflictError) {
        setConflicts(err.conflicts)
      } else {
        pushToast('Не удалось сохранить — попробуйте ещё раз', 'error')
      }
    } finally {
      setSaving(false)
    }
  }

  async function doDelete() {
    if (!confirm(`Удалить смену ${dateLabel}?`)) return
    const snapshot = existing
    await adminApi.deleteScheduleOverride(masterId, dateIso)
    pushToast('Смена удалена', 'success', {
      label: 'Отменить',
      onClick: async () => {
        if (!snapshot) return
        await adminApi.setScheduleOverride(masterId, {
          date: dateIso,
          isDayOff: snapshot.isDayOff,
          shiftType: snapshot.shiftType,
          startTime: snapshot.startTime,
          endTime: snapshot.endTime,
          breakMinutes: snapshot.breakMinutes,
          comment: snapshot.comment,
          status: snapshot.status,
          force: true,
        })
        onSaved()
      },
    })
    onSaved()
    onClose()
  }

  async function doMove() {
    if (!moveDate) return
    if (!confirm(`Перенести смену ${dateLabel} → ${fromIso(moveDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}?`)) return
    try {
      await adminApi.moveShift(masterId, dateIso, moveDate)
      pushToast('Смена перенесена')
      onSaved()
      onClose()
    } catch (err) {
      if (err instanceof ScheduleConflictError && err.conflicts.length > 0) {
        if (confirm(`У сотрудника ${err.conflicts.length} запись(ей) клиентов в это время на новую дату. Всё равно перенести?`)) {
          await adminApi.moveShift(masterId, dateIso, moveDate, true)
          pushToast('Смена перенесена')
          onSaved()
          onClose()
        }
      } else {
        pushToast('Не удалось перенести', 'error')
      }
    }
  }

  async function doCopy() {
    if (copyDates.size === 0) return
    await adminApi.copyShift(masterId, dateIso, Array.from(copyDates))
    pushToast(`Смена скопирована на ${copyDates.size} дат`)
    onSaved()
    onClose()
  }

  async function doNotify() {
    await adminApi.notifyShift(masterId, dateIso)
    pushToast('Уведомление отправлено')
  }

  return (
    <Modal open onClose={onClose} title={masterName} size="sm">
      <p className="-mt-2 mb-4 text-sm capitalize text-graphite-500">{dateLabel}</p>

      {conflicts && (
        <div className="mb-4 rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium text-danger">
            <Icon name="warning" size={16} /> Обнаружено пересечение с записями клиентов
          </p>
          <ul className="mt-1.5 space-y-0.5 text-graphite-600">
            {conflicts.map((c) => (
              <li key={c.id}>
                {c.time} — {c.contactName ?? 'клиент'}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setConflicts(null)}>
              Отмена
            </Button>
            <Button size="sm" variant="danger" onClick={() => doSave(true)}>
              Всё равно сохранить
            </Button>
          </div>
        </div>
      )}

      {!conflicts && subPanel === null && (
        <>
          {isPicking && (
            <div className="mb-3 flex gap-2">
              <div className="flex-1">
                <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Сотрудник</label>
                <select
                  value={masterId}
                  onChange={(e) => setMasterId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
                >
                  <option value="">Выберите…</option>
                  {(masters ?? []).map((m) => (
                    <option key={m.id} value={m.id}>{m.fullName ?? m.username}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Дата</label>
                <input
                  type="date"
                  value={dateIso}
                  onChange={(e) => setDateIso(e.target.value)}
                  className="mt-1 h-10 rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
                />
              </div>
            </div>
          )}

          <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Тип</label>
          <select
            value={shiftType}
            onChange={(e) => setShiftType(e.target.value as ShiftType)}
            className="mt-1 h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
          >
            {(Object.keys(SHIFT_TYPE_LABELS) as ShiftType[]).map((t) => (
              <option key={t} value={t}>
                {SHIFT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          {isWorking && (
            <div className="mt-3 flex items-end gap-2">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">С</label>
                <input
                  type="time"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  className="mt-1 h-10 rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">До</label>
                <input
                  type="time"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  className="mt-1 h-10 rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Перерыв, мин</label>
                <input
                  type="number"
                  min={0}
                  step={5}
                  value={breakMinutes}
                  onChange={(e) => setBreakMinutes(Number(e.target.value) || 0)}
                  className="mt-1 h-10 w-20 rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
                />
              </div>
            </div>
          )}

          <label className="mt-3 block text-xs font-medium uppercase tracking-wide text-graphite-400">Комментарий</label>
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Необязательно"
            className="mt-1 h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
          />

          <label className="mt-3 flex items-center gap-2 text-sm text-graphite-700">
            <input type="checkbox" checked={asDraft} onChange={(e) => setAsDraft(e.target.checked)} />
            Черновик (не публиковать сразу)
          </label>

          <div className="mt-5 flex items-center justify-between gap-2">
            {existing ? (
              <div className="flex gap-1">
                <button title="Копировать" onClick={() => setSubPanel('copy')} className="rounded-lg p-2 text-graphite-400 hover:bg-graphite-100 hover:text-graphite-950">
                  <Icon name="copy" size={16} />
                </button>
                <button title="Перенести" onClick={() => setSubPanel('move')} className="rounded-lg p-2 text-graphite-400 hover:bg-graphite-100 hover:text-graphite-950">
                  <Icon name="arrowRight" size={16} />
                </button>
                <button title="Отправить уведомление" onClick={doNotify} className="rounded-lg p-2 text-graphite-400 hover:bg-graphite-100 hover:text-graphite-950">
                  <Icon name="send" size={16} />
                </button>
                <button title="Удалить" onClick={doDelete} className="rounded-lg p-2 text-graphite-400 hover:bg-danger/10 hover:text-danger">
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose}>
                Отмена
              </Button>
              <Button loading={saving} disabled={isPicking && !masterId} onClick={() => doSave(false)}>
                Сохранить
              </Button>
            </div>
          </div>
        </>
      )}

      {subPanel === 'copy' && (
        <>
          <p className="mb-2 text-sm text-graphite-600">Скопировать эту смену на:</p>
          <div className="grid max-h-64 grid-cols-3 gap-1.5 overflow-y-auto">
            {otherDaysInView.map((d) => (
              <label key={d} className="flex items-center gap-1.5 rounded-lg border border-graphite-100 px-2 py-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={copyDates.has(d)}
                  onChange={(e) =>
                    setCopyDates((prev) => {
                      const next = new Set(prev)
                      if (e.target.checked) next.add(d)
                      else next.delete(d)
                      return next
                    })
                  }
                />
                {fromIso(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
              </label>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSubPanel(null)}>
              Назад
            </Button>
            <Button disabled={copyDates.size === 0} onClick={doCopy}>
              Скопировать ({copyDates.size})
            </Button>
          </div>
        </>
      )}

      {subPanel === 'move' && (
        <>
          <p className="mb-2 text-sm text-graphite-600">Перенести смену на дату:</p>
          <input
            type="date"
            value={moveDate}
            onChange={(e) => setMoveDate(e.target.value)}
            className="h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSubPanel(null)}>
              Назад
            </Button>
            <Button disabled={!moveDate} onClick={doMove}>
              Перенести
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}

// ---- Bulk assign modal (multi-employee create / apply template / cycle pattern) ----

function BulkAssignModal({
  masters,
  initialMasterIds,
  viewFrom,
  viewTo,
  templates,
  defaults,
  onClose,
  onDone,
}: {
  masters: adminApi.Employee[]
  initialMasterIds: string[]
  viewFrom: string
  viewTo: string
  templates: adminApi.ScheduleTemplate[]
  defaults: { start: string; end: string }
  onClose: () => void
  onDone: () => void
}) {
  const pushToast = useToastStore((s) => s.push)
  const [masterIds, setMasterIds] = useState<Set<string>>(new Set(initialMasterIds))
  const [from, setFrom] = useState(viewFrom)
  const [to, setTo] = useState(viewTo)
  const [mode, setMode] = useState<'weekdays' | 'cycle'>('weekdays')
  const [weekdays, setWeekdays] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]))
  const [workDays, setWorkDays] = useState(2)
  const [offDays, setOffDays] = useState(2)
  const [markOffAsDayOff, setMarkOffAsDayOff] = useState(true)
  const [shiftType, setShiftType] = useState<ShiftType>('work')
  const [start, setStart] = useState(defaults.start)
  const [end, setEnd] = useState(defaults.end)
  const [breakMinutes, setBreakMinutes] = useState(60)
  const [status, setStatus] = useState<'draft' | 'published'>('draft')
  const [saving, setSaving] = useState(false)
  const isWorking = WORKING_TYPES.has(shiftType)

  function applyTemplate(id: string) {
    const t = templates.find((x) => x.id === id)
    if (!t) return
    setMode(t.workDays > 1 || t.offDays > 0 ? 'cycle' : 'weekdays')
    setWorkDays(t.workDays)
    setOffDays(t.offDays)
    setStart(t.startTime)
    setEnd(t.endTime)
    setBreakMinutes(t.breakMinutes)
  }

  function computeDates(): { work: string[]; off: string[] } {
    const work: string[] = []
    const off: string[] = []
    let cursor = from
    let i = 0
    while (cursor <= to) {
      if (mode === 'weekdays') {
        if (weekdays.has(fromIso(cursor).getDay())) work.push(cursor)
      } else {
        const pos = i % (workDays + offDays)
        if (pos < workDays) work.push(cursor)
        else off.push(cursor)
      }
      cursor = addDays(cursor, 1)
      i++
    }
    return { work, off }
  }

  async function submit() {
    if (masterIds.size === 0) {
      pushToast('Выберите сотрудников', 'error')
      return
    }
    const { work, off } = computeDates()
    setSaving(true)
    try {
      let count = 0
      if (work.length > 0) {
        const res = await adminApi.bulkAssignShifts({
          masterIds: Array.from(masterIds),
          dates: work,
          isDayOff: !isWorking,
          shiftType,
          startTime: isWorking ? start : undefined,
          endTime: isWorking ? end : undefined,
          breakMinutes: isWorking ? breakMinutes : 0,
          status,
        })
        count += res.count
      }
      if (mode === 'cycle' && markOffAsDayOff && off.length > 0) {
        const res = await adminApi.bulkAssignShifts({
          masterIds: Array.from(masterIds),
          dates: off,
          isDayOff: true,
          shiftType: 'day_off',
          status,
        })
        count += res.count
      }
      pushToast(`Создано смен: ${count}`)
      onDone()
      onClose()
    } catch {
      pushToast('Не удалось создать смены', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Массовое добавление смен" size="md">
      <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
        <div>
          <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Сотрудники ({masterIds.size})</label>
          <div className="mt-1 grid max-h-32 grid-cols-2 gap-1 overflow-y-auto rounded-lg border border-graphite-100 p-2">
            {masters.map((m) => (
              <label key={m.id} className="flex items-center gap-1.5 truncate text-xs text-graphite-700">
                <input
                  type="checkbox"
                  checked={masterIds.has(m.id)}
                  onChange={(e) =>
                    setMasterIds((prev) => {
                      const next = new Set(prev)
                      if (e.target.checked) next.add(m.id)
                      else next.delete(m.id)
                      return next
                    })
                  }
                />
                <span className="truncate">{m.fullName ?? m.username}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
          <div className="flex-1">
            <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">С</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm" />
          </div>
          <div className="flex-1">
            <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">По</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm" />
          </div>
        </div>

        {templates.length > 0 && (
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Шаблон</label>
            <select onChange={(e) => e.target.value && applyTemplate(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm" defaultValue="">
              <option value="">— выбрать —</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex gap-2 rounded-full bg-graphite-50 p-1 text-sm">
          {(['weekdays', 'cycle'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={cn('flex-1 rounded-full py-1.5 font-medium', mode === m ? 'bg-white shadow' : 'text-graphite-500')}
            >
              {m === 'weekdays' ? 'По дням недели' : 'Цикл (N через M)'}
            </button>
          ))}
        </div>

        {mode === 'weekdays' ? (
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAY_FULL.map((label, idx) => (
              <button
                key={idx}
                onClick={() =>
                  setWeekdays((prev) => {
                    const next = new Set(prev)
                    if (next.has(idx)) next.delete(idx)
                    else next.add(idx)
                    return next
                  })
                }
                title={label}
                className={cn(
                  'h-9 w-11 rounded-lg text-xs font-medium',
                  weekdays.has(idx) ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-500',
                )}
              >
                {WEEKDAY_SHORT[idx]}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-end gap-3">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Работает, дн.</label>
              <input type="number" min={1} value={workDays} onChange={(e) => setWorkDays(Number(e.target.value) || 1)} className="mt-1 h-10 w-20 rounded-lg border border-graphite-200 px-2.5 text-sm" />
            </div>
            <span className="pb-2.5 text-graphite-400">через</span>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Отдыхает, дн.</label>
              <input type="number" min={0} value={offDays} onChange={(e) => setOffDays(Number(e.target.value) || 0)} className="mt-1 h-10 w-20 rounded-lg border border-graphite-200 px-2.5 text-sm" />
            </div>
            <label className="flex items-center gap-1.5 pb-2.5 text-xs text-graphite-600">
              <input type="checkbox" checked={markOffAsDayOff} onChange={(e) => setMarkOffAsDayOff(e.target.checked)} />
              Отмечать дни отдыха как выходной
            </label>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Тип смены</label>
          <select value={shiftType} onChange={(e) => setShiftType(e.target.value as ShiftType)} className="mt-1 h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm">
            {(Object.keys(SHIFT_TYPE_LABELS) as ShiftType[]).map((t) => (
              <option key={t} value={t}>
                {SHIFT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        {isWorking && (
          <div className="flex items-end gap-2">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">С</label>
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 h-10 rounded-lg border border-graphite-200 px-2.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">До</label>
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 h-10 rounded-lg border border-graphite-200 px-2.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Перерыв, мин</label>
              <input type="number" min={0} step={5} value={breakMinutes} onChange={(e) => setBreakMinutes(Number(e.target.value) || 0)} className="mt-1 h-10 w-20 rounded-lg border border-graphite-200 px-2.5 text-sm" />
            </div>
          </div>
        )}

        <label className="flex items-center gap-2 text-sm text-graphite-700">
          <input type="checkbox" checked={status === 'published'} onChange={(e) => setStatus(e.target.checked ? 'published' : 'draft')} />
          Опубликовать сразу (иначе останется черновиком)
        </label>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button loading={saving} onClick={submit}>
          Создать
        </Button>
      </div>
    </Modal>
  )
}

// ---- Templates manager ----

function TemplatesModal({ shopId, onClose }: { shopId: string; onClose: () => void }) {
  const pushToast = useToastStore((s) => s.push)
  const { data: templates, reload } = useAsync(() => adminApi.getScheduleTemplates(shopId || undefined), [shopId])
  const [name, setName] = useState('')
  const [workDays, setWorkDays] = useState(1)
  const [offDays, setOffDays] = useState(1)
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('21:00')
  const [breakMinutes, setBreakMinutes] = useState(60)

  async function create() {
    if (!name.trim()) return
    await adminApi.createScheduleTemplate({ name: name.trim(), shopId: shopId || undefined, workDays, offDays, startTime: start, endTime: end, breakMinutes })
    setName('')
    reload()
    pushToast('Шаблон создан')
  }
  async function remove(id: string) {
    await adminApi.deleteScheduleTemplate(id)
    reload()
  }

  return (
    <Modal open onClose={onClose} title="Шаблоны графиков" size="sm">
      <div className="space-y-2">
        {(templates ?? []).map((t) => (
          <div key={t.id} className="flex items-center justify-between rounded-xl border border-graphite-100 px-3 py-2 text-sm">
            <span>
              {t.name} · {t.workDays}/{t.offDays} · {t.startTime}–{t.endTime}
            </span>
            <button onClick={() => remove(t.id)} className="rounded-lg p-1 text-graphite-400 hover:bg-danger/10 hover:text-danger">
              <Icon name="trash" size={14} />
            </button>
          </div>
        ))}
        {templates?.length === 0 && <p className="text-sm text-graphite-400">Пока нет шаблонов</p>}
      </div>
      <div className="mt-4 space-y-2 border-t border-graphite-100 pt-4">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название, напр. «2 через 2»" className="h-10 w-full rounded-lg border border-graphite-200 px-2.5 text-sm" />
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-graphite-400">Работает</label>
            <input type="number" min={1} value={workDays} onChange={(e) => setWorkDays(Number(e.target.value) || 1)} className="mt-1 h-9 w-16 rounded-lg border border-graphite-200 px-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-graphite-400">Отдых</label>
            <input type="number" min={0} value={offDays} onChange={(e) => setOffDays(Number(e.target.value) || 0)} className="mt-1 h-9 w-16 rounded-lg border border-graphite-200 px-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-graphite-400">С</label>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 h-9 rounded-lg border border-graphite-200 px-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-graphite-400">До</label>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 h-9 rounded-lg border border-graphite-200 px-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-graphite-400">Перерыв</label>
            <input type="number" min={0} step={5} value={breakMinutes} onChange={(e) => setBreakMinutes(Number(e.target.value) || 0)} className="mt-1 h-9 w-16 rounded-lg border border-graphite-200 px-2 text-sm" />
          </div>
          <Button size="sm" onClick={create}>
            Добавить
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// ---- Holidays manager ----

export function HolidaysModal({ shopId, onClose }: { shopId: string; onClose: () => void }) {
  const { data: holidays, reload } = useAsync(() => adminApi.getScheduleHolidays(shopId || undefined), [shopId])
  const [date, setDate] = useState('')
  const [name, setName] = useState('')

  async function create() {
    if (!date || !name.trim()) return
    await adminApi.createScheduleHoliday({ date, name: name.trim(), shopId: shopId || undefined })
    setDate('')
    setName('')
    reload()
  }
  async function remove(id: string) {
    await adminApi.deleteScheduleHoliday(id)
    reload()
  }

  return (
    <Modal open onClose={onClose} title="Праздничные дни" size="sm">
      <div className="space-y-2">
        {(holidays ?? []).map((h) => (
          <div key={h.id} className="flex items-center justify-between rounded-xl border border-graphite-100 px-3 py-2 text-sm">
            <span>
              {fromIso(h.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} — {h.name}
            </span>
            <button onClick={() => remove(h.id)} className="rounded-lg p-1 text-graphite-400 hover:bg-danger/10 hover:text-danger">
              <Icon name="trash" size={14} />
            </button>
          </div>
        ))}
        {holidays?.length === 0 && <p className="text-sm text-graphite-400">Пока нет праздников</p>}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-graphite-100 pt-4">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 rounded-lg border border-graphite-200 px-2 text-sm" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название" className="h-9 flex-1 rounded-lg border border-graphite-200 px-2 text-sm" />
        <Button size="sm" onClick={create}>
          Добавить
        </Button>
      </div>
    </Modal>
  )
}

// ---- Requests (day-off + swap) review ----

export function RequestsModal({ employees, onClose, onResolved }: { employees: adminApi.Employee[]; onClose: () => void; onResolved: () => void }) {
  const { data: dayOff, reload: reloadDayOff } = useAsync(() => adminApi.getDayOffRequests(), [])
  const { data: swaps, reload: reloadSwaps } = useAsync(() => adminApi.getSwapRequests(), [])
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.fullName ?? employees.find((e) => e.id === id)?.username ?? id

  async function resolveDayOff(id: string, status: 'approved' | 'rejected') {
    await adminApi.resolveDayOffRequest(id, status)
    reloadDayOff()
    onResolved()
  }
  async function resolveSwap(id: string, action: 'approve' | 'reject') {
    await adminApi.resolveSwapRequest(id, action)
    reloadSwaps()
    onResolved()
  }

  const pendingDayOff = (dayOff ?? []).filter((r) => r.status === 'pending')
  const pendingSwaps = (swaps ?? []).filter((r) => r.status === 'accepted')

  return (
    <Modal open onClose={onClose} title="Заявки" size="sm">
      <h3 className="text-sm font-semibold text-graphite-950">Запросы на выходной</h3>
      <div className="mt-2 space-y-2">
        {pendingDayOff.map((r) => (
          <div key={r.id} className="rounded-xl border border-graphite-100 px-3 py-2 text-sm">
            <p>
              <span className="font-medium">{nameOf(r.masterId)}</span> — {fromIso(r.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
            </p>
            {r.reason && <p className="text-xs text-graphite-500">{r.reason}</p>}
            <div className="mt-1.5 flex gap-2">
              <Button size="sm" onClick={() => resolveDayOff(r.id, 'approved')}>
                Одобрить
              </Button>
              <Button size="sm" variant="outline" onClick={() => resolveDayOff(r.id, 'rejected')}>
                Отклонить
              </Button>
            </div>
          </div>
        ))}
        {pendingDayOff.length === 0 && <p className="text-xs text-graphite-400">Нет заявок</p>}
      </div>

      <h3 className="mt-5 text-sm font-semibold text-graphite-950">Обмены сменами (ждут подтверждения)</h3>
      <div className="mt-2 space-y-2">
        {pendingSwaps.map((r) => (
          <div key={r.id} className="rounded-xl border border-graphite-100 px-3 py-2 text-sm">
            <p>
              <span className="font-medium">{nameOf(r.fromMasterId)}</span> ↔ <span className="font-medium">{nameOf(r.toMasterId)}</span> —{' '}
              {fromIso(r.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
            </p>
            <div className="mt-1.5 flex gap-2">
              <Button size="sm" onClick={() => resolveSwap(r.id, 'approve')}>
                Подтвердить
              </Button>
              <Button size="sm" variant="outline" onClick={() => resolveSwap(r.id, 'reject')}>
                Отклонить
              </Button>
            </div>
          </div>
        ))}
        {pendingSwaps.length === 0 && <p className="text-xs text-graphite-400">Нет заявок</p>}
      </div>
    </Modal>
  )
}

// ---- Settings modal (org-wide schedule defaults) ----

function ScheduleSettingsModal({ onClose }: { onClose: () => void }) {
  const pushToast = useToastStore((s) => s.push)
  const { data: settings, reload } = useAsync(() => adminApi.getSiteSettings(), [])
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [minRest, setMinRest] = useState(11)
  const [workDays, setWorkDays] = useState<Set<number>>(new Set())
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!settings) return
    setStart(settings.scheduleDefaultStart)
    setEnd(settings.scheduleDefaultEnd)
    setMinRest(settings.scheduleMinRestHours)
    setWorkDays(new Set(settings.scheduleWorkDays))
  }, [settings])

  async function save() {
    setSaving(true)
    try {
      await adminApi.updateSiteSettings({
        scheduleDefaultStart: start,
        scheduleDefaultEnd: end,
        scheduleMinRestHours: minRest,
        scheduleWorkDays: Array.from(workDays),
      })
      reload()
      pushToast('Настройки сохранены')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Настройки графика" size="sm">
      <div className="space-y-4">
        <div className="flex items-end gap-2">
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Начало дня по умолчанию</label>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 h-10 rounded-lg border border-graphite-200 px-2.5 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Конец дня по умолчанию</label>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 h-10 rounded-lg border border-graphite-200 px-2.5 text-sm" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Мин. отдых между сменами, ч</label>
          <input type="number" min={0} value={minRest} onChange={(e) => setMinRest(Number(e.target.value) || 0)} className="mt-1 h-10 w-24 rounded-lg border border-graphite-200 px-2.5 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium uppercase tracking-wide text-graphite-400">Рабочая неделя</label>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {WEEKDAY_FULL.map((label, idx) => (
              <button
                key={idx}
                onClick={() =>
                  setWorkDays((prev) => {
                    const next = new Set(prev)
                    if (next.has(idx)) next.delete(idx)
                    else next.add(idx)
                    return next
                  })
                }
                title={label}
                className={cn('h-9 w-11 rounded-lg text-xs font-medium', workDays.has(idx) ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-500')}
              >
                {WEEKDAY_SHORT[idx]}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button loading={saving} onClick={save}>
          Сохранить
        </Button>
      </div>
    </Modal>
  )
}

// ---- Employee card modal (info + history) ----

function EmployeeCardModal({ master, stats, onClose }: { master: adminApi.Employee; stats: MasterStats; onClose: () => void }) {
  const [tab, setTab] = useState<'info' | 'history'>('info')
  const { data: history } = useAsync(() => adminApi.getScheduleHistory(master.id), [master.id])

  return (
    <Modal open onClose={onClose} title={master.fullName ?? master.username} size="sm">
      <div className="mb-4 flex gap-2 rounded-full bg-graphite-50 p-1 text-sm">
        {(['info', 'history'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn('flex-1 rounded-full py-1.5 font-medium', tab === t ? 'bg-white shadow' : 'text-graphite-500')}>
            {t === 'info' ? 'Инфо' : 'История'}
          </button>
        ))}
      </div>
      {tab === 'info' ? (
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-graphite-500">Должность</dt>
            <dd className="text-graphite-950">{master.position || '—'}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-graphite-500">Филиал</dt>
            <dd className="text-graphite-950">{master.shopName || '—'}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-graphite-500">Телефон</dt>
            <dd className="text-graphite-950">{master.phone || '—'}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-graphite-500">Смен в периоде</dt>
            <dd className="text-graphite-950">{stats.shiftCount}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-graphite-500">Часов запланировано</dt>
            <dd className="text-graphite-950">{stats.totalHours} ч</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-graphite-500">Норма часов/мес.</dt>
            <dd className="text-graphite-950">{master.normHoursMonth || '—'}</dd>
          </div>
        </dl>
      ) : (
        <div className="max-h-96 space-y-2 overflow-y-auto text-sm">
          {(history ?? []).map((h) => (
            <div key={h.id} className="border-b border-graphite-50 pb-2">
              <p className="text-graphite-950">
                {h.actorName ?? 'Система'} — {historyActionLabel(h.action)}
                {h.date ? ` (${fromIso(h.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })})` : ''}
              </p>
              <p className="text-xs text-graphite-400">{new Date(h.createdAt).toLocaleString('ru-RU')}</p>
            </div>
          ))}
          {history?.length === 0 && <p className="text-graphite-400">Пока нет изменений</p>}
        </div>
      )}
    </Modal>
  )
}

function historyActionLabel(action: string) {
  const labels: Record<string, string> = {
    shift_created: 'создал(а) смену',
    shift_updated: 'изменил(а) смену',
    shift_deleted: 'удалил(а) смену',
    shift_moved: 'перенёс(ла) смену',
    shift_copied: 'скопировал(а) смену',
    bulk_assign: 'массово назначил(а) смены',
    bulk_delete: 'массово удалил(а) смены',
    published: 'опубликовал(а) график',
    weekly_template_saved: 'изменил(а) недельный шаблон',
    day_off_approved: 'одобрил(а) выходной',
    swap_approved: 'подтвердил(а) обмен сменой',
  }
  return labels[action] ?? action
}

// ---- Day journal: sotrudniki as columns, hours as a vertical axis — purely a *staffing*
// schedule. This page must never show client bookings/records (name, phone, service, status) —
// that's the separate "Записи" journal (AdminBookingsPage). A shift renders as one bounded card
// spanning its hours; time outside it is dimmed. Clicking anywhere in a column opens the shift
// modal (create if nothing is set yet, edit otherwise) — there is no booking interaction here.

function DayTimelineView({
  dateIso,
  masters,
  rulesByMaster,
  rulesLoading,
  shops,
  shopId,
  holidayName,
  canEditMaster,
  onOpenShiftModal,
}: {
  dateIso: string
  masters: adminApi.Employee[]
  rulesByMaster: Record<string, ScheduleRule[]> | null
  rulesLoading: boolean
  shops: adminApi.AdminShop[]
  shopId: string | null
  holidayName?: string
  canEditMaster: (m: adminApi.Employee) => boolean
  onOpenShiftModal: (masterId: string, masterName: string, dateIso: string, existing: ScheduleRule | undefined) => void
}) {
  const currentShop = shops.find((s) => s.id === shopId)
  const dayStartMin = currentShop ? toMinutes(currentShop.openTime) : 8 * 60
  const dayEndMin = currentShop ? toMinutes(currentShop.closeTime) : 22 * 60
  const hourMarks: number[] = []
  for (let h = Math.ceil(dayStartMin / 60); h <= Math.floor(dayEndMin / 60); h++) hourMarks.push(h)

  const weekday = fromIso(dateIso).getDay()
  const { wrapRef, pxPerMin, maxHeight } = useFitHeight(dayStartMin, dayEndMin, `${rulesLoading}-${masters.length}`)
  const totalHeight = Math.max(dayEndMin - dayStartMin, 60) * pxPerMin

  return (
    <div className="admin-scope">
      <div className="mb-2 flex flex-wrap gap-3 text-xs text-[var(--a-text-muted)]">
        {(Object.keys(SHIFT_TYPE_LABELS) as ShiftType[]).map((t) => (
          <span key={t} className="flex items-center gap-1.5">
            <span className={cn('h-2.5 w-2.5 rounded-full', SHIFT_TYPE_COLORS[t].dot)} />
            {SHIFT_TYPE_LABELS[t]}
          </span>
        ))}
      </div>

      {holidayName && (
        <div className="mb-2 flex items-center gap-1.5 rounded-lg bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-700">
          <Icon name="star" size={13} /> {holidayName}
        </div>
      )}

      {/* Desktop/tablet: the pixel time axis. */}
      <div ref={wrapRef} className="hidden min-w-0 md:block">
        {rulesLoading ? (
          <p className="py-10 text-center text-[var(--a-text-muted)]">Загрузка…</p>
        ) : masters.length === 0 ? (
          <p className="rounded-xl border border-[var(--a-border)] py-16 text-center text-[var(--a-text-muted)]">Выберите хотя бы одного сотрудника слева</p>
        ) : (
          <div className="relative overflow-auto rounded-xl border border-[var(--a-border)]" style={{ height: maxHeight }}>
            <div className="flex">
              <div className="sticky left-0 top-0 z-20 w-12 shrink-0 border-r border-[var(--a-border-light)] bg-[var(--a-surface)]">
                <div style={{ height: HEADER_HEIGHT }} className="sticky top-0 z-20 border-b border-[var(--a-border-light)] bg-[var(--a-surface)]" />
                <div className="relative" style={{ height: totalHeight }}>
                  {hourMarks.map((h) => (
                    <span key={h} style={{ top: (h * 60 - dayStartMin) * pxPerMin - 7 }} className="absolute right-1.5 text-[11px] text-[var(--a-text-muted)]">
                      {h}:00
                    </span>
                  ))}
                </div>
              </div>

              {masters.map((m) => {
                const rules = rulesByMaster?.[m.id] ?? []
                const hours = hoursForDate(rules, dateIso, weekday)
                const rule = ruleForDate(rules, dateIso)
                const shiftType = rule?.shiftType ?? (hours ? 'work' : undefined)
                const editable = canEditMaster(m)
                const openModal = () => onOpenShiftModal(m.id, m.fullName ?? m.username, dateIso, rule)

                const shiftStartMin = hours ? Math.max(toMinutes(hours.start), dayStartMin) : null
                const shiftEndMin = hours ? Math.min(toMinutes(hours.end), dayEndMin) : null
                const dimStyle = { backgroundImage: 'repeating-linear-gradient(135deg, rgba(0,0,0,.03) 0px, rgba(0,0,0,.03) 6px, transparent 6px, transparent 13px)' }

                return (
                  <div key={m.id} style={{ minWidth: 150 }} className="flex-1 border-r border-[var(--a-border-light)] last:border-r-0">
                    <div style={{ height: HEADER_HEIGHT }} className="sticky top-0 z-10 flex items-center gap-2 border-b border-[var(--a-border-light)] bg-[var(--a-surface)] px-3">
                      <AAvatar label={m.fullName ?? m.username} size={32} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium text-[var(--a-text)]">{m.fullName ?? m.username}</span>
                        <span className="block truncate text-[11px] text-[var(--a-text-muted)]">{m.position || '—'}</span>
                      </span>
                    </div>
                    <div
                      className={cn('relative', editable && 'cursor-pointer')}
                      style={{ height: totalHeight }}
                      onClick={editable ? openModal : undefined}
                      title={editable ? 'Изменить смену' : undefined}
                    >
                      {hourMarks.map((h) => (
                        <div key={`h-${h}`} className="absolute left-0 right-0 border-t border-[#D9DDE2]" style={{ top: (h * 60 - dayStartMin) * pxPerMin }} />
                      ))}
                      {hourMarks
                        .filter((h) => h * 60 + 30 < dayEndMin)
                        .map((h) => (
                          <div key={`hh-${h}`} className="absolute left-0 right-0 border-t border-[#ECEEF1]" style={{ top: (h * 60 + 30 - dayStartMin) * pxPerMin }} />
                        ))}

                      {!hours && (
                        <div style={editable ? dimStyle : undefined} className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[#FAFAFA] text-center text-[11px] text-[var(--a-text-muted)]">
                          {rule ? (
                            <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-medium', SHIFT_TYPE_COLORS[rule.shiftType].bg, SHIFT_TYPE_COLORS[rule.shiftType].text)}>
                              {SHIFT_TYPE_LABELS[rule.shiftType]}
                            </span>
                          ) : (
                            <span>Нет смены</span>
                          )}
                          {editable && (
                            <span className="flex items-center gap-1 text-[var(--a-accent)]">
                              <Icon name="plus" size={12} /> {rule ? 'Изменить' : 'Добавить смену'}
                            </span>
                          )}
                        </div>
                      )}

                      {hours && shiftStartMin !== null && shiftEndMin !== null && (
                        <>
                          {shiftStartMin > dayStartMin && <div style={{ top: 0, height: (shiftStartMin - dayStartMin) * pxPerMin, ...dimStyle }} className="absolute inset-x-0 bg-[#FAFAFA]" />}
                          {shiftEndMin < dayEndMin && <div style={{ top: (shiftEndMin - dayStartMin) * pxPerMin, bottom: 0, ...dimStyle }} className="absolute inset-x-0 bg-[#FAFAFA]" />}

                          {/* A bounded, clearly-edged card — not a solid fill — per the redesign
                              note: a 12-hour shift must not read as one giant flat color block. */}
                          <div
                            className={cn('absolute inset-x-1 overflow-hidden rounded-lg border-2 bg-white', SHIFT_TYPE_COLORS[shiftType!].dot.replace('bg-', 'border-'))}
                            style={{ top: (shiftStartMin - dayStartMin) * pxPerMin + 1, height: (shiftEndMin - shiftStartMin) * pxPerMin - 2 }}
                          >
                            <div className={cn('flex items-center justify-between gap-1 px-2 py-1 text-[11px] font-semibold text-white', SHIFT_TYPE_COLORS[shiftType!].dot)}>
                              <span className="truncate">{hours.start}–{hours.end}</span>
                            </div>
                            <div className={cn('h-full bg-[var(--a-surface)] px-2 py-1 text-[11px] text-[var(--a-text-secondary)]')}>
                              <div className="font-medium">{SHIFT_TYPE_LABELS[shiftType!]}</div>
                              <div className="mt-0.5 text-[10px] opacity-70">
                                {Math.round((hoursBetween(hours.start, hours.end) - (rule?.breakMinutes ?? 0) / 60) * 10) / 10} ч
                                {rule?.breakMinutes ? ` · перерыв ${rule.breakMinutes} мин` : ''}
                              </div>
                              {rule?.status === 'draft' && <div className="mt-0.5 text-[10px] font-medium opacity-70">черновик</div>}
                              {rule?.comment && <div className="mt-0.5 truncate text-[10px] opacity-70">{rule.comment}</div>}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Mobile: a stacked employee list with their shift chip — not a squeezed desktop grid. */}
      <div className="space-y-2 md:hidden">
        {rulesLoading ? (
          <p className="py-10 text-center text-[var(--a-text-muted)]">Загрузка…</p>
        ) : masters.length === 0 ? (
          <p className="rounded-xl border border-[var(--a-border)] py-16 text-center text-[var(--a-text-muted)]">Выберите хотя бы одного сотрудника слева</p>
        ) : (
          masters.map((m) => {
            const rules = rulesByMaster?.[m.id] ?? []
            const hours = hoursForDate(rules, dateIso, weekday)
            const rule = ruleForDate(rules, dateIso)
            const shiftType = rule?.shiftType ?? (hours ? 'work' : undefined)
            return (
              <button
                key={m.id}
                onClick={() => canEditMaster(m) && onOpenShiftModal(m.id, m.fullName ?? m.username, dateIso, rule)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--a-border)] p-3 text-left"
              >
                <div className="flex items-center gap-2">
                  <AAvatar label={m.fullName ?? m.username} size={30} />
                  <div>
                    <p className="text-sm font-medium text-[var(--a-text)]">{m.fullName ?? m.username}</p>
                    <p className="text-xs text-[var(--a-text-muted)]">{m.position || '—'}</p>
                  </div>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium',
                    shiftType ? cn(SHIFT_TYPE_COLORS[shiftType].bg, SHIFT_TYPE_COLORS[shiftType].text) : 'bg-graphite-100 text-graphite-400',
                  )}
                >
                  {hours ? `${hours.start}–${hours.end}` : shiftType ? SHIFT_TYPE_LABELS[shiftType] : 'Нет смены'}
                </span>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}

// ---- Main page ----

export default function AdminScheduleOverviewPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const pushToast = useToastStore((s) => s.push)
  const isAdmin = admin?.role === 'admin'
  const { shops, shopId, setShopId } = useAdminShopStore()

  const [viewMode, setViewMode] = useState<ViewMode>('month')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [anchor, setAnchor] = useState(toIso(new Date()))
  const [positionFilter, setPositionFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [hiddenMasterIds, setHiddenMasterIds] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editingCell, setEditingCell] = useState<{ masterId: string; masterName: string; dateIso: string } | null>(null)
  const [bulkModalOpen, setBulkModalOpen] = useState(false)
  const [addShiftOpen, setAddShiftOpen] = useState(false)
  const { ref: gridRef, width: gridWidth, height: gridHeight } = useAvailableSize([viewMode, selected.size > 0])
  const [employeesExpanded, setEmployeesExpanded] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [holidaysOpen, setHolidaysOpen] = useState(false)
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [cardMaster, setCardMaster] = useState<adminApi.Employee | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [dragging, setDragging] = useState<{ masterId: string; fromDate: string } | null>(null)

  const { data: settings } = useAsync(() => getSettings(), [])
  const { data: employees, loading: employeesLoading } = useAsync(() => adminApi.getEmployees(), [])
  const { data: holidays } = useAsync(() => adminApi.getScheduleHolidays(shopId || undefined), [shopId])
  const { data: templates } = useAsync(() => adminApi.getScheduleTemplates(shopId || undefined), [shopId])

  const allMasters = (employees ?? []).filter((e) => e.role === 'master')
  const mastersOfShop = allMasters.filter((m) => m.shopId === shopId)
  const positions = Array.from(new Set(mastersOfShop.map((m) => m.position).filter(Boolean))) as string[]

  const days = useMemo(() => buildDays(viewMode, anchor), [viewMode, anchor])
  const from = days[0]
  const to = days[days.length - 1]

  const filteredByPosition = positionFilter ? mastersOfShop.filter((m) => m.position === positionFilter) : mastersOfShop
  const searched = search.trim()
    ? filteredByPosition.filter((m) => `${m.fullName ?? ''} ${m.username} ${m.position ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))
    : filteredByPosition

  const masterIdsKey = searched.map((m) => m.id).join(',')
  const { data: rulesByMaster, loading: schedulesLoading, reload: reloadSchedules } = useAsync(
    () => adminApi.getScheduleRange(searched.map((m) => m.id), from, to),
    [masterIdsKey, from, to],
  )

  const statsByMaster = useMemo(() => {
    const map = new Map<string, MasterStats>()
    for (const m of searched) map.set(m.id, computeStats(rulesByMaster?.[m.id] ?? [], days))
    return map
  }, [searched, rulesByMaster, days])

  // Sidebar checklist source — before the "hide from grid" toggle, so a hidden employee still
  // shows up (unchecked) to be brought back.
  const byStatus = useMemo(() => {
    if (!statusFilter) return searched
    return searched.filter((m) => {
      const s = statsByMaster.get(m.id)
      if (!s) return false
      if (statusFilter === 'no_schedule') return s.filledDays === 0
      if (statusFilter === 'draft') return s.draftCount > 0
      if (statusFilter === 'overtime') return m.normHoursMonth > 0 && s.totalHours > m.normHoursMonth
      if (statusFilter === 'undertime') return m.normHoursMonth > 0 && s.totalHours < m.normHoursMonth
      return s.typesPresent.has(statusFilter as ShiftType)
    })
  }, [searched, statusFilter, statsByMaster])

  const masters = useMemo(() => byStatus.filter((m) => !hiddenMasterIds.has(m.id)), [byStatus, hiddenMasterIds])

  // Mini-calendar dot counts — how many visible masters have a shift that day, for whatever
  // month the anchor date is in. Deliberately schedule-only (no booking data belongs on this
  // page at all — see the file header note).
  const anchorMonthFrom = toIso(new Date(fromIso(anchor).getFullYear(), fromIso(anchor).getMonth(), 1))
  const anchorMonthTo = toIso(new Date(fromIso(anchor).getFullYear(), fromIso(anchor).getMonth() + 1, 0))
  const { data: monthRulesByMaster } = useAsync(
    () => adminApi.getScheduleRange(searched.map((m) => m.id), anchorMonthFrom, anchorMonthTo),
    [masterIdsKey, anchorMonthFrom, anchorMonthTo],
  )
  const monthShiftCounts = useMemo(() => {
    const map = new Map<string, number>()
    if (!monthRulesByMaster) return map
    let cursor = anchorMonthFrom
    while (cursor <= anchorMonthTo) {
      const weekday = fromIso(cursor).getDay()
      let count = 0
      for (const m of searched) {
        if (hoursForDate(monthRulesByMaster[m.id] ?? [], cursor, weekday)) count++
      }
      if (count > 0) map.set(cursor, count)
      cursor = addDays(cursor, 1)
    }
    return map
  }, [monthRulesByMaster, searched, anchorMonthFrom, anchorMonthTo])

  const shopById = new Map((shops ?? []).map((s) => [s.id, s]))
  const currentShop = shops.find((s) => s.id === shopId)
  const holidayByDate = new Map((holidays ?? []).map((h) => [h.date, h.name]))
  const today = toIso(new Date())
  const loading = employeesLoading || schedulesLoading

  const totalDraft = Array.from(statsByMaster.values()).reduce((a, s) => a + s.draftCount, 0)
  const totalFilled = Array.from(statsByMaster.values()).reduce((a, s) => a + s.filledDays, 0)
  const totalCells = masters.length * days.length
  const filledPct = totalCells > 0 ? Math.round((totalFilled / totalCells) * 100) : 0
  const totalHoursAll = Array.from(statsByMaster.values()).reduce((a, s) => a + s.totalHours, 0)
  const overtimeCount = masters.filter((m) => {
    const s = statsByMaster.get(m.id)
    return s && m.normHoursMonth > 0 && s.totalHours > m.normHoursMonth
  }).length

  function changePeriod(delta: number) {
    setAnchor((a) => changeAnchor(viewMode, a, delta))
  }
  function goToday() {
    setAnchor(toIso(new Date()))
  }
  function pickDate(iso: string) {
    setAnchor(iso)
    setViewMode('day')
    setSidebarOpen(false)
  }

  // Keyboard shortcuts: only the ones that don't need a "focused cell" concept, and only when no
  // modal/input has focus (so typing in a text field never gets hijacked).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return
      if (editingCell || bulkModalOpen) return
      if (e.key === 'ArrowLeft') changePeriod(-1)
      else if (e.key === 'ArrowRight') changePeriod(1)
      else if (e.key.toLowerCase() === 't') goToday()
      else if (e.key === 'Escape') setSelected(new Set())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingCell, bulkModalOpen, viewMode])

  function canEditMaster(m: adminApi.Employee) {
    if (admin?.role === 'admin') return true
    if (admin?.role === 'sto_admin') return m.shopId === admin.shopId
    return false
  }

  function openShiftModal(masterId: string, masterName: string, dateIso: string) {
    setEditingCell({ masterId, masterName, dateIso })
  }

  async function handleDrop(masterId: string, toDate: string) {
    if (!dragging || dragging.masterId !== masterId || dragging.fromDate === toDate) {
      setDragging(null)
      return
    }
    const fromDate = dragging.fromDate
    setDragging(null)
    if (!confirm(`Перенести смену ${fromIso(fromDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} → ${fromIso(toDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}?`)) return
    try {
      await adminApi.moveShift(masterId, fromDate, toDate)
      pushToast('Смена перенесена')
      reloadSchedules()
    } catch (err) {
      if (err instanceof ScheduleConflictError && err.conflicts.length > 0) {
        if (confirm(`У сотрудника ${err.conflicts.length} запись(ей) клиентов на новую дату. Всё равно перенести?`)) {
          await adminApi.moveShift(masterId, fromDate, toDate, true)
          reloadSchedules()
        }
      } else {
        pushToast('Не удалось перенести', 'error')
      }
    }
  }

  async function publishAll() {
    if (masters.length === 0) return
    const res = await adminApi.publishSchedule(masters.map((m) => m.id), from, to)
    pushToast(res.count > 0 ? `Опубликовано смен: ${res.count}` : 'Нет черновиков для публикации', res.count > 0 ? 'success' : 'info')
    reloadSchedules()
  }

  function exportCsv() {
    const rows = [['Сотрудник', 'Дата', 'Начало', 'Окончание', 'Перерыв, мин', 'Часов', 'Тип', 'Филиал']]
    for (const m of masters) {
      const rules = rulesByMaster?.[m.id] ?? []
      for (const day of days) {
        const rule = ruleForDate(rules, day)
        const hours = hoursForDate(rules, day, fromIso(day).getDay())
        if (!rule && !hours) continue
        rows.push([
          m.fullName ?? m.username,
          day,
          hours?.start ?? '',
          hours?.end ?? '',
          String(rule?.breakMinutes ?? 0),
          hours ? String(hoursBetween(hours.start, hours.end) - (rule?.breakMinutes ?? 0) / 60) : '0',
          SHIFT_TYPE_LABELS[rule?.shiftType ?? (hours ? 'work' : 'day_off')],
          shopById.get(m.shopId ?? '')?.name ?? '',
        ])
      }
    }
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `schedule_${from}_${to}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const defaults = { start: currentShop?.openTime ?? '09:00', end: currentShop?.closeTime ?? '21:00' }

  // The masters' names already appear as the table's own first column — a second full name list
  // here would just duplicate it and stretch the sidebar into a second card. So this stays
  // collapsed to a one-line toggle by default; expanding it is only for the (comparatively rare)
  // "hide a couple of people from the grid" case, not a primary navigation list.
  const sidebarContent = (
    <>
      <MiniCalendar selectedDate={anchor} onSelect={pickDate} countsByDate={monthShiftCounts} />
      <div className="mt-3 border-t border-[var(--a-border-light)] pt-3">
        <button
          onClick={() => setEmployeesExpanded((v) => !v)}
          className="flex w-full items-center justify-between text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]"
        >
          <span>Сотрудники в графике</span>
          <span className="flex items-center gap-1 normal-case text-[var(--a-text-secondary)]">
            {masters.length}/{byStatus.length}
            <Icon name="chevronDown" size={12} className={cn('transition-transform', employeesExpanded && 'rotate-180')} />
          </span>
        </button>
        {!employeesExpanded && hiddenMasterIds.size > 0 && (
          <p className="mt-1 text-[11px] text-[var(--a-text-muted)]">Скрыто из графика: {hiddenMasterIds.size}</p>
        )}
        {employeesExpanded && (
          <div className="mt-2">
            <div className="relative">
              <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
              <AInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Найти сотрудника" className="pl-8" />
            </div>
            <div className="mt-2 flex gap-3 text-xs text-[var(--a-accent)]">
              <button onClick={() => setHiddenMasterIds(new Set())}>Выбрать всех</button>
              <button onClick={() => setHiddenMasterIds(new Set(byStatus.map((m) => m.id)))}>Снять всех</button>
            </div>
            <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto">
              {byStatus.map((m) => (
                <label key={m.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-sm hover:bg-[#F5F6F8]">
                  <input
                    type="checkbox"
                    checked={!hiddenMasterIds.has(m.id)}
                    onChange={(e) =>
                      setHiddenMasterIds((prev) => {
                        const next = new Set(prev)
                        if (e.target.checked) next.delete(m.id)
                        else next.add(m.id)
                        return next
                      })
                    }
                  />
                  <AAvatar label={m.fullName ?? m.username} size={22} />
                  <span className="min-w-0 flex-1 truncate text-[var(--a-text)]">{m.fullName ?? m.username}</span>
                </label>
              ))}
              {byStatus.length === 0 && <p className="px-1.5 py-2 text-xs text-[var(--a-text-muted)]">Никого не найдено</p>}
            </div>
          </div>
        )}
      </div>
    </>
  )

const scheduleNavItem = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--a-border)] text-[var(--a-text-secondary)] hover:border-[var(--a-text-muted)] hover:text-[var(--a-text)]'

  const activeFilterCount = (positionFilter ? 1 : 0) + (statusFilter ? 1 : 0)

  return (
    <div className="admin-scope">
      <div className="print:hidden">
        {/* Compact page header — title + primary create action, nothing else. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[var(--a-text)]">График работы</h1>
            <p className="text-xs text-[var(--a-text-muted)]">Управление рабочими сменами сотрудников</p>
          </div>
          <div className="flex items-center gap-2">
            <AButton variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => setAddShiftOpen(true)}>
              Добавить смену
            </AButton>
            <div className="relative">
              <button onClick={() => setMenuOpen((v) => !v)} className={scheduleNavItem} title="Действия">
                <Icon name="moreVertical" size={16} />
              </button>
              {menuOpen && (
                <div onMouseLeave={() => setMenuOpen(false)} className="absolute right-0 z-20 mt-1 w-56 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] py-1 text-sm shadow-[0_4px_16px_rgba(0,0,0,.08)]">
                  <button onClick={() => (setBulkModalOpen(true), setMenuOpen(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                    <Icon name="grip" size={14} /> Массовое назначение
                  </button>
                  <button onClick={() => (setTemplatesOpen(true), setMenuOpen(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                    <Icon name="copy" size={14} /> Шаблоны
                  </button>
                  <button onClick={() => (setHolidaysOpen(true), setMenuOpen(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                    <Icon name="calendar" size={14} /> Праздники
                  </button>
                  <button onClick={() => (setRequestsOpen(true), setMenuOpen(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                    <Icon name="bell" size={14} /> Заявки на выходной / обмен сменами
                  </button>
                  <div className="my-1 border-t border-[var(--a-border-light)]" />
                  <button onClick={() => (exportCsv(), setMenuOpen(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                    <Icon name="download" size={14} /> Экспорт CSV
                  </button>
                  <button onClick={() => (setPrintOpen(true), setMenuOpen(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                    <Icon name="file" size={14} /> Печать / PDF
                  </button>
                  <div className="my-1 border-t border-[var(--a-border-light)]" />
                  {isAdmin && (
                    <button onClick={() => (setSettingsOpen(true), setMenuOpen(false))} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                      <Icon name="settings" size={14} /> Настройки
                    </button>
                  )}
                  {!IS_STO_HOST && (
                    <Link to="/admin/employees" onClick={() => setMenuOpen(false)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#F5F6F8]">
                      <Icon name="user" size={14} /> Сотрудники
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Period + filters control bar. */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setSidebarOpen(true)} className={cn(scheduleNavItem, 'lg:hidden')} title="Сотрудники">
              <Icon name="user" size={18} />
            </button>
            <div className="relative">
              <button
                onClick={() => setFiltersOpen((v) => !v)}
                className={cn(
                  'flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium',
                  activeFilterCount > 0 ? 'border-[var(--a-accent)] text-[var(--a-accent)]' : 'border-[var(--a-border)] text-[var(--a-text-secondary)] hover:text-[var(--a-text)]',
                )}
              >
                <Icon name="filter" size={15} />
                Фильтры
                {activeFilterCount > 0 && <span className="rounded-full bg-[var(--a-accent)] px-1.5 text-[11px] text-white">{activeFilterCount}</span>}
              </button>
              {filtersOpen && (
                <div onMouseLeave={() => setFiltersOpen(false)} className="absolute left-0 z-20 mt-1 w-64 space-y-2.5 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] p-3 shadow-[0_4px_16px_rgba(0,0,0,.08)]">
                  {(shops ?? []).length > 1 && (
                    <div>
                      <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Подразделение</label>
                      <ASelect value={shopId ?? ''} onChange={(e) => setShopId(e.target.value)} options={(shops ?? []).map((s) => ({ value: s.id, label: s.name }))} className="w-full" />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Должность</label>
                    <ASelect
                      value={positionFilter}
                      onChange={(e) => setPositionFilter(e.target.value)}
                      options={[{ value: '', label: 'Все должности' }, ...positions.map((p) => ({ value: p, label: p }))]}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Статус</label>
                    <ASelect
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      options={[
                        { value: '', label: 'Все статусы' },
                        { value: 'work', label: 'Работает' },
                        { value: 'remote', label: 'Удалённая работа' },
                        { value: 'day_off', label: 'Выходной' },
                        { value: 'vacation', label: 'Отпуск' },
                        { value: 'sick', label: 'Больничный' },
                        { value: 'business_trip', label: 'Командировка' },
                        { value: 'training', label: 'Обучение' },
                        { value: 'absence', label: 'Отсутствие' },
                        { value: 'no_schedule', label: 'Без графика' },
                        { value: 'draft', label: 'Есть черновик' },
                        { value: 'overtime', label: 'Переработка' },
                        { value: 'undertime', label: 'Недоработка' },
                      ]}
                      className="w-full"
                    />
                  </div>
                  {activeFilterCount > 0 && (
                    <button onClick={() => (setPositionFilter(''), setStatusFilter(''))} className="text-xs font-medium text-[var(--a-accent)]">
                      Сбросить фильтры
                    </button>
                  )}
                </div>
              )}
            </div>
            <button onClick={() => changePeriod(-1)} className={scheduleNavItem}>
              <Icon name="chevronLeft" size={18} />
            </button>
            <span className="min-w-[140px] text-center text-sm font-semibold capitalize text-[var(--a-text)]">{periodLabel(viewMode, days)}</span>
            <button onClick={() => changePeriod(1)} className={scheduleNavItem}>
              <Icon name="chevronRight" size={18} />
            </button>
            <AButton variant="outline" onClick={goToday}>Сегодня</AButton>
          </div>

          <div className="flex rounded-lg border border-[var(--a-border)] p-0.5 text-sm">
            {(['day', 'week', '2weeks', 'month'] as ViewMode[]).map((v) => (
              <button
                key={v}
                onClick={() => setViewMode(v)}
                className={cn('rounded-md px-2.5 py-1.5 font-medium', viewMode === v ? 'bg-[var(--a-accent)] text-white' : 'text-[var(--a-text-secondary)] hover:text-[var(--a-text)]')}
              >
                {{ day: 'День', week: 'Неделя', '2weeks': '2 нед', month: 'Месяц' }[v]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <h1 className="hidden text-xl font-bold print:mb-3 print:block">
        График работы{settings?.companyName ? ` — сеть «${settings.companyName}»` : ''} · <span className="capitalize">{periodLabel(viewMode, days)}</span>
      </h1>

      <div className="mt-3 flex gap-5 print:mt-0 print:block">
        <aside className="hidden w-52 shrink-0 lg:block print:hidden">{sidebarContent}</aside>

        <div className="min-w-0 flex-1">
          {loading && viewMode !== 'day' ? (
            <p className="py-10 text-center text-[var(--a-text-muted)]">Загрузка…</p>
          ) : viewMode === 'day' ? (
            <DayTimelineView
              dateIso={days[0]}
              masters={masters}
              rulesByMaster={rulesByMaster}
              rulesLoading={schedulesLoading}
              shops={shops ?? []}
              shopId={shopId}
              holidayName={holidayByDate.get(days[0])}
              canEditMaster={canEditMaster}
              onOpenShiftModal={openShiftModal}
            />
          ) : masters.length === 0 ? (
            <p className="rounded-xl border border-[var(--a-border)] py-12 text-center text-[var(--a-text-muted)]">Никого не найдено</p>
          ) : (
        <>
          {/* Status banner — week/month/2-weeks table view (draft/publish, bulk actions). */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--a-border)] bg-[#FAFAFA] px-4 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-4">
              <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold uppercase tracking-wide', totalDraft > 0 ? 'bg-amber-100 text-amber-700' : 'bg-success/15 text-success')}>
                {totalDraft > 0 ? 'Есть черновики' : 'Опубликовано'}
              </span>
              <span className="text-[var(--a-text-secondary)]">
                Заполнено: <b className="text-[var(--a-text)]">{filledPct}%</b>
              </span>
              <span className="text-[var(--a-text-secondary)]">
                Сотрудников: <b className="text-[var(--a-text)]">{masters.length}</b>
              </span>
              <span className="text-[var(--a-text-secondary)]">
                Запланировано: <b className="text-[var(--a-text)]">{Math.round(totalHoursAll)} ч</b>
              </span>
              {overtimeCount > 0 && (
                <span className="flex items-center gap-1 text-danger">
                  <Icon name="warning" size={14} /> Переработок: {overtimeCount}
                </span>
              )}
            </div>
            {totalDraft > 0 && (
              <AButton variant="primary" onClick={publishAll}>
                Опубликовать ({totalDraft})
              </AButton>
            )}
          </div>

          <div className="mb-2 flex flex-wrap gap-3 text-xs text-[var(--a-text-muted)]">
            {(Object.keys(SHIFT_TYPE_LABELS) as ShiftType[]).map((t) => (
              <span key={t} className="flex items-center gap-1">
                <span className={cn('h-2.5 w-2.5 rounded-full', SHIFT_TYPE_COLORS[t].dot)} />
                {SHIFT_TYPE_LABELS[t]}
              </span>
            ))}
          </div>

          {selected.size > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--a-accent)]/30 bg-[var(--a-accent-light)] px-4 py-2.5 text-sm">
              <span className="font-medium text-[var(--a-text)]">{selected.size} сотрудник(ов) выбрано</span>
              <AButton onClick={() => setBulkModalOpen(true)}>Добавить смены</AButton>
              <AButton
                onClick={async () => {
                  if (!confirm(`Удалить все смены за период у ${selected.size} сотрудник(ов)?`)) return
                  await adminApi.bulkDeleteShifts(Array.from(selected), days)
                  pushToast('Смены удалены')
                  reloadSchedules()
                }}
              >
                Удалить смены в периоде
              </AButton>
              <AButton
                onClick={async () => {
                  const res = await adminApi.publishSchedule(Array.from(selected), from, to)
                  pushToast(res.count > 0 ? `Опубликовано: ${res.count}` : 'Нет черновиков')
                  reloadSchedules()
                }}
              >
                Опубликовать
              </AButton>
              <button onClick={() => setSelected(new Set())} className="ml-auto text-[var(--a-text-muted)] hover:text-[var(--a-text)]">
                Снять выделение
              </button>
            </div>
          )}

          {/* Desktop grid — dense spreadsheet: employees down, days across, sticky first column + header.
              Column widths are computed from the wrapper's actually-measured width (gridWidth,
              from useAvailableSize) rather than left to the browser's table auto-layout algorithm
              — that's what quietly left a narrow table stranded inside a wide empty bordered box.
              Growth priority when there's leftover space: day columns fill up to a comfortable cap
              first, then any further leftover goes to the employee column (also capped, so a name
              column never turns into empty-space-in-disguise); only once day columns are at their
              *floor* and still don't fit does the wrapper's own overflow-auto kick in as
              horizontal scroll — exactly the "scroll only when days genuinely don't fit" rule. */}
          {(() => {
            const CHECKBOX_COL = 32
            const EMPLOYEE_COL_BASE = 280
            const EMPLOYEE_COL_MAX = 400
            const dayMin = viewMode === 'month' ? 64 : 84
            const dayMax = viewMode === 'month' ? 80 : 130
            const availableForFlexible = Math.max(0, gridWidth - CHECKBOX_COL)
            const naiveDayWidth = days.length > 0 ? (availableForFlexible - EMPLOYEE_COL_BASE) / days.length : dayMin
            const perDayWidth = Math.min(dayMax, Math.max(dayMin, Math.floor(naiveDayWidth)))
            const daysTotalWidth = perDayWidth * days.length
            const employeeColWidth = Math.min(EMPLOYEE_COL_MAX, Math.max(EMPLOYEE_COL_BASE, availableForFlexible - daysTotalWidth))
            const tableMinWidth = CHECKBOX_COL + employeeColWidth + daysTotalWidth
            return (
              <div ref={gridRef} className="hidden overflow-auto rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] md:block" style={{ height: gridHeight }}>
                <table className="w-full border-collapse text-sm" style={{ minWidth: tableMinWidth }}>
              <thead>
                <tr className="border-b border-[var(--a-border)]">
                  <th className="sticky left-0 top-0 z-20 w-8 shrink-0 border-r border-[var(--a-border)] bg-[#FAFAFA] px-1.5 py-2.5">
                    <input
                      type="checkbox"
                      checked={selected.size > 0 && masters.every((m) => selected.has(m.id))}
                      onChange={(e) => setSelected(e.target.checked ? new Set(masters.map((m) => m.id)) : new Set())}
                    />
                  </th>
                  <th
                    style={{ width: employeeColWidth, minWidth: employeeColWidth }}
                    className="sticky left-8 top-0 z-20 shrink-0 border-r border-[var(--a-border)] bg-[#FAFAFA] px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]"
                  >
                    Сотрудник <span className="normal-case text-[var(--a-text-muted)]">· {masters.length}</span>
                  </th>
                  {days.map((day) => {
                    const weekday = fromIso(day).getDay()
                    const isWeekend = weekday === 0 || weekday === 6
                    const holiday = holidayByDate.get(day)
                    const isToday = day === today
                    return (
                      <th
                        key={day}
                        style={{ width: perDayWidth, minWidth: perDayWidth }}
                        title={holiday}
                        className={cn(
                          'sticky top-0 z-10 shrink-0 border-r border-[var(--a-border-light)] py-2 text-center last:border-r-0',
                          isToday ? 'bg-[var(--a-accent-light)]' : holiday ? 'bg-violet-50' : isWeekend ? 'bg-[#FAFAFA]' : 'bg-[var(--a-surface)]',
                        )}
                      >
                        <div className={cn('text-sm font-semibold', isToday ? 'text-[var(--a-accent)]' : holiday ? 'text-violet-600' : isWeekend ? 'text-[var(--a-text-muted)]' : 'text-[var(--a-text)]')}>
                          {fromIso(day).getDate()}
                        </div>
                        <div className={cn('text-[10px] uppercase', isToday ? 'text-[var(--a-accent)]' : 'text-[var(--a-text-muted)]')}>
                          {WEEKDAY_SHORT[weekday]}
                          {holiday && <Icon name="star" size={9} className="ml-0.5 inline" />}
                        </div>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {masters.map((m) => {
                  const rules = rulesByMaster?.[m.id] ?? []
                  const stats = statsByMaster.get(m.id)!
                  const loadPct = m.normHoursMonth > 0 ? Math.round((stats.totalHours / m.normHoursMonth) * 100) : null
                  const editable = canEditMaster(m)
                  return (
                    <tr key={m.id} className="border-b border-[var(--a-border-light)] last:border-b-0" style={{ height: 64 }}>
                      <td className="sticky left-0 z-10 w-8 shrink-0 border-r border-[var(--a-border)] bg-[var(--a-surface)] px-1.5">
                        <input
                          type="checkbox"
                          checked={selected.has(m.id)}
                          onChange={(e) =>
                            setSelected((prev) => {
                              const next = new Set(prev)
                              if (e.target.checked) next.add(m.id)
                              else next.delete(m.id)
                              return next
                            })
                          }
                        />
                      </td>
                      <td
                        style={{ width: employeeColWidth, minWidth: employeeColWidth }}
                        className="sticky left-8 z-10 shrink-0 border-r border-[var(--a-border)] bg-[var(--a-surface)] px-3 py-2"
                      >
                        <button onClick={() => setCardMaster(m)} className="flex w-full items-center gap-2.5 text-left hover:opacity-80">
                          <AAvatar label={m.fullName ?? m.username} size={32} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-[var(--a-text)]">{m.fullName ?? m.username}</span>
                            <span className="block truncate text-xs text-[var(--a-text-muted)]">{m.position || shopById.get(m.shopId ?? '')?.name || '—'}</span>
                            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--a-text-muted)]">
                              <span>{stats.shiftCount} смен</span>
                              <span>·</span>
                              <span>{stats.totalHours} ч</span>
                              {loadPct !== null && (
                                <span className="ml-auto h-1 w-10 overflow-hidden rounded-full bg-[var(--a-border-light)]">
                                  <span className={cn('block h-full', loadPct > 100 ? 'bg-danger' : 'bg-success')} style={{ width: `${Math.min(loadPct, 100)}%` }} />
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      </td>
                      {days.map((day) => {
                        const hours = hoursForDate(rules, day, fromIso(day).getDay())
                        const rule = ruleForDate(rules, day)
                        const type = rule?.shiftType ?? (hours ? 'work' : undefined)
                        const rest = hours ? restWarningHours(rules, day) : null
                        return (
                          <td
                            key={day}
                            onClick={() => editable && setEditingCell({ masterId: m.id, masterName: m.fullName ?? m.username, dateIso: day })}
                            onDragOver={(e) => rule && editable && e.preventDefault()}
                            onDrop={() => editable && handleDrop(m.id, day)}
                            title={editable ? 'Изменить этот день' : undefined}
                            className={cn(
                              'group shrink-0 border-r border-[var(--a-border-light)] p-1 text-center last:border-r-0',
                              day === today && 'bg-[var(--a-accent-light)]/40',
                              editable && 'cursor-pointer hover:bg-[#F5F6F8]',
                            )}
                          >
                            {type ? (
                              <div
                                draggable={editable && type !== 'day_off'}
                                onDragStart={() => setDragging({ masterId: m.id, fromDate: day })}
                                className={cn(
                                  'relative flex flex-col items-center justify-center rounded-lg py-1 text-[10px] font-medium leading-tight',
                                  SHIFT_TYPE_COLORS[type].bg,
                                  SHIFT_TYPE_COLORS[type].text,
                                  rule?.status === 'draft' && 'border border-dashed border-current opacity-70',
                                )}
                                style={{ minHeight: 40 }}
                              >
                                {hours ? (
                                  <>
                                    <span className="flex items-center gap-0.5">
                                      {hours.start}
                                      {rest !== null && (
                                        <span title={`Недостаточный интервал отдыха\nМежду сменами: ${Math.round(rest)} ч\nРекомендуемый интервал: ${DEFAULT_MIN_REST_HOURS} ч`}>
                                          <Icon name="warning" size={9} className="text-warning" />
                                        </span>
                                      )}
                                    </span>
                                    <span>{hours.end}</span>
                                  </>
                                ) : (
                                  <span>{SHIFT_TYPE_LABELS[type]}</span>
                                )}
                                {rule?.breakMinutes ? <Icon name="clock" size={8} className="absolute right-1 top-1 opacity-60" /> : null}
                                {rule?.status === 'draft' && <div className="text-[8px] opacity-70">черновик</div>}
                              </div>
                            ) : (
                              <span className="flex items-center justify-center text-[13px] text-[var(--a-text-muted)] opacity-0 group-hover:opacity-100" style={{ minHeight: 40 }}>
                                +
                              </span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
                </table>
              </div>
            )
          })()}

          {/* Mobile: a table can't reflow to a phone width, so each employee becomes its own
              card with a plain day-by-day list instead — same data, different shape. */}
          <div className="space-y-3 md:hidden">
            {masters.map((m) => {
              const rules = rulesByMaster?.[m.id] ?? []
              const stats = statsByMaster.get(m.id)!
              const editable = canEditMaster(m)
              return (
                <div key={m.id} className="rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-3">
                  <button onClick={() => setCardMaster(m)} className="flex w-full items-center gap-2.5 text-left">
                    <AAvatar label={m.fullName ?? m.username} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-[var(--a-text)]">{m.fullName ?? m.username}</span>
                      <span className="block truncate text-xs text-[var(--a-text-muted)]">{m.position || '—'}</span>
                    </span>
                    <span className="shrink-0 text-right text-xs text-[var(--a-text-muted)]">
                      <div>{stats.shiftCount} смен</div>
                      <div>{stats.totalHours} ч</div>
                    </span>
                  </button>
                  <div className="mt-2 divide-y divide-[var(--a-border-light)] border-t border-[var(--a-border-light)]">
                    {days.map((day) => {
                      const hours = hoursForDate(rules, day, fromIso(day).getDay())
                      const rule = ruleForDate(rules, day)
                      const type = rule?.shiftType ?? (hours ? 'work' : undefined)
                      const isToday = day === today
                      return (
                        <button
                          key={day}
                          disabled={!editable}
                          onClick={() => setEditingCell({ masterId: m.id, masterName: m.fullName ?? m.username, dateIso: day })}
                          className={cn('flex w-full items-center justify-between py-2 text-left text-sm', isToday && 'text-[var(--a-accent)]')}
                        >
                          <span className={cn(isToday ? 'font-semibold' : 'text-[var(--a-text-secondary)]')}>
                            {fromIso(day).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
                          </span>
                          {type ? (
                            <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', SHIFT_TYPE_COLORS[type].bg, SHIFT_TYPE_COLORS[type].text)}>
                              {hours ? `${hours.start}–${hours.end}` : SHIFT_TYPE_LABELS[type]}
                            </span>
                          ) : (
                            <span className="text-xs text-[var(--a-text-muted)]">{editable ? '+ Добавить' : '—'}</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </>
          )}
        </div>
      </div>

      {editingCell &&
        (() => {
          const rules = rulesByMaster?.[editingCell.masterId] ?? []
          const existing = ruleForDate(rules, editingCell.dateIso)
          return (
            <ShiftEditModal
              masterId={editingCell.masterId}
              masterName={editingCell.masterName}
              dateIso={editingCell.dateIso}
              existing={existing}
              otherDaysInView={days.filter((d) => d !== editingCell.dateIso)}
              defaults={defaults}
              onClose={() => setEditingCell(null)}
              onSaved={reloadSchedules}
            />
          )
        })()}

      {addShiftOpen && (
        <ShiftEditModal
          masters={masters}
          existing={undefined}
          otherDaysInView={days}
          defaults={defaults}
          onClose={() => setAddShiftOpen(false)}
          onSaved={reloadSchedules}
        />
      )}

      {bulkModalOpen && (
        <BulkAssignModal
          masters={masters}
          initialMasterIds={Array.from(selected)}
          viewFrom={from}
          viewTo={to}
          templates={templates ?? []}
          defaults={defaults}
          onClose={() => setBulkModalOpen(false)}
          onDone={() => {
            reloadSchedules()
            setSelected(new Set())
          }}
        />
      )}

      {templatesOpen && <TemplatesModal shopId={shopId ?? ''} onClose={() => setTemplatesOpen(false)} />}
      {holidaysOpen && <HolidaysModal shopId={shopId ?? ''} onClose={() => setHolidaysOpen(false)} />}
      {requestsOpen && <RequestsModal employees={allMasters} onClose={() => setRequestsOpen(false)} onResolved={reloadSchedules} />}
      {settingsOpen && <ScheduleSettingsModal onClose={() => setSettingsOpen(false)} />}
      {cardMaster && <EmployeeCardModal master={cardMaster} stats={statsByMaster.get(cardMaster.id) ?? computeStats([], days)} onClose={() => setCardMaster(null)} />}

      {sidebarOpen && (
        <Modal open onClose={() => setSidebarOpen(false)} title="Сотрудники и дата" size="sm">
          {sidebarContent}
        </Modal>
      )}

      {printOpen && (
        <Modal open onClose={() => setPrintOpen(false)} title="Печать графика" size="sm">
          <p className="text-sm text-graphite-600">
            Будет распечатан текущий вид: <b>{periodLabel(viewMode, days)}</b>, {masters.length} сотрудник(ов).
          </p>
          <p className="mt-2 text-xs text-graphite-400">Для книжной/альбомной ориентации используйте настройки печати браузера.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPrintOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={() => {
                setPrintOpen(false)
                setTimeout(() => window.print(), 50)
              }}
            >
              Печать / PDF
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
