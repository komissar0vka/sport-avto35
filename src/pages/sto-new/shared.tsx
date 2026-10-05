import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import * as adminApi from '../../api/admin'
import type { AdminBooking, BookingStatus } from '../../api/admin'
import { Modal } from '../../components/ui/Modal'
import { AButton } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useToastStore } from '../../store/useToastStore'
import { ApiError } from '../../api/client'
import { cn } from '../../utils/cn'
import { BookingDetail, worksInShop, type BookingDetailHandle } from '../admin/AdminBookingsPage'

// Shared pieces of the sto. /testnewdesign workspace: status workflow, time helpers, the
// "what needs me" rules, and one booking-card modal every page opens instead of each page
// carrying its own copy of the calendar's handlers.

export const BASE = '/testnewdesign'

// Lazy: MasterCard imports this module back (useDesk), so it can't be a static import here.
const MasterCard = lazy(() => import('./MasterCard'))

// ---- status workflow ----
// Main line: Новая → Подтверждена → Пришёл → В работе → Завершена. Side exits: Не пришёл, Отменена.
// "Новая" and "ожидает подтверждения" are the same stored status ('pending') — a booking is new
// exactly until someone confirms it.
export const FLOW: BookingStatus[] = ['pending', 'confirmed', 'arrived', 'in_progress', 'completed']
export const SIDE: BookingStatus[] = ['no_show', 'cancelled']

export const STATUS_META: Record<BookingStatus, { label: string; short: string; dot: string; chip: string; text: string }> = {
  pending: { label: 'Новая · ждёт подтверждения', short: 'Новая', dot: 'bg-[#F5A524]', chip: 'bg-[#FFF4E0] text-[#A15C00]', text: 'text-[#A15C00]' },
  confirmed: { label: 'Подтверждена', short: 'Подтверждена', dot: 'bg-[#2367D1]', chip: 'bg-[#E8F0FC] text-[#1D4F9E]', text: 'text-[#1D4F9E]' },
  arrived: { label: 'Клиент пришёл', short: 'Пришёл', dot: 'bg-[#35B86B]', chip: 'bg-[#E8F7ED] text-[#1E7A45]', text: 'text-[#1E7A45]' },
  in_progress: { label: 'В работе', short: 'В работе', dot: 'bg-[#7C5CFA]', chip: 'bg-[#F0ECFF] text-[#5337C9]', text: 'text-[#5337C9]' },
  completed: { label: 'Завершена', short: 'Завершена', dot: 'bg-[#1C1C1C]', chip: 'bg-[#EDEEF0] text-[#3A3F47]', text: 'text-[#3A3F47]' },
  no_show: { label: 'Не пришёл', short: 'Не пришёл', dot: 'bg-[#E5484D]', chip: 'bg-[#FDECEC] text-[#B42328]', text: 'text-[#B42328]' },
  cancelled: { label: 'Отменена', short: 'Отменена', dot: 'bg-[#A0A7B2]', chip: 'bg-[#F2F3F5] text-[#687386]', text: 'text-[#687386]' },
}

export function StatusChip({ status, className }: { status: BookingStatus; className?: string }) {
  const m = STATUS_META[status]
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium', m.chip, className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', m.dot)} />
      {m.short}
    </span>
  )
}

// ---- time helpers ----

export function pad(n: number) {
  return String(n).padStart(2, '0')
}
export function isoOf(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export function todayIso() {
  return isoOf(new Date())
}
export function addDaysIso(iso: string, delta: number) {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + delta)
  return isoOf(d)
}
export function toMin(hhmm: string) {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number)
  return h * 60 + m
}
export function hhmm(min: number) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`
}
export function nowMin() {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}
export function durationOf(b: AdminBooking) {
  return b.serviceDurationMinutes && b.serviceDurationMinutes > 0 ? b.serviceDurationMinutes : 60
}
export function dayLabel(iso: string) {
  const today = todayIso()
  if (iso === today) return 'Сегодня'
  if (iso === addDaysIso(today, 1)) return 'Завтра'
  if (iso === addDaysIso(today, -1)) return 'Вчера'
  return new Date(`${iso}T00:00:00`).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })
}
export function vehicleOf(b: AdminBooking) {
  return b.vehicle ? [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || undefined : undefined
}
export function clientOf(b: AdminBooking) {
  return b.contactName || (b.userEmail.endsWith('@guest.sportavto35.local') ? 'Без имени' : b.userEmail)
}
export function telHref(phone?: string) {
  return phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : undefined
}

// Minutes a client is allowed to be late before the booking is flagged.
export const LATE_AFTER_MIN = 10

// ---- "что требует моего действия" ----

export type AttentionKind = 'late' | 'arrived' | 'no_master' | 'schedule' | 'new' | 'unread' | 'overrun'
// Срочно → do it now; Нужно сделать → today's to-do; Контроль → keep an eye on it.
export type AttentionPriority = 'urgent' | 'todo' | 'control'

export interface AttentionItem {
  kind: AttentionKind
  priority: AttentionPriority
  booking: AdminBooking
  // Sort key inside a priority: lower = more urgent.
  weight: number
}

export const ATTENTION_LABEL: Record<AttentionKind, string> = {
  late: 'клиент опаздывает',
  arrived: 'клиент ждёт мастера',
  no_master: 'нет мастера',
  schedule: 'вне смены мастера',
  new: 'новая запись',
  unread: 'сообщение клиента',
  overrun: 'работа дольше плана',
}
export const PRIORITY_META: Record<AttentionPriority, { title: string; dot: string; text: string }> = {
  urgent: { title: 'Срочно', dot: 'bg-[#E5484D]', text: 'text-[#B42328]' },
  todo: { title: 'Нужно сделать', dot: 'bg-[#F5A524]', text: 'text-[#A15C00]' },
  control: { title: 'Контроль', dot: 'bg-[#2367D1]', text: 'text-[#1D4F9E]' },
}

const ACTIVE: BookingStatus[] = ['pending', 'confirmed', 'arrived', 'in_progress']

// scheduleConflicts: ids of bookings that fall outside their master's shift (from the schedule).
// allDatesNew: treat pending bookings on any date as "new" (Записи → «Требуют действия»); the desk
// only turns today's and tomorrow's into cards and summarizes the rest.
export function attentionItems(
  bookings: AdminBooking[],
  opts: { today?: string; now?: number; scheduleConflicts?: Set<string>; allDatesNew?: boolean } = {},
): AttentionItem[] {
  const today = opts.today ?? todayIso()
  const now = opts.now ?? nowMin()
  const tomorrow = addDaysIso(today, 1)
  const items: AttentionItem[] = []
  for (const b of bookings) {
    const isToday = b.date === today
    const start = toMin(b.time)
    const push = (kind: AttentionKind, priority: AttentionPriority, weight: number) => items.push({ kind, priority, booking: b, weight })
    const late = isToday && (b.status === 'pending' || b.status === 'confirmed') && now >= start + LATE_AFTER_MIN
    if (late) push('late', 'urgent', 10)
    if (b.status === 'arrived') push('arrived', 'urgent', 12)
    if (!b.masterId && ACTIVE.includes(b.status) && b.date >= today && b.date <= tomorrow) push('no_master', isToday ? 'urgent' : 'todo', isToday ? 14 : 30)
    if (opts.scheduleConflicts?.has(b.id) && ACTIVE.includes(b.status)) push('schedule', isToday ? 'urgent' : 'todo', isToday ? 16 : 32)
    if (!late && b.status === 'pending' && b.date >= today && (opts.allDatesNew || b.date <= tomorrow)) push('new', 'todo', isToday ? 20 : 25)
    if (b.unreadCount > 0 && b.status !== 'cancelled') push('unread', 'todo', 35)
    if (isToday && b.status === 'in_progress' && now > start + durationOf(b)) push('overrun', 'control', 50)
  }
  return items.sort((a, b) => a.weight - b.weight || a.booking.date.localeCompare(b.booking.date) || a.booking.time.localeCompare(b.booking.time))
}

// ---- workspace context: refresh ticks + the booking-card modal ----

interface DeskCtx {
  // Bumps on every change made through the workspace and every 30s, so pages that include it
  // in their data deps stay live without each running its own timer.
  version: number
  refresh: () => void
  openBooking: (b: AdminBooking) => void
  // Master profile card (branches, services, schedule, online booking, today, stats).
  openMaster: (masterId: string) => void
  setStatus: (b: AdminBooking, status: BookingStatus) => Promise<boolean>
  assignMaster: (b: AdminBooking, masterId: string) => Promise<boolean>
}

const DeskContext = createContext<DeskCtx | null>(null)

export function useDesk() {
  const ctx = useContext(DeskContext)
  if (!ctx) throw new Error('useDesk outside DeskProvider')
  return ctx
}

const POLL_MS = 30_000

export function DeskProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  const pushToast = useToastStore((s) => s.push)

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, POLL_MS)
    return () => clearInterval(t)
  }, [refresh])

  const [open, setOpen] = useState<{ id: string; date: string; shopId?: string } | null>(null)
  const [masterId, setMasterId] = useState<string | null>(null)

  const setStatus = useCallback(
    async (b: AdminBooking, status: BookingStatus) => {
      try {
        await adminApi.updateBooking(b.id, { status })
        pushToast(`${clientOf(b)} — ${STATUS_META[status].short.toLowerCase()}`, 'success')
        refresh()
        return true
      } catch {
        pushToast('Не удалось изменить статус', 'error')
        return false
      }
    },
    [pushToast, refresh],
  )

  const assignMaster = useCallback(
    async (b: AdminBooking, masterId: string) => {
      try {
        await adminApi.updateBooking(b.id, { masterId: masterId || null })
        pushToast('Мастер назначен', 'success')
        refresh()
        return true
      } catch (err) {
        pushToast(err instanceof ApiError && err.status === 409 ? 'Мастер уже занят в это время' : 'Не удалось назначить мастера', 'error')
        return false
      }
    },
    [pushToast, refresh],
  )

  const value: DeskCtx = {
    version,
    refresh,
    openBooking: (b) => setOpen({ id: b.id, date: b.date, shopId: b.shopId }),
    openMaster: (id) => setMasterId(id),
    setStatus,
    assignMaster,
  }

  return (
    <DeskContext.Provider value={value}>
      {children}
      <BookingModalHost target={open} version={version} onClose={() => setOpen(null)} onChanged={refresh} />
      {masterId && (
        <Suspense fallback={null}>
          <MasterCard masterId={masterId} onClose={() => setMasterId(null)} />
        </Suspense>
      )}
    </DeskContext.Provider>
  )
}

function BookingModalHost({
  target,
  version,
  onClose,
  onChanged,
}: {
  target: { id: string; date: string; shopId?: string } | null
  version: number
  onClose: () => void
  onChanged: () => void
}) {
  const admin = useAdminAuthStore((s) => s.admin)
  const canManage = admin?.role === 'admin' || admin?.role === 'sto_admin'
  const pushToast = useToastStore((s) => s.push)
  const detailRef = useRef<BookingDetailHandle>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  // Follows the booking if it gets rescheduled to another day from inside the card.
  const [date, setDate] = useState<string | null>(null)
  useEffect(() => setDate(target?.date ?? null), [target?.id, target?.date])

  const { data: dayBookings } = useAsync(
    () => (target && date ? adminApi.getBookings({ date, shopId: target.shopId }) : Promise.resolve(null)),
    [target?.id, date, version],
  )
  const { data: employees } = useAsync(() => (target ? adminApi.getEmployees() : Promise.resolve(null)), [!!target])
  const booking = dayBookings?.find((b) => b.id === target?.id) ?? null
  const masters = (employees ?? []).filter((e) => e.role === 'master' && worksInShop(e, booking?.shopId ?? null))

  function attemptClose() {
    if (detailRef.current?.hasUnsavedChanges()) setConfirmClose(true)
    else onClose()
  }

  return (
    <>
      <Modal open={!!target && !!booking} onClose={attemptClose} size="full" bare>
        {booking && (
          <BookingDetail
            key={booking.id}
            ref={detailRef}
            booking={booking}
            masters={masters}
            canManage={canManage}
            canDelete
            canReschedule
            isMaster={false}
            onStatus={async (status) => {
              await adminApi.updateBooking(booking.id, { status })
              onChanged()
            }}
            onMaster={async (masterId) => {
              try {
                await adminApi.updateBooking(booking.id, { masterId: masterId || null })
              } catch (err) {
                pushToast(err instanceof ApiError && err.status === 409 ? 'Мастер уже занят в это время' : 'Не удалось назначить мастера', 'error')
              }
              onChanged()
            }}
            onReschedule={async (newDate, time) => {
              await adminApi.updateBooking(booking.id, { date: newDate, time })
              setDate(newDate)
              onChanged()
            }}
            onDelete={async () => {
              if (!confirm(`Удалить запись?\n${clientOf(booking)} · ${booking.date} ${booking.time}`)) return
              await adminApi.deleteBooking(booking.id)
              onClose()
              onChanged()
            }}
            onCommentSave={async (comment) => {
              await adminApi.updateBooking(booking.id, { comment })
              onChanged()
            }}
            onVehicleSave={async (patch) => {
              await adminApi.updateBookingVehicle(booking.id, patch)
              onChanged()
            }}
            onClose={onClose}
          />
        )}
      </Modal>
      <Modal open={confirmClose} onClose={() => setConfirmClose(false)} size="sm" title="Несохранённые изменения">
        <p className="text-sm text-graphite-600">В карточке записи есть несохранённые изменения. Закрыть без сохранения?</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <AButton variant="ghost" onClick={() => setConfirmClose(false)}>Остаться</AButton>
          <AButton
            variant="ghost"
            onClick={() => {
              setConfirmClose(false)
              onClose()
            }}
          >
            Закрыть без сохранения
          </AButton>
          <AButton
            onClick={async () => {
              await detailRef.current?.save()
              setConfirmClose(false)
              onClose()
            }}
          >
            Сохранить
          </AButton>
        </div>
      </Modal>
    </>
  )
}

// Bookings for the current shop across [from, to], live-refreshed with the workspace.
export function useShopBookings(shopId: string | null, from: string, to: string) {
  const { version } = useDesk()
  return useAsync(
    () => (shopId ? adminApi.getBookings({ from, to, shopId }) : Promise.resolve([] as AdminBooking[])),
    [shopId, from, to, version],
  )
}

export function PageTitle({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold leading-tight text-[var(--a-text)]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-[var(--a-text-secondary)]">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

export function EmptyState({ icon, title, hint }: { icon?: ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      {icon && <div className="text-[var(--a-text-muted)]">{icon}</div>}
      <p className="text-sm font-medium text-[var(--a-text)]">{title}</p>
      {hint && <p className="max-w-sm text-xs text-[var(--a-text-muted)]">{hint}</p>}
    </div>
  )
}
