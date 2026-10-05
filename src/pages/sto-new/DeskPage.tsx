import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import * as adminApi from '../../api/admin'
import type { AdminBooking, BookingStatus, Employee } from '../../api/admin'
import { Icon, type IconName } from '../../components/ui/Icon'
import { ACard, AButton } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { formatPrice } from '../../utils/format'
import { cn } from '../../utils/cn'
import { CreateBookingModal, worksInShop } from '../admin/AdminBookingsPage'
import { useShopSchedule } from './useShopSchedule'
import {
  ATTENTION_LABEL,
  PRIORITY_META,
  BASE,
  FLOW,
  SIDE,
  STATUS_META,
  StatusChip,
  EmptyState,
  LATE_AFTER_MIN,
  addDaysIso,
  attentionItems,
  clientOf,
  dayLabel,
  durationOf,
  hhmm,
  nowMin,
  telHref,
  toMin,
  todayIso,
  useDesk,
  useShopBookings,
  vehicleOf,
  type AttentionItem,
  type AttentionKind,
  type AttentionPriority,
} from './shared'

function greeting() {
  const h = new Date().getHours()
  if (h < 12) return 'Доброе утро'
  if (h < 18) return 'Добрый день'
  return 'Добрый вечер'
}

export default function DeskPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const { shops, shopId } = useAdminShopStore()
  const shop = shops.find((s) => s.id === shopId)
  const { refresh } = useDesk()
  const today = todayIso()
  // Today plus the next two weeks: "new" bookings made for later days still need confirming now.
  const { data, loading } = useShopBookings(shopId, today, addDaysIso(today, 14))
  const { data: employees } = useAsync(() => adminApi.getEmployees(), [])
  const masters = (employees ?? []).filter((e) => e.role === 'master' && worksInShop(e, shopId))
  const [creating, setCreating] = useState(false)
  const schedule = useShopSchedule(shopId, today, addDaysIso(today, 14), data)

  const all = data ?? []
  const todays = all.filter((b) => b.date === today).sort((a, b) => a.time.localeCompare(b.time))
  const items = attentionItems(all, { scheduleConflicts: schedule.conflictIds })
  const laterNew = all.filter((b) => b.status === 'pending' && b.date > addDaysIso(today, 1)).length
  const byPriority = (p: AttentionPriority) => items.filter((i) => i.priority === p)
  const count = (s: BookingStatus) => todays.filter((b) => b.status === s).length
  const listLink = (status?: string) => `${BASE}/bookings?view=list&date=${today}${status ? `&status=${status}` : ''}`

  const tiles: { key: string; label: string; value: number; dot: string; to: string; strong?: boolean }[] = [
    { key: 'pending', label: 'Ждут подтверждения', value: count('pending'), dot: STATUS_META.pending.dot, to: listLink('pending') },
    { key: 'confirmed', label: 'Подтверждены', value: count('confirmed'), dot: STATUS_META.confirmed.dot, to: listLink('confirmed') },
    { key: 'arrived', label: 'Пришли', value: count('arrived'), dot: STATUS_META.arrived.dot, to: listLink('arrived') },
    { key: 'in_progress', label: 'В работе', value: count('in_progress'), dot: STATUS_META.in_progress.dot, to: listLink('in_progress') },
    { key: 'completed', label: 'Завершены', value: count('completed'), dot: STATUS_META.completed.dot, to: listLink('completed') },
    { key: 'no_show', label: 'Не пришли', value: count('no_show'), dot: STATUS_META.no_show.dot, to: listLink('no_show') },
  ]

  return (
    <div className="mx-auto max-w-[1440px]">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-tight text-[var(--a-text)]">
            {greeting()}, {(admin?.fullName || admin?.username || '').split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm capitalize text-[var(--a-text-secondary)]">
            {new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}
            {shop && <span className="normal-case"> · {shop.name}</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to={`${BASE}/bookings`}>
            <AButton icon={<Icon name="calendar" size={16} />}>Календарь</AButton>
          </Link>
          <AButton variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => setCreating(true)}>
            Новая запись
          </AButton>
        </div>
      </div>

      {/* Today at a glance — each tile opens the matching filtered list. */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t) => {
          const body = (
            <>
              <span className="flex items-center gap-1.5 text-xs text-[var(--a-text-secondary)]">
                <span className={cn('h-2 w-2 rounded-full', t.dot)} />
                {t.label}
              </span>
              <span className={cn('mt-1.5 block text-[26px] font-semibold leading-none tabular-nums', t.strong && t.value > 0 ? 'text-[var(--a-accent)]' : 'text-[var(--a-text)]')}>
                {loading && !data ? '–' : t.value}
              </span>
            </>
          )
          const cls = cn(
            'block rounded-xl border bg-[var(--a-surface)] px-3.5 py-3 transition-colors hover:border-[var(--a-text-muted)]',
            t.strong && t.value > 0 ? 'border-[var(--a-accent)]/40' : 'border-[var(--a-border)]',
          )
          return t.to.startsWith('#') ? (
            <a key={t.key} href={t.to} className={cls}>{body}</a>
          ) : (
            <Link key={t.key} to={t.to} className={cls}>{body}</Link>
          )
        })}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <section id="attention">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-[var(--a-text)]">Требуют моего действия</h2>
            {items.length > 0 && <span className="text-xs text-[var(--a-text-muted)]">всего {items.length}</span>}
          </div>
          {/* What exactly needs attention, by kind — instead of one big alarming number. */}
          {items.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {/* One chip per kind, coloured by its most urgent case (e.g. «нет мастера» today = срочно). */}
              {(Object.keys(ATTENTION_LABEL) as AttentionKind[])
                .map((k) => ({ k, list: items.filter((i) => i.kind === k) }))
                .filter(({ list }) => list.length > 0)
                .map(({ k, list }) => {
                  const p = (['urgent', 'todo', 'control'] as AttentionPriority[]).find((x) => list.some((i) => i.priority === x))!
                  return (
                    <a
                      key={k}
                      href={`#prio-${p}`}
                      className="flex items-center gap-1.5 rounded-full border border-[var(--a-border)] bg-[var(--a-surface)] px-2.5 py-1 text-[13px] text-[var(--a-text)] hover:border-[var(--a-text-muted)]"
                    >
                      <span className={cn('h-2 w-2 rounded-full', PRIORITY_META[p].dot)} />
                      <b className="tabular-nums">{list.length}</b> {ATTENTION_LABEL[k]}
                    </a>
                  )
                })}
            </div>
          )}
          {loading && !data ? (
            <ACard className="p-8 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</ACard>
          ) : items.length === 0 && laterNew === 0 ? (
            <ACard>
              <EmptyState icon={<Icon name="checkCircle" size={32} />} title="Всё под контролем" hint="Опозданий, новых записей и записей без мастера нет. Страница обновляется сама раз в 30 секунд." />
            </ACard>
          ) : (
            <div className="space-y-4">
              {(['urgent', 'todo', 'control'] as AttentionPriority[]).map((p) => {
                const list = byPriority(p)
                const extra = p === 'todo' && laterNew > 0
                if (!list.length && !extra) return null
                return (
                  <div key={p} id={`prio-${p}`}>
                    <p className={cn('mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wide', PRIORITY_META[p].text)}>
                      <span className={cn('h-2 w-2 rounded-full', PRIORITY_META[p].dot)} />
                      {PRIORITY_META[p].title} · {list.length}
                    </p>
                    <div className="space-y-2">
                      {list.map((item) => (
                        <AttentionCard
                          key={`${item.kind}-${item.booking.id}`}
                          item={item}
                          masters={item.booking.date === today ? schedule.workingOn(today).length ? schedule.workingOn(today) : masters : schedule.workingOn(item.booking.date).length ? schedule.workingOn(item.booking.date) : masters}
                        />
                      ))}
                      {extra && (
                        <Link to={`${BASE}/new`} className="flex items-center justify-between rounded-xl border border-dashed border-[var(--a-border)] px-4 py-2.5 text-sm text-[var(--a-text-secondary)] hover:border-[var(--a-text-muted)] hover:text-[var(--a-text)]">
                          <span>
                            Ещё <b className="text-[var(--a-text)]">{laterNew}</b> новых записей на следующие дни
                          </span>
                          <span className="font-medium text-[var(--a-link)]">Подтвердить в «Новых записях» →</span>
                        </Link>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <aside className="space-y-5">
          <ArrivalsPanel bookings={todays} />
          <FlowPanel bookings={todays} />
        </aside>
      </div>

      <CreateBookingModal
        open={creating}
        onClose={() => setCreating(false)}
        shops={shops}
        defaultShopId={shopId}
        defaultDate={today}
        masters={(employees ?? []).filter((e) => e.role === 'master')}
        onCreated={() => {
          setCreating(false)
          refresh()
        }}
      />
    </div>
  )
}

// ---- attention cards ----

const KIND_META: Record<AttentionKind, { icon: IconName; title: string }> = {
  late: { icon: 'warning', title: 'Клиент не отмечен как пришедший' },
  arrived: { icon: 'car', title: 'Клиент пришёл и ждёт' },
  no_master: { icon: 'user', title: 'Нет назначенного мастера' },
  schedule: { icon: 'clock', title: 'Запись вне смены мастера' },
  new: { icon: 'bell', title: 'Новая запись' },
  unread: { icon: 'chat', title: 'Сообщение от клиента' },
  overrun: { icon: 'clock', title: 'Работа идёт дольше плана' },
}

function Btn({ children, onClick, primary, href, icon }: { children: ReactNode; onClick?: () => void; primary?: boolean; href?: string; icon?: IconName }) {
  const cls = cn(
    'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-colors',
    primary
      ? 'bg-[var(--a-accent)] text-white hover:bg-[var(--a-accent-hover)]'
      : 'border border-[var(--a-border)] bg-[var(--a-surface)] text-[var(--a-text)] hover:border-[var(--a-text-muted)]',
  )
  const inner = (
    <>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </>
  )
  return href ? (
    <a href={href} className={cls}>{inner}</a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>{inner}</button>
  )
}

function MasterSelect({ booking, masters, label = 'Назначить мастера…' }: { booking: AdminBooking; masters: Employee[]; label?: string }) {
  const { assignMaster } = useDesk()
  return (
    <select
      value=""
      onChange={(e) => e.target.value && assignMaster(booking, e.target.value)}
      className="h-8 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-2 text-[13px] text-[var(--a-text)] outline-none focus:border-[var(--a-text-muted)]"
    >
      <option value="">{label}</option>
      {masters
        .filter((m) => m.id !== booking.masterId)
        .map((m) => (
          <option key={m.id} value={m.id}>{m.fullName ?? m.username}</option>
        ))}
    </select>
  )
}

function MasterLink({ b }: { b: AdminBooking }) {
  const { openMaster } = useDesk()
  if (!b.masterId) return <span className="font-medium text-[#B42328]">мастер не назначен</span>
  return (
    <button onClick={() => openMaster(b.masterId!)} className="text-[var(--a-text)] underline decoration-[var(--a-border)] underline-offset-2 hover:decoration-current">
      {b.masterName}
    </button>
  )
}

// Neutral card: colour only on the small priority dot — the section header already says how urgent.
function AttentionCard({ item, masters }: { item: AttentionItem; masters: Employee[] }) {
  const { openBooking, setStatus } = useDesk()
  const b = item.booking
  const meta = KIND_META[item.kind]
  const vehicle = vehicleOf(b)
  const start = toMin(b.time)
  const lateBy = nowMin() - start

  let detail: ReactNode = null
  let actions: ReactNode = null
  switch (item.kind) {
    case 'new':
      actions = (
        <>
          <Btn primary icon="check" onClick={() => setStatus(b, 'confirmed')}>Подтвердить</Btn>
          {!b.masterId && masters.length > 0 && <MasterSelect booking={b} masters={masters} />}
          <Btn onClick={() => openBooking(b)}>Открыть</Btn>
        </>
      )
      break
    case 'late':
      detail = <span className="font-medium text-[#B42328]">Запись была на {b.time.slice(0, 5)} · опаздывает {lateBy} мин</span>
      actions = (
        <>
          <Btn icon="phone" href={telHref(b.contactPhone)}>Позвонить</Btn>
          <Btn icon="chat" onClick={() => openBooking(b)}>Написать</Btn>
          <Btn primary icon="check" onClick={() => setStatus(b, 'arrived')}>Пришёл</Btn>
          <Btn onClick={() => setStatus(b, 'no_show')}>Не пришёл</Btn>
          <Btn icon="calendar" onClick={() => openBooking(b)}>Перенести</Btn>
        </>
      )
      break
    case 'arrived':
      actions = b.masterId ? (
        <>
          <Btn primary icon="wrench" onClick={() => setStatus(b, 'in_progress')}>Передать мастеру</Btn>
          <Btn onClick={() => openBooking(b)}>Открыть запись</Btn>
        </>
      ) : (
        <>
          <MasterSelect booking={b} masters={masters} />
          <Btn onClick={() => openBooking(b)}>Открыть запись</Btn>
        </>
      )
      break
    case 'no_master':
      actions = (
        <>
          <MasterSelect booking={b} masters={masters} />
          <Btn onClick={() => openBooking(b)}>Открыть</Btn>
        </>
      )
      break
    case 'schedule':
      detail = <span>У мастера в это время нет смены в этом филиале — назначьте другого или перенесите запись.</span>
      actions = (
        <>
          <MasterSelect booking={b} masters={masters} label="Другой мастер…" />
          <Btn icon="calendar" onClick={() => openBooking(b)}>Перенести</Btn>
          <Btn icon="phone" href={telHref(b.contactPhone)}>Позвонить</Btn>
        </>
      )
      break
    case 'overrun':
      detail = <span>По плану до {hhmm(start + durationOf(b))}</span>
      actions = (
        <>
          <Btn primary icon="checkCircle" onClick={() => setStatus(b, 'completed')}>Завершить</Btn>
          <Btn onClick={() => openBooking(b)}>Открыть</Btn>
        </>
      )
      break
    case 'unread':
      detail = <span>Непрочитанных сообщений: {b.unreadCount}</span>
      actions = <Btn primary icon="chat" onClick={() => openBooking(b)}>Ответить</Btn>
      break
  }

  return (
    <ACard className="p-3.5">
      <div className="flex gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F6F8] text-[var(--a-text-secondary)]">
          <Icon name={meta.icon} size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn('h-2 w-2 rounded-full', PRIORITY_META[item.priority].dot)} />
            <span className="text-[13px] font-semibold text-[var(--a-text)]">{meta.title}</span>
            <span className="text-xs text-[var(--a-text-muted)]">· {STATUS_META[b.status].short.toLowerCase()}</span>
          </div>
          <p className="mt-1 truncate text-sm text-[var(--a-text)]">
            <button onClick={() => openBooking(b)} className="font-medium hover:underline">{clientOf(b)}</button>
            {vehicle && <span className="text-[var(--a-text-secondary)]"> · {vehicle}</span>}
            {b.contactPhone && <span className="text-[var(--a-text-secondary)]"> · {b.contactPhone}</span>}
          </p>
          <p className="mt-0.5 text-[13px] text-[var(--a-text-secondary)]">
            <span className="font-medium text-[var(--a-text)]">{dayLabel(b.date)} {b.time.slice(0, 5)}</span>
            {b.serviceTitle && <> · {b.serviceTitle}</>}
            {b.servicePriceFrom !== undefined && <> · от {formatPrice(b.servicePriceFrom)}</>} · <MasterLink b={b} />
          </p>
          {detail && <p className="mt-0.5 text-[13px] text-[var(--a-text-secondary)]">{detail}</p>}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">{actions}</div>
        </div>
      </div>
    </ACard>
  )
}

// ---- "кто должен приехать → кто приехал → кто не приехал" ----

function arrivalState(b: AdminBooking): { label: string; tone: string } {
  if (b.status === 'arrived') return { label: 'Пришёл', tone: 'text-[#1E7A45]' }
  if (b.status === 'in_progress') return { label: 'В работе', tone: 'text-[#5337C9]' }
  if (b.status === 'completed') return { label: 'Завершена', tone: 'text-[var(--a-text-secondary)]' }
  if (b.status === 'no_show') return { label: 'Не пришёл', tone: 'text-[#B42328]' }
  const late = nowMin() - toMin(b.time)
  if (late >= LATE_AFTER_MIN) return { label: `Опаздывает ${late} мин`, tone: 'text-[#B42328] font-semibold' }
  if (late >= 0) return { label: 'Время подошло', tone: 'text-[#A15C00]' }
  return { label: b.status === 'pending' ? 'Ожидается · не подтв.' : 'Ожидается', tone: 'text-[var(--a-text-secondary)]' }
}

function ArrivalsPanel({ bookings }: { bookings: AdminBooking[] }) {
  const { openBooking, setStatus } = useDesk()
  const visible = bookings.filter((b) => b.status !== 'cancelled')
  const expected = visible.filter((b) => b.status === 'pending' || b.status === 'confirmed').length
  const came = visible.filter((b) => ['arrived', 'in_progress', 'completed'].includes(b.status)).length
  const missed = visible.filter((b) => b.status === 'no_show').length

  return (
    <ACard className="overflow-hidden">
      <div className="border-b border-[var(--a-border-light)] px-4 py-3">
        <h2 className="text-[15px] font-semibold text-[var(--a-text)]">Клиенты сегодня</h2>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-[#F5F6F8] py-1.5">
            <div className="text-lg font-semibold tabular-nums text-[var(--a-text)]">{expected}</div>
            <div className="text-[11px] text-[var(--a-text-secondary)]">ожидаются</div>
          </div>
          <div className="rounded-lg bg-[#E8F7ED] py-1.5">
            <div className="text-lg font-semibold tabular-nums text-[#1E7A45]">{came}</div>
            <div className="text-[11px] text-[#1E7A45]">приехали</div>
          </div>
          <div className="rounded-lg bg-[#FDECEC] py-1.5">
            <div className="text-lg font-semibold tabular-nums text-[#B42328]">{missed}</div>
            <div className="text-[11px] text-[#B42328]">не приехали</div>
          </div>
        </div>
      </div>
      {visible.length === 0 ? (
        <EmptyState title="На сегодня записей нет" />
      ) : (
        <ul className="max-h-[520px] divide-y divide-[var(--a-border-light)] overflow-y-auto">
          {visible.map((b) => {
            const st = arrivalState(b)
            const waiting = b.status === 'pending' || b.status === 'confirmed'
            return (
              <li key={b.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-11 shrink-0 text-sm font-semibold tabular-nums text-[var(--a-text)]">{b.time.slice(0, 5)}</span>
                <button onClick={() => openBooking(b)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-medium text-[var(--a-text)]">{clientOf(b)}</span>
                  <span className={cn('block truncate text-xs', st.tone)}>
                    {st.label}
                    <span className="font-normal text-[var(--a-text-muted)]"> · {[vehicleOf(b), b.serviceTitle].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
                {waiting && (
                  <button
                    onClick={() => setStatus(b, 'arrived')}
                    title="Отметить, что клиент пришёл"
                    className="shrink-0 rounded-lg border border-[#35B86B]/40 px-2.5 py-1 text-xs font-medium text-[#1E7A45] hover:bg-[#E8F7ED]"
                  >
                    Пришёл
                  </button>
                )}
                {b.status === 'arrived' && b.masterId && (
                  <button onClick={() => setStatus(b, 'in_progress')} className="shrink-0 rounded-lg border border-[#7C5CFA]/40 px-2.5 py-1 text-xs font-medium text-[#5337C9] hover:bg-[#F0ECFF]">
                    В работу
                  </button>
                )}
                {b.status === 'in_progress' && (
                  <button onClick={() => setStatus(b, 'completed')} className="shrink-0 rounded-lg border border-[var(--a-border)] px-2.5 py-1 text-xs font-medium text-[var(--a-text)] hover:bg-[#F5F6F8]">
                    Завершить
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </ACard>
  )
}

function FlowPanel({ bookings }: { bookings: AdminBooking[] }) {
  const n = (s: BookingStatus) => bookings.filter((b) => b.status === s).length
  return (
    <ACard className="p-4">
      <h2 className="text-[15px] font-semibold text-[var(--a-text)]">Путь записи сегодня</h2>
      <ol className="mt-3 space-y-1">
        {FLOW.map((s, i) => (
          <li key={s}>
            <Link to={`${BASE}/bookings?view=list&date=${todayIso()}&status=${s}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-[#F5F6F8]">
              <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-white', STATUS_META[s].dot)}>{i + 1}</span>
              <span className="flex-1 text-sm text-[var(--a-text)]">{STATUS_META[s].label}</span>
              <span className="text-sm font-semibold tabular-nums text-[var(--a-text)]">{n(s)}</span>
            </Link>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex gap-2 border-t border-[var(--a-border-light)] pt-2.5">
        {SIDE.map((s) => (
          <Link key={s} to={`${BASE}/bookings?view=list&date=${todayIso()}&status=${s}`} className="flex flex-1 items-center justify-between rounded-lg px-2 py-1.5 hover:bg-[#F5F6F8]">
            <StatusChip status={s} />
            <span className="text-sm font-semibold tabular-nums text-[var(--a-text)]">{n(s)}</span>
          </Link>
        ))}
      </div>
    </ACard>
  )
}
