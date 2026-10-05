import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import * as adminApi from '../../api/admin'
import type { AdminBooking, BookingStatus, Employee } from '../../api/admin'
import * as deskApi from '../../api/stoDesk'
import { Icon } from '../../components/ui/Icon'
import { ACard, AButton, ADropdown } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { formatPrice } from '../../utils/format'
import { cn } from '../../utils/cn'
import AdminBookingsPage, { worksInShop } from '../admin/AdminBookingsPage'
import { useShopSchedule } from './useShopSchedule'
import {
  ATTENTION_LABEL,
  PRIORITY_META,
  attentionItems,
  FLOW,
  SIDE,
  STATUS_META,
  StatusChip,
  EmptyState,
  LATE_AFTER_MIN,
  addDaysIso,
  clientOf,
  dayLabel,
  nowMin,
  toMin,
  todayIso,
  useDesk,
  useShopBookings,
  vehicleOf,
} from './shared'

type View = 'calendar' | 'list'

const selectCls =
  'h-9 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-2.5 pr-7 text-[13px] text-[var(--a-text)] outline-none focus:border-[var(--a-text-muted)]'

export default function RecordsPage() {
  const [params, setParams] = useSearchParams()
  const { shopId } = useAdminShopStore()
  const view: View = params.get('view') === 'list' ? 'list' : 'calendar'
  const date = params.get('date') || todayIso()
  const status = (params.get('status') || '') as BookingStatus | ''
  const masterId = params.get('master') || ''
  const serviceId = params.get('service') || ''
  // «Требуют действия»: new, unconfirmed, no master, late, outside the master's shift, overrun.
  const need = params.get('need') === '1'
  const mastersMode = (params.get('masters') || 'all') as 'all' | 'working' | 'picked'

  function set(patch: Record<string, string>) {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }

  const { data: dayData } = useShopBookings(shopId, date, date)
  const { data: employees } = useAsync(() => adminApi.getEmployees(), [])
  const { data: services } = useAsync(() => deskApi.getServices(), [])
  const masters = (employees ?? []).filter((e) => e.role === 'master' && worksInShop(e, shopId))
  const day = dayData ?? []
  const schedule = useShopSchedule(shopId, date, date, dayData)
  const attention = useMemo(
    () => attentionItems(day, { today: todayIso(), scheduleConflicts: schedule.conflictIds, allDatesNew: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayData, schedule.conflictIds],
  )
  const needIds = useMemo(() => new Set(attention.map((a) => a.booking.id)), [attention])
  const kindsById = useMemo(() => {
    const m = new Map<string, typeof attention>()
    for (const a of attention) m.set(a.booking.id, [...(m.get(a.booking.id) ?? []), a])
    return m
  }, [attention])

  // «Мои мастера»: remembered per branch in this browser.
  const pickKey = `sto-picked-masters-${shopId}`
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => {
    try {
      setPicked(JSON.parse(localStorage.getItem(pickKey) || '[]'))
    } catch {
      setPicked([])
    }
  }, [pickKey])
  function togglePicked(id: string) {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]
    setPicked(next)
    try {
      localStorage.setItem(pickKey, JSON.stringify(next))
    } catch {
      // private mode — selection just isn't remembered
    }
  }
  const workingIds = schedule.workingOn(date).map((m) => m.id)
  const visibleMasterIds =
    mastersMode === 'working' ? workingIds : mastersMode === 'picked' ? masters.filter((m) => picked.includes(m.id)).map((m) => m.id) : undefined
  const n = (s: BookingStatus) => day.filter((b) => b.status === s).length
  const active = day.filter((b) => b.status !== 'cancelled').length

  const { openMaster } = useDesk()
  const chips: { label: string; value: string; count: number; dot?: string }[] = [
    { label: dayLabel(date), value: '', count: active },
    { label: 'Новые', value: 'pending', count: n('pending'), dot: STATUS_META.pending.dot },
    { label: 'Подтверждены', value: 'confirmed', count: n('confirmed'), dot: STATUS_META.confirmed.dot },
    { label: 'Пришли', value: 'arrived', count: n('arrived'), dot: STATUS_META.arrived.dot },
    { label: 'В работе', value: 'in_progress', count: n('in_progress'), dot: STATUS_META.in_progress.dot },
    { label: 'Не пришли', value: 'no_show', count: n('no_show'), dot: STATUS_META.no_show.dot },
  ]

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold text-[var(--a-text)]">Записи</h1>
        <div className="flex rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] p-0.5">
          {(
            [
              ['calendar', 'Календарь', 'calendar'],
              ['list', 'Список', 'list'],
            ] as const
          ).map(([v, label, icon]) => (
            <button
              key={v}
              onClick={() => set({ view: v === 'calendar' ? '' : v })}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium',
                view === v ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:text-[var(--a-text)]',
              )}
            >
              <Icon name={icon} size={15} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Filter bar */}
      <ACard className="mb-3 flex flex-wrap items-center gap-2 p-2.5">
        <div className="flex items-center gap-1">
          <button onClick={() => set({ date: addDaysIso(date, -1) })} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]" aria-label="Предыдущий день">
            <Icon name="chevronLeft" size={16} />
          </button>
          <input type="date" value={date} onChange={(e) => set({ date: e.target.value })} className={cn(selectCls, 'pr-2.5')} />
          <button onClick={() => set({ date: addDaysIso(date, 1) })} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]" aria-label="Следующий день">
            <Icon name="chevronRight" size={16} />
          </button>
          {date !== todayIso() && (
            <button onClick={() => set({ date: '' })} className="h-9 rounded-lg px-2.5 text-[13px] font-medium text-[var(--a-link)] hover:bg-[#F5F6F8]">
              Сегодня
            </button>
          )}
        </div>
        <span className="hidden h-6 w-px bg-[var(--a-border)] sm:block" />
        <div className="flex items-center rounded-lg border border-[var(--a-border)] p-0.5">
          {(
            [
              ['all', 'Все мастера'],
              ['working', `Работают (${workingIds.length})`],
              ['picked', 'Выбранные'],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              onClick={() => set({ masters: v === 'all' ? '' : v, master: '' })}
              className={cn('rounded-md px-2.5 py-1 text-[13px] font-medium', mastersMode === v ? 'bg-[var(--a-text)] text-white' : 'text-[var(--a-text-secondary)] hover:text-[var(--a-text)]')}
            >
              {l}
            </button>
          ))}
          <ADropdown
            width={240}
            trigger={({ toggle }) => (
              <button onClick={toggle} className="ml-0.5 rounded-md px-1.5 py-1 text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]" aria-label="Выбрать мастеров" title="Выбрать мастеров">
                <Icon name="chevronDown" size={14} />
              </button>
            )}
          >
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Мои мастера</p>
            {masters.map((m) => (
              <label key={m.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-[#F5F6F8]">
                <input
                  type="checkbox"
                  checked={picked.includes(m.id)}
                  onChange={() => {
                    togglePicked(m.id)
                    if (mastersMode !== 'picked') set({ masters: 'picked', master: '' })
                  }}
                  className="h-4 w-4 accent-[var(--a-accent)]"
                />
                <span className="flex-1 truncate">{m.fullName ?? m.username}</span>
                {workingIds.includes(m.id) && <span className="h-1.5 w-1.5 rounded-full bg-[#35B86B]" title="Работает в этот день" />}
              </label>
            ))}
          </ADropdown>
        </div>
        <select
          value={need ? 'need' : status}
          onChange={(e) => (e.target.value === 'need' ? set({ need: '1', status: '' }) : set({ status: e.target.value, need: '' }))}
          className={selectCls}
        >
          <option value="">Статус: все</option>
          <option value="need">⚠ Требуют действия</option>
          {[...FLOW, ...SIDE].map((s) => (
            <option key={s} value={s}>{STATUS_META[s].short}</option>
          ))}
        </select>
        <select value={serviceId} onChange={(e) => set({ service: e.target.value })} className={selectCls}>
          <option value="">Услуга: все</option>
          {(services ?? []).map((s) => (
            <option key={s.id} value={s.id}>{s.title}</option>
          ))}
        </select>
        {(masterId || status || serviceId || need || mastersMode !== 'all') && (
          <button onClick={() => set({ master: '', status: '', service: '', need: '', masters: '' })} className="h-9 rounded-lg px-2.5 text-[13px] text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]">
            Сбросить
          </button>
        )}
      </ACard>

      {/* Quick filters */}
      <div className="mb-4 flex flex-wrap gap-1.5">
        <button
          onClick={() => set({ need: need ? '' : '1', status: '' })}
          className={cn(
            'flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold transition-colors',
            need ? 'border-[#E5484D] bg-[#E5484D] text-white' : 'border-[#E5484D]/40 bg-[var(--a-surface)] text-[#B42328] hover:border-[#E5484D]',
          )}
        >
          <Icon name="warning" size={13} />
          Требуют действия
          <span className={cn('tabular-nums', need ? 'text-white/80' : '')}>{needIds.size}</span>
        </button>
        {chips.map((c) => (
          <button
            key={c.value || 'all'}
            onClick={() => set({ status: c.value, need: '' })}
            className={cn(
              'flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition-colors',
              !need && status === c.value ? 'border-[var(--a-text)] bg-[var(--a-text)] text-white' : 'border-[var(--a-border)] bg-[var(--a-surface)] text-[var(--a-text)] hover:border-[var(--a-text-muted)]',
            )}
          >
            {c.dot && <span className={cn('h-1.5 w-1.5 rounded-full', c.dot)} />}
            {c.label}
            <span className={cn('tabular-nums', !need && status === c.value ? 'text-white/70' : 'text-[var(--a-text-muted)]')}>{c.count}</span>
          </button>
        ))}
      </div>

      {view === 'calendar' ? (
        <AdminBookingsPage
          hideDateNav
          rich
          onMasterClick={openMaster}
          selectedDate={date}
          onSelectedDateChange={(iso) => set({ date: iso === todayIso() ? '' : iso })}
          filter={{
            masterId: masterId || undefined,
            masterIds: visibleMasterIds,
            statuses: status ? [status] : undefined,
            serviceId: serviceId || undefined,
            bookingIds: need ? needIds : undefined,
          }}
        />
      ) : (
        <ListView
          bookings={day.filter(
            (b) =>
              (!status || b.status === status) &&
              (!masterId || b.masterId === masterId) &&
              (!visibleMasterIds || !b.masterId || visibleMasterIds.includes(b.masterId)) &&
              (!serviceId || b.serviceId === serviceId) &&
              (!need || needIds.has(b.id)),
          )}
          masters={masters}
          isToday={date === todayIso()}
          reasons={kindsById}
        />
      )}
    </div>
  )
}

function NextAction({ b, masters, isToday }: { b: AdminBooking; masters: Employee[]; isToday: boolean }) {
  const { setStatus, assignMaster } = useDesk()
  const btn = 'inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium'
  const primary = cn(btn, 'bg-[var(--a-accent)] text-white hover:bg-[var(--a-accent-hover)]')
  const outline = cn(btn, 'border border-[var(--a-border)] text-[var(--a-text)] hover:border-[var(--a-text-muted)]')
  switch (b.status) {
    case 'pending':
      return <button className={primary} onClick={() => setStatus(b, 'confirmed')}>Подтвердить</button>
    case 'confirmed':
      if (!isToday) return <span className="text-[var(--a-text-muted)]">—</span>
      return (
        <span className="flex gap-1">
          <button className={primary} onClick={() => setStatus(b, 'arrived')}>Пришёл</button>
          {nowMin() >= toMin(b.time) + LATE_AFTER_MIN && (
            <button className={outline} onClick={() => setStatus(b, 'no_show')}>Не пришёл</button>
          )}
        </span>
      )
    case 'arrived':
      return b.masterId ? (
        <button className={primary} onClick={() => setStatus(b, 'in_progress')}>Передать мастеру</button>
      ) : (
        <select value="" onChange={(e) => e.target.value && assignMaster(b, e.target.value)} className="h-8 rounded-lg border border-[var(--a-border)] px-2 text-[13px]">
          <option value="">Назначить мастера…</option>
          {masters.map((m) => (
            <option key={m.id} value={m.id}>{m.fullName ?? m.username}</option>
          ))}
        </select>
      )
    case 'in_progress':
      return <button className={outline} onClick={() => setStatus(b, 'completed')}>Завершить</button>
    default:
      return <span className="text-[var(--a-text-muted)]">—</span>
  }
}

function ListView({
  bookings,
  masters,
  isToday,
  reasons,
}: {
  bookings: AdminBooking[]
  masters: Employee[]
  isToday: boolean
  reasons: Map<string, ReturnType<typeof attentionItems>>
}) {
  const { openBooking, openMaster } = useDesk()
  const sorted = [...bookings].sort((a, b) => a.time.localeCompare(b.time))
  if (sorted.length === 0) {
    return (
      <ACard>
        <EmptyState icon={<Icon name="calendar" size={30} />} title="Записей нет" hint="Попробуйте другой день или сбросьте фильтры." />
      </ACard>
    )
  }
  return (
    <ACard className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="border-b border-[var(--a-border)] text-left text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">
            <th className="px-4 py-2.5">Время</th>
            <th className="px-3 py-2.5">Клиент</th>
            <th className="px-3 py-2.5">Авто · услуга</th>
            <th className="px-3 py-2.5">Мастер</th>
            <th className="px-3 py-2.5">Статус</th>
            <th className="px-4 py-2.5 text-right">Действие</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--a-border-light)]">
          {sorted.map((b) => (
            <tr key={b.id} className="hover:bg-[#FAFAFB]">
              <td className="px-4 py-2.5 font-semibold tabular-nums text-[var(--a-text)]">{b.time.slice(0, 5)}</td>
              <td className="px-3 py-2.5">
                <button onClick={() => openBooking(b)} className="text-left font-medium text-[var(--a-text)] hover:underline">
                  {clientOf(b)}
                </button>
                <div className="text-xs text-[var(--a-text-muted)]">{b.contactPhone}</div>
              </td>
              <td className="px-3 py-2.5 text-[var(--a-text-secondary)]">
                <div className="text-[var(--a-text)]">{vehicleOf(b) ?? '—'}</div>
                <div className="text-xs">
                  {b.serviceTitle}
                  {b.servicePriceFrom !== undefined && ` · от ${formatPrice(b.servicePriceFrom)}`}
                </div>
              </td>
              <td className="px-3 py-2.5 text-[var(--a-text-secondary)]">
                {b.masterId ? (
                  <button onClick={() => openMaster(b.masterId!)} className="hover:text-[var(--a-text)] hover:underline">{b.masterName}</button>
                ) : (
                  <span className="text-[#B42328]">не назначен</span>
                )}
              </td>
              <td className="px-3 py-2.5">
                <StatusChip status={b.status} />
                {(reasons.get(b.id) ?? []).map((r) => (
                  <div key={r.kind} className={cn('mt-0.5 flex items-center gap-1 text-[11px]', PRIORITY_META[r.priority].text)}>
                    <span className={cn('h-1.5 w-1.5 rounded-full', PRIORITY_META[r.priority].dot)} />
                    {ATTENTION_LABEL[r.kind]}
                  </div>
                ))}
                {b.unreadCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-[var(--a-accent)] px-1.5 text-[11px] font-semibold text-white">{b.unreadCount}</span>
                )}
              </td>
              <td className="px-4 py-2.5 text-right">
                <div className="flex items-center justify-end gap-1">
                  <NextAction b={b} masters={masters} isToday={isToday} />
                  <AButton variant="ghost" className="h-8 px-2" onClick={() => openBooking(b)} title="Открыть запись">
                    <Icon name="chevronRight" size={16} />
                  </AButton>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ACard>
  )
}
