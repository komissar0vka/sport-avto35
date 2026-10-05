import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import * as adminApi from '../../api/admin'
import { getShops as getPublicShops } from '../../api/shops'
import type { Employee, ScheduleRule, ShiftType } from '../../api/admin'
import { Icon } from '../../components/ui/Icon'
import { ACard, AAvatar, AButton, ADropdown, ADropdownItem } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'
import { worksInShop } from '../admin/AdminBookingsPage'
import { HolidaysModal, RequestsModal } from '../admin/AdminScheduleOverviewPage'
import { BASE, useDesk, useShopBookings } from './shared'
import {
  TYPE_SHORT,
  TYPE_TINY,
  addDays,
  buildDays,
  dayHours,
  findConflicts,
  fromIso,
  longestStreak,
  monthDays,
  normFor,
  resolveDay,
  restShortfall,
  shortTime,
  startOfWeek,
  toIso,
  type BookingConflict,
  type ViewMode,
} from './scheduleLogic'
import { AffectedDialog, ConflictsDialog, NormDialog, PublishDialog, ShiftDialog, TemplatesDialog, type AffectedResult, type PublishCheck } from './ScheduleDialogs'

// sto. /testnewdesign "График": the branch's masters (home + multi-branch) × days, wired to the
// booking side — every change is checked against live client bookings, publishing is gated by a
// check list, and a "требует внимания" strip surfaces what to fix first.

const TYPE_STYLE: Record<ShiftType, string> = {
  work: 'bg-[#E8F7ED] text-[#1E7A45]',
  remote: 'bg-[#E6F4FB] text-[#0E6A94]',
  day_off: 'bg-[#F2F3F5] text-[#687386]',
  vacation: 'bg-[#E8F0FC] text-[#1D4F9E]',
  sick: 'bg-[#FFF0E5] text-[#B45309]',
  business_trip: 'bg-[#F3ECFF] text-[#6D28D9]',
  training: 'bg-[#F0ECFF] text-[#5337C9]',
  absence: 'bg-[#FDECEC] text-[#B42328]',
}
const TYPE_DOT: Record<ShiftType, string> = {
  work: 'bg-[#35B86B]',
  remote: 'bg-[#0EA5E9]',
  day_off: 'bg-[#A0A7B2]',
  vacation: 'bg-[#2367D1]',
  sick: 'bg-[#F97316]',
  business_trip: 'bg-[#8B5CF6]',
  training: 'bg-[#7C5CFA]',
  absence: 'bg-[#E5484D]',
}

// Column geometry per mode — the table is table-layout:fixed at 100% width with these floors, so
// it fills the screen when there's room and scrolls sideways (sticky name column + date row) when not.
const GEOMETRY: Record<ViewMode, { name: number; dayMin: number }> = {
  week: { name: 236, dayMin: 96 },
  '2weeks': { name: 220, dayMin: 64 },
  month: { name: 200, dayMin: 46 },
}
const CHECK_COL = 36
const WEEKDAY = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']

type Focus = { title: string; masterIds: Set<string>; cells?: Set<string> } | null

export default function SchedulePage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const { shops, shopId } = useAdminShopStore()
  const { version, refresh } = useDesk()
  const pushToast = useToastStore((s) => s.push)
  const [mode, setMode] = useState<ViewMode>('week')
  const [anchor, setAnchor] = useState(toIso(new Date()))
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [focus, setFocus] = useState<Focus>(null)
  const [editing, setEditing] = useState<{ master: Employee; date: string } | null>(null)
  const [affected, setAffected] = useState<AffectedResult | null>(null)
  const [publishCheck, setPublishCheck] = useState<PublishCheck | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [holidaysOpen, setHolidaysOpen] = useState(false)
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [normMaster, setNormMaster] = useState<Employee | null>(null)
  const [conflictsOpen, setConflictsOpen] = useState(false)
  const [params, setParams] = useSearchParams()
  // «Оставить как есть» on a stranded booking — remembered in this browser so it stops nagging.
  const [acked, setAcked] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('sto-acked-conflicts') || '[]'))
    } catch {
      return new Set()
    }
  })
  function acknowledge(id: string) {
    setAcked((prev) => {
      const next = new Set(prev).add(id)
      try {
        localStorage.setItem('sto-acked-conflicts', JSON.stringify([...next].slice(-500)))
      } catch {
        // not remembered in private mode
      }
      return next
    })
  }

  const today = toIso(new Date())
  const days = useMemo(() => buildDays(mode, anchor), [mode, anchor])
  const from = days[0]
  const to = days[days.length - 1]
  const month = useMemo(() => monthDays(anchor), [anchor])
  // One fetch covers both the visible period and the anchor's month (for the norm column).
  const rangeFrom = from < month[0] ? from : month[0]
  const rangeTo = to > month[month.length - 1] ? to : month[month.length - 1]

  const { data: employees } = useAsync(() => adminApi.getEmployees(), [version])
  // Site settings (min rest hours) are main-admin only; others fall back to the default 11 h,
  // the same value the server uses unless it was changed.
  const { data: settings } = useAsync(
    () => (admin?.role === 'admin' ? adminApi.getSiteSettings().catch(() => null) : Promise.resolve(null)),
    [admin?.role],
  )
  const { data: holidays } = useAsync(() => adminApi.getScheduleHolidays(shopId ?? undefined), [shopId])
  const minRest = settings?.scheduleMinRestHours ?? 11
  const shopMasters = useMemo(
    () => (employees ?? []).filter((e) => e.role === 'master' && worksInShop(e, shopId)),
    [employees, shopId],
  )
  const masterKey = shopMasters.map((m) => m.id).join(',')
  const { data: rulesByMaster, loading: rulesLoading, reload: reloadRules } = useAsync(
    () => adminApi.getScheduleRange(shopMasters.map((m) => m.id), rangeFrom, rangeTo),
    [masterKey, rangeFrom, rangeTo, version],
  )
  const { data: bookings } = useAsync(
    () => (shopId ? adminApi.getBookings({ from: from < today ? today : from, to: to < today ? today : to, shopId }) : Promise.resolve([])),
    [shopId, from, to, version],
  )
  const { data: todayBookings } = useShopBookings(shopId, today, today)
  const rules = (id: string): ScheduleRule[] => rulesByMaster?.[id] ?? []

  // Opened from a master card («Настроить график»): show just that master.
  const focusMasterId = params.get('master')
  useEffect(() => {
    if (!focusMasterId) return
    const m = shopMasters.find((x) => x.id === focusMasterId)
    if (m) setFocus({ title: m.fullName ?? m.username, masterIds: new Set([m.id]) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMasterId, shopMasters.length])
  // Names of every branch (a sto_admin's own shop list has only theirs, but their multi-branch
  // masters also work elsewhere) — from the public shops list.
  const { data: allShops } = useAsync(() => getPublicShops().catch(() => []), [])
  const shopName = (id?: string) => (allShops ?? shops).find((s) => s.id === id)?.name.replace('Спорт-авто на ', '') ?? shops.find((s) => s.id === id)?.name.replace('Спорт-авто на ', '') ?? '—'
  const canEdit = admin?.role === 'admin' || admin?.role === 'sto_admin'
  const holidayByDate = new Map((holidays ?? []).map((h) => [h.date, h.name]))

  // ---- "требует внимания" ----
  const analysis = useMemo(() => {
    const noSchedule: Employee[] = []
    const overtime: Employee[] = []
    const streaks: Employee[] = []
    const restCells = new Set<string>()
    const restMasters = new Set<string>()
    const draftCells = new Set<string>()
    const draftMasters = new Set<string>()
    const norms = new Map<string, ReturnType<typeof normFor>>()
    for (const m of shopMasters) {
      const r = rules(m.id)
      const norm = normFor(r, m, month)
      norms.set(m.id, norm)
      if (days.every((d) => !resolveDay(r, m, d).type)) noSchedule.push(m)
      if (norm.norm > 0 && norm.diff > 0) overtime.push(m)
      if (longestStreak(r, m, days.length >= 7 ? days : buildDays('week', anchor)) >= 7) streaks.push(m)
      for (const d of days) {
        const s = resolveDay(r, m, d)
        if (s.draft && (s.shopId ?? m.shopId) === shopId) {
          draftCells.add(`${m.id}|${d}`)
          draftMasters.add(m.id)
        }
        if (s.start && restShortfall(r, m, d, minRest) !== null) {
          restCells.add(`${m.id}|${d}`)
          restMasters.add(m.id)
        }
      }
    }
    const conflicts: BookingConflict[] = findConflicts(bookings ?? [], rulesByMaster ?? {}, shopMasters, false, shopName).filter((c) => !acked.has(c.booking.id))
    return { noSchedule, overtime, streaks, restCells, restMasters, draftCells, draftMasters, norms, conflicts }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopMasters, rulesByMaster, bookings, days, month, minRest, shopId, acked])

  const conflictCells = new Set(analysis.conflicts.map((c) => `${c.booking.masterId}|${c.booking.date}`))
  const visibleMasters = focus ? shopMasters.filter((m) => focus.masterIds.has(m.id)) : shopMasters
  const editableIds = shopMasters.filter(() => canEdit).map((m) => m.id)

  type AttentionRow = { key: string; count: number; label: string; tone: 'red' | 'amber'; onShow: () => void }
  const attentionAll: AttentionRow[] = [
    {
      key: 'conflicts',
      count: analysis.conflicts.length,
      label: 'записей вне смены мастера',
      tone: 'red',
      onShow: () => setConflictsOpen(true),
    },
    {
      key: 'none',
      count: analysis.noSchedule.length,
      label: 'сотрудников без графика',
      tone: 'amber',
      onShow: () => setFocus({ title: 'Сотрудники без графика', masterIds: new Set(analysis.noSchedule.map((m) => m.id)) }),
    },
    {
      key: 'drafts',
      count: analysis.draftCells.size,
      label: 'смен в черновике — клиенты их не видят',
      tone: 'amber',
      onShow: () => setFocus({ title: 'Черновики', masterIds: analysis.draftMasters, cells: analysis.draftCells }),
    },
    {
      key: 'rest',
      count: analysis.restCells.size,
      label: `смен без ${minRest} ч отдыха`,
      tone: 'amber',
      onShow: () => setFocus({ title: `Меньше ${minRest} ч отдыха между сменами`, masterIds: analysis.restMasters, cells: analysis.restCells }),
    },
    {
      key: 'overtime',
      count: analysis.overtime.length,
      label: 'сотрудников с переработкой за месяц',
      tone: 'amber',
      onShow: () => setFocus({ title: 'Переработка', masterIds: new Set(analysis.overtime.map((m) => m.id)) }),
    },
    {
      key: 'streak',
      count: analysis.streaks.length,
      label: 'работают 7 дней подряд без выходного',
      tone: 'amber',
      onShow: () => setFocus({ title: 'Без выходных 7+ дней', masterIds: new Set(analysis.streaks.map((m) => m.id)) }),
    },
  ]
  const attention = attentionAll.filter((a) => a.count > 0)

  // ---- actions ----

  function changePeriod(delta: number) {
    if (mode === 'month') {
      const d = fromIso(anchor)
      setAnchor(toIso(new Date(d.getFullYear(), d.getMonth() + delta, 1)))
    } else setAnchor(addDays(anchor, delta * (mode === 'week' ? 7 : 14)))
  }

  function openPublish(mode: 'check' | 'publish' = 'publish') {
    const drafts = analysis.draftCells.size
    if (mode === 'publish' && drafts === 0) {
      pushToast('Черновиков нет — всё уже опубликовано', 'info')
      return
    }
    // Checks run against the schedule *as it will be* once drafts go live.
    const planned = findConflicts(bookings ?? [], rulesByMaster ?? {}, shopMasters, true, shopName).filter((c) => !acked.has(c.booking.id))
    const names = (list: Employee[]) => list.map((m) => m.fullName ?? m.username)
    setPublishCheck({
      mode,
      offline: names(shopMasters.filter((m) => !m.onlineBookingEnabled)),
      drafts,
      conflicts: planned,
      emptyMasters: names(shopMasters.filter((m) => days.some((d) => !resolveDay(rules(m.id), m, d).type))),
      overtime: names(analysis.overtime),
      restIssues: names(shopMasters.filter((m) => analysis.restMasters.has(m.id))),
      streaks: names(analysis.streaks),
    })
  }

  async function publish() {
    setPublishing(true)
    try {
      const res = await adminApi.publishSchedule([...analysis.draftMasters], from, to)
      pushToast(`Опубликовано смен: ${res.count}`, 'success')
      setPublishCheck(null)
      refresh()
    } catch {
      pushToast('Не удалось опубликовать', 'error')
    } finally {
      setPublishing(false)
    }
  }

  // Copies the previous 7 days onto the shown week for the selected (or all) masters, as drafts —
  // then the administrator edits only the exceptions and publishes.
  async function copyPrevWeek() {
    const weekStart = startOfWeek(anchor)
    const ids = (selected.size ? [...selected] : editableIds).filter((id) => shopMasters.some((m) => m.id === id))
    if (!ids.length) return
    const label = `${fromIso(addDays(weekStart, -7)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} – ${fromIso(addDays(weekStart, -1)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`
    if (!confirm(`Скопировать неделю ${label} на текущую для ${ids.length} сотрудник(ов)?\nСмены текущей недели будут заменены черновиками.`)) return
    const prevRange = await adminApi.getScheduleRange(ids, addDays(weekStart, -7), addDays(weekStart, -1))
    // Group identical shifts so each group is one bulk call.
    const groups = new Map<string, adminApi.BulkAssignInput>()
    for (const id of ids) {
      const m = shopMasters.find((x) => x.id === id)!
      for (let i = 0; i < 7; i++) {
        const src = resolveDay(prevRange[id] ?? [], m, addDays(weekStart, i - 7))
        if (!src.type) continue
        const shop = src.shopId ?? m.shopId
        if (admin?.role === 'sto_admin' && shop !== shopId) continue
        const working = !!src.start
        const key = [id, src.type, src.start, src.end, src.breakMinutes, shop].join('|')
        const g = groups.get(key) ?? {
          masterIds: [id],
          dates: [],
          isDayOff: !working,
          shiftType: src.type,
          startTime: src.start,
          endTime: src.end,
          breakMinutes: src.breakMinutes,
          status: 'draft' as const,
          shopId: shop,
        }
        g.dates.push(addDays(weekStart, i))
        groups.set(key, g)
      }
    }
    let count = 0
    for (const g of groups.values()) count += (await adminApi.bulkAssignShifts(g)).count
    pushToast(count ? `Скопировано смен: ${count} (черновики) — проверьте и опубликуйте` : 'На прошлой неделе нечего копировать', count ? 'success' : 'info')
    refresh()
  }

  function exportCsv() {
    const rows = [['Сотрудник', 'Дата', 'Тип', 'Начало', 'Окончание', 'Перерыв, мин', 'Часов', 'Филиал', 'Статус']]
    for (const m of visibleMasters) {
      for (const d of days) {
        const s = resolveDay(rules(m.id), m, d)
        if (!s.type) continue
        rows.push([m.fullName ?? m.username, d, TYPE_SHORT[s.type], s.start ?? '', s.end ?? '', String(s.breakMinutes), String(dayHours(s)), shopName(s.shopId), s.draft ? 'черновик' : 'опубликовано'])
      }
    }
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(';')).join('\n')
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `grafik_${from}_${to}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const periodLabel =
    mode === 'month'
      ? fromIso(anchor).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
      : `${fromIso(from).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} – ${fromIso(to).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}`
  const geo = GEOMETRY[mode]
  const drafts = analysis.draftCells.size

  return (
    // Fixed-height column on desktop so the grid owns the remaining space via flex — no JS
    // measuring, so the height is right on first render in every mode.
    <div className="flex flex-col md:h-[calc(100dvh-96px)] lg:h-[calc(100dvh-56px)] print:h-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-[22px] font-semibold leading-tight text-[var(--a-text)]">График</h1>
          <p className="text-sm text-[var(--a-text-secondary)]">
            {shopName(shopId ?? undefined)} · мастеров в филиале: {shopMasters.length}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'week' && canEdit && (
            <AButton icon={<Icon name="copy" size={15} />} onClick={copyPrevWeek}>
              Скопировать прошлую неделю
            </AButton>
          )}
          <AButton icon={<Icon name="checkCircle" size={15} />} onClick={() => openPublish('check')}>
            Проверить график
          </AButton>
          {canEdit && (
            <AButton icon={<Icon name="grip" size={15} />} onClick={() => setTemplatesOpen(true)}>
              Шаблоны
            </AButton>
          )}
          <ADropdown
            width={240}
            trigger={({ toggle }) => (
              <button onClick={toggle} className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--a-border)] text-[var(--a-text-secondary)] hover:border-[var(--a-text-muted)]" aria-label="Ещё">
                <Icon name="moreVertical" size={16} />
              </button>
            )}
          >
            <ADropdownItem icon={<Icon name="bell" size={15} />} onClick={() => setRequestsOpen(true)}>Заявки на выходной / обмен</ADropdownItem>
            <ADropdownItem icon={<Icon name="star" size={15} />} onClick={() => setHolidaysOpen(true)}>Праздники</ADropdownItem>
            <ADropdownItem icon={<Icon name="download" size={15} />} onClick={exportCsv}>Экспорт CSV</ADropdownItem>
            <ADropdownItem icon={<Icon name="file" size={15} />} onClick={() => window.print()}>Печать / PDF</ADropdownItem>
          </ADropdown>
        </div>
      </div>

      {/* Period + publish */}
      <ACard className="mt-3 flex flex-wrap items-center gap-2 px-2.5 py-2 print:hidden">
        <button onClick={() => changePeriod(-1)} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]" aria-label="Назад">
          <Icon name="chevronLeft" size={17} />
        </button>
        <span className="min-w-[150px] text-center text-sm font-semibold capitalize text-[var(--a-text)]">{periodLabel}</span>
        <button onClick={() => changePeriod(1)} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]" aria-label="Вперёд">
          <Icon name="chevronRight" size={17} />
        </button>
        <AButton className="h-9" onClick={() => setAnchor(today)}>Сегодня</AButton>
        <input
          type="date"
          value={anchor}
          onChange={(e) => e.target.value && setAnchor(e.target.value)}
          className="h-9 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-2 text-[13px] text-[var(--a-text)]"
          aria-label="Перейти к дате"
        />
        <div className="flex rounded-lg border border-[var(--a-border)] p-0.5">
          {(
            [
              ['week', 'Неделя'],
              ['2weeks', '2 недели'],
              ['month', 'Месяц'],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              onClick={() => setMode(v)}
              className={cn('rounded-md px-3 py-1.5 text-[13px] font-medium', mode === v ? 'bg-[var(--a-text)] text-white' : 'text-[var(--a-text-secondary)] hover:text-[var(--a-text)]')}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', drafts ? 'bg-[#FFF4E0] text-[#A15C00]' : 'bg-[#E8F7ED] text-[#1E7A45]')}>
            {drafts ? `Черновиков: ${drafts}` : 'Всё опубликовано'}
          </span>
          {canEdit && drafts > 0 && (
            <AButton variant="primary" className="h-9" onClick={() => openPublish('publish')}>
              Опубликовать…
            </AButton>
          )}
        </div>
      </ACard>

      {/* Требует внимания */}
      {attention.length > 0 ? (
        <div className="mt-3 rounded-xl border border-[#F5A524]/40 bg-[#FFFBF2] px-3.5 py-2.5 print:hidden">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#A15C00]">
            <Icon name="warning" size={15} /> Требует внимания
          </p>
          <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1.5">
            {attention.map((a) => (
              <span key={a.key} className="flex items-center gap-2 text-sm text-[var(--a-text)]">
                <b className={cn('tabular-nums', a.tone === 'red' ? 'text-[#B42328]' : 'text-[#A15C00]')}>{a.count}</b>
                {a.label}
                <button onClick={a.onShow} className="text-[13px] font-medium text-[var(--a-link)] hover:underline">
                  {a.key === 'conflicts' ? 'Посмотреть записи' : 'Посмотреть'}
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : (
        !rulesLoading && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-[#1E7A45] print:hidden">
            <Icon name="checkCircle" size={15} /> Замечаний к графику нет
          </p>
        )
      )}

      {focus && (
        <div className="mt-2 flex items-center gap-2 rounded-lg bg-[var(--a-accent-light)] px-3 py-1.5 text-sm print:hidden">
          <span>
            Показано: <b>{focus.title}</b> · {visibleMasters.length} сотр.
          </span>
          <button
            onClick={() => {
              setFocus(null)
              if (focusMasterId) setParams({}, { replace: true })
            }}
            className="ml-auto text-[13px] font-medium text-[var(--a-link)] hover:underline"
          >
            Показать всех
          </button>
        </div>
      )}

      {selected.size > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-3 py-1.5 text-sm print:hidden">
          <span>Выбрано сотрудников: {selected.size}</span>
          {mode === 'week' && <AButton className="h-8" onClick={copyPrevWeek}>Скопировать им прошлую неделю</AButton>}
          <AButton className="h-8" onClick={() => setTemplatesOpen(true)}>Применить шаблон</AButton>
          <button onClick={() => setSelected(new Set())} className="ml-auto text-[13px] text-[var(--a-text-secondary)] hover:text-[var(--a-text)]">Снять выбор</button>
        </div>
      )}

      {/* Legend */}
      <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-[var(--a-text-muted)] print:hidden">
        {(Object.keys(TYPE_SHORT) as ShiftType[]).map((t) => (
          <span key={t} className="flex items-center gap-1">
            <span className={cn('h-2 w-2 rounded-full', TYPE_DOT[t])} />
            {TYPE_SHORT[t]}
          </span>
        ))}
        <span className="flex items-center gap-1"><span className="h-2.5 w-3.5 rounded-sm border border-dashed border-[var(--a-text-muted)]" />черновик</span>
        <span className="flex items-center gap-1"><Icon name="warning" size={11} className="text-[#E5484D]" />запись клиента вне смены</span>
      </div>

      {/* Grid (desktop / tablet) */}
      <div className="mt-2 hidden min-h-0 flex-1 overflow-auto rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] md:block print:block print:overflow-visible">
        {rulesLoading && !rulesByMaster ? (
          <p className="p-10 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</p>
        ) : visibleMasters.length === 0 ? (
          <p className="p-10 text-center text-sm text-[var(--a-text-muted)]">В этом филиале нет мастеров</p>
        ) : (
          <table className="w-full table-fixed border-separate border-spacing-0 text-sm" style={{ minWidth: CHECK_COL + geo.name + geo.dayMin * days.length }}>
            <colgroup>
              <col style={{ width: CHECK_COL }} />
              <col style={{ width: geo.name }} />
              {days.map((d) => (
                <col key={d} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-30 border-b border-r border-[var(--a-border)] bg-[#FAFAFB] print:hidden">
                  <input
                    type="checkbox"
                    aria-label="Выбрать всех"
                    checked={visibleMasters.length > 0 && visibleMasters.every((m) => selected.has(m.id))}
                    onChange={(e) => setSelected(e.target.checked ? new Set(visibleMasters.map((m) => m.id)) : new Set())}
                    className="h-4 w-4 accent-[var(--a-accent)]"
                  />
                </th>
                <th className="sticky top-0 z-30 border-b border-r border-[var(--a-border)] bg-[#FAFAFB] px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]" style={{ left: CHECK_COL }}>
                  Сотрудник
                </th>
                {days.map((d) => {
                  const wd = fromIso(d).getDay()
                  const holiday = holidayByDate.get(d)
                  const isToday = d === today
                  return (
                    <th
                      key={d}
                      title={holiday}
                      className={cn(
                        'sticky top-0 z-20 border-b border-r border-[var(--a-border-light)] px-0.5 py-1.5 text-center last:border-r-0',
                        isToday ? 'bg-[var(--a-accent-light)]' : holiday ? 'bg-[#F5F0FF]' : wd === 0 || wd === 6 ? 'bg-[#F5F6F8]' : 'bg-[#FAFAFB]',
                      )}
                    >
                      <div className={cn('text-[13px] font-semibold leading-tight', isToday ? 'text-[var(--a-accent)]' : wd === 0 || wd === 6 ? 'text-[var(--a-text-muted)]' : 'text-[var(--a-text)]')}>
                        {mode === 'week' ? fromIso(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '') : fromIso(d).getDate()}
                      </div>
                      <div className={cn('text-[10px] uppercase leading-tight', isToday ? 'text-[var(--a-accent)]' : 'text-[var(--a-text-muted)]')}>
                        {WEEKDAY[wd]}
                        {holiday && ' ★'}
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {visibleMasters.map((m) => (
                <MasterRow
                  key={m.id}
                  master={m}
                  rules={rules(m.id)}
                  days={days}
                  mode={mode}
                  today={today}
                  shopId={shopId}
                  shopName={shopName}
                  norm={analysis.norms.get(m.id)}
                  periodHours={days.reduce((h, d) => h + dayHours(resolveDay(rules(m.id), m, d)), 0)}
                  periodShifts={days.filter((d) => resolveDay(rules(m.id), m, d).start).length}
                  selected={selected.has(m.id)}
                  onSelect={(v) =>
                    setSelected((s) => {
                      const n = new Set(s)
                      if (v) n.add(m.id)
                      else n.delete(m.id)
                      return n
                    })
                  }
                  canEdit={canEdit}
                  isStoAdmin={admin?.role === 'sto_admin'}
                  restCells={analysis.restCells}
                  conflictCells={conflictCells}
                  focusCells={focus?.cells}
                  onCell={(d) => setEditing({ master: m, date: d })}
                  onNorm={() => setNormMaster(m)}
                  todayLoad={(todayBookings ?? []).filter((b) => b.masterId === m.id && b.status !== 'cancelled')}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Phone: one card per master */}
      <div className="mt-2 space-y-3 md:hidden">
        {visibleMasters.map((m) => (
          <ACard key={m.id} className="p-3">
            <div className="flex items-center gap-2.5">
              <AAvatar label={m.fullName ?? m.username} size={32} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.fullName ?? m.username}</span>
              <OnlineDot on={m.onlineBookingEnabled} />
            </div>
            <div className="mt-2 divide-y divide-[var(--a-border-light)]">
              {days.map((d) => {
                const s = resolveDay(rules(m.id), m, d)
                return (
                  <button key={d} disabled={!canEdit} onClick={() => setEditing({ master: m, date: d })} className="flex w-full items-center justify-between py-2 text-left text-sm">
                    <span className={cn(d === today ? 'font-semibold text-[var(--a-accent)]' : 'text-[var(--a-text-secondary)]')}>
                      {WEEKDAY[fromIso(d).getDay()]}, {fromIso(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
                    </span>
                    {s.type ? (
                      <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', TYPE_STYLE[s.type], s.draft && 'outline-dashed outline-1')}>
                        {s.start ? `${s.start}–${s.end}` : TYPE_SHORT[s.type]}
                        {s.shopId && s.shopId !== shopId ? ` · ${shopName(s.shopId)}` : ''}
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--a-text-muted)]">{canEdit ? '+ смена' : '—'}</span>
                    )}
                  </button>
                )
              })}
            </div>
          </ACard>
        ))}
      </div>

      {editing && shopId && (
        <ShiftDialog
          master={editing.master}
          dateIso={editing.date}
          rules={rules(editing.master.id)}
          bookings={bookings ?? []}
          shops={shops}
          shopId={shopId}
          onClose={() => setEditing(null)}
          onSaved={(res) => {
            setEditing(null)
            reloadRules()
            refresh()
            if (res) setAffected(res)
          }}
        />
      )}
      <AffectedDialog result={affected} onClose={() => setAffected(null)} />
      {conflictsOpen && (
        <ConflictsDialog
          conflicts={analysis.conflicts}
          mastersFor={(b) =>
            shopMasters.filter((m) => {
              const st = resolveDay(rules(m.id), m, b.date, false)
              return m.id !== b.masterId && !!st.start && (st.shopId ?? m.shopId) === b.shopId
            })
          }
          onAcknowledge={acknowledge}
          onClose={() => setConflictsOpen(false)}
        />
      )}
      <PublishDialog check={publishCheck} busy={publishing} onClose={() => setPublishCheck(null)} onPublish={publish} />
      {templatesOpen && shopId && (
        <TemplatesDialog
          masters={shopMasters}
          initialMasterIds={[...selected]}
          shopId={shopId}
          defaultFrom={mode === 'month' ? month[0] : startOfWeek(anchor)}
          onClose={() => setTemplatesOpen(false)}
          onApplied={() => {
            setTemplatesOpen(false)
            refresh()
          }}
        />
      )}
      <NormDialog
        master={normMaster}
        monthLabel={fromIso(anchor).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}
        norm={normMaster ? analysis.norms.get(normMaster.id) ?? null : null}
        days={normMaster ? month.map((d) => { const st = resolveDay(rules(normMaster.id), normMaster, d); return { date: d, hours: dayHours(st), type: st.type } }) : []}
        weeklyTemplateHref={normMaster ? `${BASE}/schedule/${normMaster.id}` : BASE}
        onEditSchedule={() => {
          if (normMaster) setFocus({ title: normMaster.fullName ?? normMaster.username, masterIds: new Set([normMaster.id]) })
          setMode('month')
          setNormMaster(null)
        }}
        onClose={() => setNormMaster(null)}
      />
      {holidaysOpen && shopId && <HolidaysModal shopId={shopId} onClose={() => setHolidaysOpen(false)} />}
      {requestsOpen && <RequestsModal employees={shopMasters} onClose={() => setRequestsOpen(false)} onResolved={refresh} />}
    </div>
  )
}

function OnlineDot({ on, compact }: { on: boolean; compact?: boolean }) {
  return (
    <span
      title={on ? 'Онлайн-запись включена — клиенты видят мастера на сайте' : 'Онлайн-запись выключена — клиенты не могут записаться к этому мастеру онлайн'}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full text-[10px] font-semibold',
        !compact && 'px-1.5 py-px',
        !compact && (on ? 'bg-[#E8F7ED] text-[#1E7A45]' : 'bg-[#FDECEC] text-[#B42328]'),
      )}
    >
      <span className={cn('rounded-full', compact ? 'h-2 w-2' : 'h-1.5 w-1.5', on ? 'bg-[#35B86B]' : 'bg-[#E5484D]')} />
      {!compact && (on ? 'онлайн' : 'офлайн')}
    </span>
  )
}

function MasterRow({
  master: m,
  rules,
  days,
  mode,
  today,
  shopId,
  shopName,
  norm,
  periodHours,
  periodShifts,
  selected,
  onSelect,
  canEdit,
  isStoAdmin,
  restCells,
  conflictCells,
  focusCells,
  onCell,
  onNorm,
  todayLoad,
}: {
  master: Employee
  rules: ScheduleRule[]
  days: string[]
  mode: ViewMode
  today: string
  shopId: string | null
  shopName: (id?: string) => string
  norm?: ReturnType<typeof normFor>
  periodHours: number
  periodShifts: number
  selected: boolean
  onSelect: (v: boolean) => void
  canEdit: boolean
  isStoAdmin: boolean
  restCells: Set<string>
  conflictCells: Set<string>
  focusCells?: Set<string>
  onCell: (date: string) => void
  onNorm: () => void
  todayLoad: adminApi.AdminBooking[]
}) {
  const { openMaster } = useDesk()
  const now = resolveDay(rules, m, today)
  const bookedHours = Math.round(todayLoad.reduce((h, b) => h + (b.serviceDurationMinutes || 60) / 60, 0) * 10) / 10
  const unread = todayLoad.reduce((n, b) => n + b.unreadCount, 0)
  const todayLine = !now.type
    ? { text: 'Сегодня нет смены', tone: 'text-[var(--a-text-muted)]', dot: 'bg-[#C9CED6]' }
    : now.start
      ? now.shopId && now.shopId !== shopId
        ? { text: `Сегодня в «${shopName(now.shopId)}»`, tone: 'text-[#1D4F9E]', dot: 'bg-[#2367D1]' }
        : { text: `Работает сегодня ${shortTime(now.start)}–${shortTime(now.end!)}`, tone: 'text-[#1E7A45]', dot: 'bg-[#35B86B]' }
      : { text: TYPE_SHORT[now.type], tone: now.type === 'day_off' ? 'text-[var(--a-text-secondary)]' : 'text-[#A15C00]', dot: now.type === 'day_off' ? 'bg-[#A0A7B2]' : 'bg-[#F5A524]' }
  const hasNorm = !!norm && norm.norm > 0
  const rowH = mode === 'week' ? 88 : 62

  return (
    <tr style={{ height: rowH }}>
      <td className="sticky left-0 z-10 border-b border-r border-[var(--a-border)] bg-[var(--a-surface)] text-center print:hidden">
        <input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} className="h-4 w-4 accent-[var(--a-accent)]" aria-label={`Выбрать ${m.fullName ?? m.username}`} />
      </td>
      <td className="sticky z-10 border-b border-r border-[var(--a-border)] bg-[var(--a-surface)] px-2.5 py-1.5" style={{ left: CHECK_COL }}>
        <div className="flex items-center gap-1.5">
          <button onClick={() => openMaster(m.id)} className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold text-[var(--a-text)] hover:underline" title="Карточка мастера">
            {m.fullName ?? m.username}
          </button>
          <OnlineDot on={m.onlineBookingEnabled} compact={mode !== 'week'} />
        </div>
        <div className={cn('mt-0.5 flex items-center gap-1 truncate text-[11px]', todayLine.tone)}>
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', todayLine.dot)} />
          {todayLine.text}
        </div>
        {mode === 'week' && (todayLoad.length > 0 || unread > 0) && (
          <div className="mt-0.5 flex gap-2 truncate text-[11px] text-[var(--a-text-secondary)]">
            <span>📅 {todayLoad.length} зап.</span>
            <span>⏱ {bookedHours} ч</span>
            {unread > 0 && <span className="font-semibold text-[var(--a-accent)]">💬 {unread}</span>}
          </div>
        )}
        <button onClick={onNorm} className="mt-0.5 flex w-full items-center gap-1.5 text-left text-[11px] text-[var(--a-text-muted)] hover:text-[var(--a-text)]" title="Норма часов за месяц — подробнее">
          <span className="tabular-nums">
            {periodShifts} смен · {Math.round(periodHours)} ч
          </span>
          {hasNorm ? (
            <span className={cn('rounded px-1 font-semibold tabular-nums', norm!.diff > 0 ? 'bg-[#FDECEC] text-[#B42328]' : norm!.diff < 0 ? 'bg-[#FFF4E0] text-[#A15C00]' : 'bg-[#E8F7ED] text-[#1E7A45]')}>
              {norm!.diff > 0 ? `+${norm!.diff}` : norm!.diff < 0 ? `−${Math.abs(norm!.diff)}` : '±0'} ч к норме
            </span>
          ) : (
            <span className="underline decoration-dotted">норма?</span>
          )}
        </button>
      </td>
      {days.map((d) => {
        const s = resolveDay(rules, m, d)
        const key = `${m.id}|${d}`
        const otherShop = !!s.type && !!s.shopId && s.shopId !== shopId
        const editable = canEdit && !(isStoAdmin && otherShop)
        const dim = focusCells && !focusCells.has(key)
        return (
          <td
            key={d}
            onClick={() => editable && onCell(d)}
            title={otherShop ? `Работает в филиале «${shopName(s.shopId)}»` : s.rule?.comment}
            className={cn(
              'group border-b border-r border-[var(--a-border-light)] p-1 align-middle last:border-r-0',
              d === today && 'bg-[var(--a-accent-light)]/30',
              editable && 'cursor-pointer hover:bg-[#F5F6F8]',
              dim && 'opacity-35',
            )}
          >
            {s.type ? (
              <div
                className={cn(
                  'relative flex h-full min-h-[40px] flex-col items-center justify-center rounded-md px-0.5 text-center leading-tight',
                  otherShop ? 'bg-[#F2F3F5] text-[var(--a-text-muted)]' : TYPE_STYLE[s.type],
                  s.draft && 'border border-dashed border-current',
                  focusCells?.has(key) && 'ring-2 ring-[var(--a-accent)]',
                )}
              >
                {s.start ? (
                  mode === 'week' ? (
                    <>
                      <span className="text-[13px] font-semibold tabular-nums">
                        {s.start}–{s.end}
                      </span>
                      <span className="text-[10px] opacity-80">
                        {otherShop ? shopName(s.shopId) : s.draft ? 'черновик' : s.type === 'remote' ? 'удалённо' : s.breakMinutes ? `перерыв ${s.breakMinutes} мин` : s.fromTemplate ? 'по шаблону' : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className={cn('font-semibold tabular-nums', mode === 'month' ? 'text-[11px]' : 'text-[12px]')}>
                        {shortTime(s.start)}–{shortTime(s.end!)}
                      </span>
                      {otherShop && <span className="max-w-full truncate text-[9px]">{shopName(s.shopId).slice(0, 5)}</span>}
                    </>
                  )
                ) : (
                  <span className={cn('font-medium', mode === 'month' ? 'text-[10px]' : 'text-[12px]')}>{mode === 'week' ? TYPE_SHORT[s.type] : TYPE_TINY[s.type]}</span>
                )}
                {restCells.has(key) && (
                  <span className="absolute left-0.5 top-0.5 text-[#D98E04]" title="Меньше нормы отдыха после предыдущей смены">
                    <Icon name="clock" size={10} />
                  </span>
                )}
                {conflictCells.has(key) && (
                  <span className="absolute right-0.5 top-0.5 text-[#E5484D]" title="Есть запись клиента вне этой смены">
                    <Icon name="warning" size={11} />
                  </span>
                )}
              </div>
            ) : (
              <div className={cn('flex min-h-[40px] items-center justify-center rounded-md text-[var(--a-text-muted)]', conflictCells.has(key) && 'bg-[#FDECEC]')}>
                {conflictCells.has(key) ? (
                  <Icon name="warning" size={13} className="text-[#E5484D]" />
                ) : (
                  <span className="opacity-0 group-hover:opacity-100">+</span>
                )}
              </div>
            )}
          </td>
        )
      })}
    </tr>
  )
}
