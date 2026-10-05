import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import type { AdminBooking, BookingStatus } from '../../api/admin'
import { getAvailableSlots } from '../../api/service'
import * as deskApi from '../../api/stoDesk'
import { ApiError } from '../../api/client'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useToastStore } from '../../store/useToastStore'
import { AAvatar, AButton } from '../../components/admin-ui'
import { ChatThread } from '../../components/features/ChatThread'
import { formatPrice, formatDate } from '../../utils/format'
import { cn } from '../../utils/cn'

export const STATUS_LABELS: Record<BookingStatus, string> = {
  pending: 'Ожидание',
  confirmed: 'Подтвердил',
  arrived: 'Пришёл',
  in_progress: 'В работе',
  no_show: 'Не пришёл',
  completed: 'Завершена',
  cancelled: 'Отменена',
}
const STATUS_SOLID_BORDER: Record<BookingStatus, string> = {
  pending: 'border-warning',
  confirmed: 'border-accent',
  arrived: 'border-success',
  in_progress: 'border-[#2367D1]',
  no_show: 'border-danger',
  completed: 'border-success',
  cancelled: 'border-graphite-300',
}
// Two-tier booking block (YClients-style): a solid-color header bar with the time range, sat on
// a lightly-tinted body in the same color — replaces the old plain-white-card-with-left-border
// look with something readable at a glance across a busy day.
export const STATUS_BG: Record<BookingStatus, string> = {
  pending: 'bg-warning',
  confirmed: 'bg-accent',
  arrived: 'bg-success',
  in_progress: 'bg-[#2367D1]',
  no_show: 'bg-danger',
  completed: 'bg-success',
  cancelled: 'bg-graphite-400',
}
export const STATUS_TINT: Record<BookingStatus, string> = {
  pending: 'bg-warning/10',
  confirmed: 'bg-accent/10',
  arrived: 'bg-success/10',
  in_progress: 'bg-[#2367D1]/10',
  no_show: 'bg-danger/10',
  completed: 'bg-success/10',
  cancelled: 'bg-graphite-100',
}
const IS_STO_HOST = typeof window !== 'undefined' && window.location.hostname.startsWith('sto.')
// Server enforces the same split: master can only self-serve arrived/in_progress/completed on
// their own booking, everything else (confirm, cancel, no-show, "new") stays with the front desk.
const QUICK_STATUSES: BookingStatus[] = ['pending', 'confirmed', 'arrived', 'in_progress', 'no_show']
const MASTER_QUICK_STATUSES: BookingStatus[] = ['arrived', 'in_progress']
const WEEKDAY_HEADERS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
// Scale is computed per render (see useFitHeight) so a whole working day (e.g. 09:00–21:00)
// fits the screen without vertical scrolling, per the "see the whole day at once" request —
// these are just the readability floor/ceiling it's clamped to.
export const MIN_PX_PER_MIN = 0.62
export const MAX_PX_PER_MIN = 1.6
// Minimum width per master column — below this many columns triggers horizontal scroll (the wrap
// is overflow-auto). Above it, columns stretch with flex-1 to use the screen's full width instead
// of leaving blank space when there are only 1-3 masters — this was the "шире" ask.
export const COLUMN_MIN_WIDTH = 170
export const HEADER_HEIGHT = 60
export const FREE_SLOT_STEP = 30
export const RESIZE_SNAP_MIN = 15
export const RESIZE_MIN_DURATION = 15
export const STATUS_LEGEND: BookingStatus[] = ['pending', 'confirmed', 'arrived', 'in_progress', 'no_show', 'completed', 'cancelled']

// Fits the whole configured working window into the visible viewport instead of letting the
// grid grow tall and forcing page scroll — the calendar wrap is measured against how much
// vertical space is actually left below it, and the per-minute scale is derived from that.
export function useFitHeight(dayStartMin: number, dayEndMin: number, remeasureKey: unknown) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [pxPerMin, setPxPerMin] = useState(1.1)
  const [maxHeight, setMaxHeight] = useState(640)

  useEffect(() => {
    function measure() {
      const el = wrapRef.current
      if (!el) return
      const top = el.getBoundingClientRect().top
      // Generous bottom margin: late webfont/icon-load reflow can shift the wrap's top by a few
      // px after this first measure, and there's no scroll-recovery once content is clamped in —
      // better to leave a little unused space than to reintroduce page scroll.
      const available = Math.max(window.innerHeight - top - 40, 260)
      // The extra 10px reserves room for the last hour label ("21:00" etc.) in the time gutter,
      // which is vertically centered on its gridline (see the `- 7` offset below) — for the very
      // last mark, sitting exactly at the day's closing boundary, that centering pushes the
      // bottom half of the label's text past the boundary unless this slack is left for it.
      const bodyHeight = Math.max(available - HEADER_HEIGHT - 12, 160)
      const minutes = Math.max(dayEndMin - dayStartMin, 60)
      setPxPerMin(Math.min(MAX_PX_PER_MIN, Math.max(MIN_PX_PER_MIN, bodyHeight / minutes)))
      setMaxHeight(available)
    }
    measure()
    const raf = requestAnimationFrame(measure)
    const settleTimer = setTimeout(measure, 300)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(settleTimer)
      window.removeEventListener('resize', measure)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayStartMin, dayEndMin, remeasureKey])

  return { wrapRef, pxPerMin, maxHeight }
}

export function pad(n: number) {
  return String(n).padStart(2, '0')
}
export function toIso(year: number, month: number, day: number) {
  return `${year}-${pad(month + 1)}-${pad(day)}`
}
export function todayIso() {
  const d = new Date()
  return toIso(d.getFullYear(), d.getMonth(), d.getDate())
}
export function toMinutes(hhmm: string) {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number)
  return h * 60 + m
}

export function MiniCalendar({
  selectedDate,
  onSelect,
  countsByDate,
}: {
  selectedDate: string
  onSelect: (iso: string) => void
  countsByDate: Map<string, number>
}) {
  const selected = new Date(`${selectedDate}T00:00:00`)
  const [viewYear, setViewYear] = useState(selected.getFullYear())
  const [viewMonth, setViewMonth] = useState(selected.getMonth())

  useEffect(() => {
    setViewYear(selected.getFullYear())
    setViewMonth(selected.getMonth())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate])

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const firstWeekday = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7
  const cells: (number | null)[] = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })

  function changeMonth(delta: number) {
    const d = new Date(viewYear, viewMonth + delta, 1)
    setViewYear(d.getFullYear())
    setViewMonth(d.getMonth())
  }

  return (
    <div className="admin-scope rounded-xl border border-[var(--a-border)] p-3">
      <div className="flex items-center justify-between">
        <button onClick={() => changeMonth(-1)} className="rounded-lg p-1.5 text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]">
          <Icon name="chevronLeft" size={16} />
        </button>
        <span className="text-sm font-semibold capitalize text-[var(--a-text)]">{monthLabel}</span>
        <button onClick={() => changeMonth(1)} className="rounded-lg p-1.5 text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]">
          <Icon name="chevronRight" size={16} />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1">
        {WEEKDAY_HEADERS.map((w) => (
          <div key={w} className="pb-1 text-center text-[11px] font-medium text-[var(--a-text-muted)]">{w}</div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`b-${i}`} />
          const iso = toIso(viewYear, viewMonth, day)
          const count = countsByDate.get(iso) ?? 0
          const isSelected = iso === selectedDate
          const isToday = iso === todayIso()
          return (
            <button
              key={iso}
              onClick={() => onSelect(iso)}
              className={cn(
                'flex h-9 flex-col items-center justify-center rounded-lg text-xs transition-colors',
                isSelected ? 'bg-[var(--a-accent)] text-white' : 'text-[var(--a-text)] hover:bg-[#F5F6F8]',
              )}
            >
              <span className={cn('font-medium', !isSelected && isToday && 'text-[var(--a-accent)]')}>{day}</span>
              {count > 0 && <span className={cn('h-1 w-1 rounded-full', isSelected ? 'bg-white' : 'bg-[var(--a-accent)]')} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function BookingBlock({
  booking,
  dayStartMin,
  dayEndMin,
  pxPerMin,
  masterLabel,
  canResize,
  canMove,
  onClick,
  onResize,
  onMove,
  rich,
}: {
  rich?: boolean
  booking: AdminBooking
  dayStartMin: number
  dayEndMin: number
  pxPerMin: number
  masterLabel?: string
  canResize: boolean
  canMove: boolean
  onClick: () => void
  onResize: (durationMinutes: number) => Promise<void>
  onMove: (masterId: string | null, time: string) => Promise<void>
}) {
  const startMin = toMinutes(booking.time)
  const baseDuration = booking.serviceDurationMinutes && booking.serviceDurationMinutes > 0 ? booking.serviceDurationMinutes : 60
  // While dragging the bottom handle, render a live preview off local state instead of waiting
  // for the server round-trip — falls back to the real duration once the drag ends (success or not).
  const [dragDuration, setDragDuration] = useState<number | null>(null)
  const dragState = useRef<{ startY: number; startDuration: number; moved: boolean } | null>(null)
  // Drag the block itself (anywhere except the resize handle) to reassign it to a different
  // master's column and/or a different time on the same day — native calendar-style move, like
  // the resize handle above but for the whole booking instead of just its duration.
  const [movePreview, setMovePreview] = useState<{ dx: number; dy: number } | null>(null)
  const moveState = useRef<{ startX: number; startY: number; grabOffsetY: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)

  const duration = dragDuration ?? baseDuration
  const top = (startMin - dayStartMin) * pxPerMin
  const height = Math.max(duration * pxPerMin, 26)
  const endMin = startMin + duration
  const timeLabel = `${pad(Math.floor(startMin / 60))}:${pad(startMin % 60)}–${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`

  const headerHeight = Math.min(20, height)
  const clientLabel = booking.contactName || booking.userEmail
  const vehicleLabel = booking.vehicle ? [booking.vehicle.make, booking.vehicle.model].filter(Boolean).join(' ') : undefined
  const priceLabel = booking.servicePriceFrom !== undefined ? `от ${formatPrice(booking.servicePriceFrom)}` : undefined
  const titleAttr = [
    timeLabel,
    booking.serviceTitle,
    clientLabel,
    booking.contactPhone,
    masterLabel && `Мастер: ${masterLabel}`,
    vehicleLabel,
    priceLabel,
    booking.comment && `Комментарий: ${booking.comment}`,
  ]
    .filter(Boolean)
    .join(' · ')

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragState.current = { startY: e.clientY, startDuration: baseDuration, moved: false }
  }
  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragState.current
    if (!drag) return
    const deltaY = e.clientY - drag.startY
    if (Math.abs(deltaY) > 3) drag.moved = true
    const deltaMin = deltaY / pxPerMin
    const maxDuration = Math.max(RESIZE_MIN_DURATION, dayEndMin - startMin)
    const snapped = Math.round((drag.startDuration + deltaMin) / RESIZE_SNAP_MIN) * RESIZE_SNAP_MIN
    setDragDuration(Math.min(maxDuration, Math.max(RESIZE_MIN_DURATION, snapped)))
  }
  async function handlePointerUp() {
    const drag = dragState.current
    if (!drag) return
    dragState.current = null
    try {
      if (drag.moved) {
        suppressClick.current = true
        if (dragDuration !== null && dragDuration !== drag.startDuration) {
          await onResize(dragDuration)
        }
      }
    } finally {
      setDragDuration(null)
    }
  }

  function handleMovePointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (!canMove) return
    e.currentTarget.setPointerCapture(e.pointerId)
    // Remember where within the block the user actually grabbed it (distance from cursor to the
    // block's own top edge) so the drop keeps that same grab point under the cursor — otherwise
    // the drop snapped the block's *top* straight to the cursor regardless of where you grabbed,
    // which visually "jumped" the block and could even move it later while dragging it upward if
    // you happened to grab low in the block.
    const grabOffsetY = e.clientY - e.currentTarget.getBoundingClientRect().top
    moveState.current = { startX: e.clientX, startY: e.clientY, grabOffsetY, moved: false }
  }
  function handleMovePointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = moveState.current
    if (!drag) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true
    if (drag.moved) setMovePreview({ dx, dy })
  }
  async function handleMovePointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = moveState.current
    if (!drag) return
    moveState.current = null
    if (!drag.moved) {
      setMovePreview(null)
      return
    }
    suppressClick.current = true
    // elementsFromPoint returns the full stack at that point (topmost first) — the dragged block
    // itself and any hour-mark/free-cell layers are on top, none carrying this attribute, so the
    // first match is genuinely the column beneath the cursor.
    const colEl = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.hasAttribute('data-master-col')) as HTMLElement | undefined
    if (!colEl) {
      setMovePreview(null)
      return
    }
    const targetMasterId = colEl.dataset.masterCol || null
    const colRect = colEl.getBoundingClientRect()
    // The block's would-be top edge, not the raw cursor position — keeps the original grab point
    // under the cursor instead of snapping the block's start to wherever the cursor happens to be.
    const targetBlockTop = e.clientY - drag.grabOffsetY
    const localY = targetBlockTop - colRect.top - HEADER_HEIGHT
    const rawMin = dayStartMin + localY / pxPerMin
    const maxStartMin = Math.max(dayStartMin, dayEndMin - baseDuration)
    const snappedMin = Math.round(rawMin / RESIZE_SNAP_MIN) * RESIZE_SNAP_MIN
    const clampedMin = Math.min(Math.max(snappedMin, dayStartMin), maxStartMin)
    const newTime = `${pad(Math.floor(clampedMin / 60))}:${pad(clampedMin % 60)}`
    setMovePreview(null)
    if (targetMasterId === (booking.masterId ?? null) && newTime === booking.time) return
    await onMove(targetMasterId, newTime)
  }

  return (
    <button
      onClick={() => {
        if (suppressClick.current) {
          suppressClick.current = false
          return
        }
        onClick()
      }}
      onPointerDown={handleMovePointerDown}
      onPointerMove={handleMovePointerMove}
      onPointerUp={handleMovePointerUp}
      title={titleAttr}
      style={{
        top,
        height,
        left: 2,
        right: 2,
        transform: movePreview ? `translate(${movePreview.dx}px, ${movePreview.dy}px)` : undefined,
        zIndex: movePreview ? 20 : undefined,
        opacity: movePreview ? 0.85 : undefined,
        cursor: canMove ? 'grab' : undefined,
      }}
      className={cn('group absolute z-[1] overflow-hidden rounded-lg text-left shadow-sm hover:shadow-md hover:ring-1 hover:ring-black/10', STATUS_TINT[booking.status])}
    >
      <div
        style={{ height: headerHeight }}
        className={cn('flex items-center justify-between gap-1 px-1.5 text-[10px] font-bold text-white', STATUS_BG[booking.status])}
      >
        <span className="truncate">{timeLabel}</span>
        {booking.unreadCount > 0 && (
          <span className="flex h-3.5 min-w-[14px] shrink-0 items-center justify-center rounded-full bg-white px-1 text-[9px] font-bold text-graphite-950">
            {booking.unreadCount}
          </span>
        )}
      </div>
      {rich ? (
        // Client first (who is coming), then service and car; the phone lives in the tooltip and
        // behind the quick «Позвонить» action instead of taking a line.
        <div className="space-y-px px-1.5 py-1 text-[11px] leading-tight">
          {height > 32 && <div className="truncate font-semibold text-graphite-900">👤 {clientLabel}</div>}
          {height > 46 && <div className="truncate text-graphite-700">🔧 {booking.serviceTitle ?? 'Услуга'}</div>}
          {height > 60 && vehicleLabel && <div className="truncate text-graphite-500">🚗 {vehicleLabel}</div>}
          {height > 74 && booking.unreadCount > 0 && <div className="truncate font-medium text-accent">💬 {booking.unreadCount} сообщ.</div>}
        </div>
      ) : (
        <div className="px-2 py-1">
          {height > 32 && <div className="truncate text-[12px] font-semibold leading-tight text-graphite-900">{booking.serviceTitle ?? 'Услуга'}</div>}
          {height > 48 && <div className="truncate text-[11px] leading-tight text-graphite-700">{clientLabel}</div>}
          {height > 64 && <div className="truncate text-[11px] leading-tight text-graphite-500">{booking.contactPhone}</div>}
          {height > 82 && vehicleLabel && <div className="truncate text-[11px] leading-tight text-graphite-500">{vehicleLabel}</div>}
          {height > 98 && priceLabel && <div className="truncate text-[11px] font-medium leading-tight text-graphite-600">{priceLabel}</div>}
        </div>
      )}
      {rich && height >= 40 && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute right-1 top-[22px] hidden gap-0.5 rounded-md bg-white/95 p-0.5 shadow-sm ring-1 ring-black/10 group-hover:flex"
        >
          {booking.contactPhone && (
            <a
              href={`tel:${booking.contactPhone.replace(/[^\d+]/g, '')}`}
              onClick={(e) => e.stopPropagation()}
              title="Позвонить"
              className="rounded p-1 text-graphite-600 hover:bg-graphite-100 hover:text-graphite-950"
            >
              <Icon name="phone" size={12} />
            </a>
          )}
          {(['chat', 'calendar', 'chevronRight'] as const).map((icon) => (
            <span
              key={icon}
              role="button"
              title={icon === 'chat' ? 'Написать' : icon === 'calendar' ? 'Перенести' : 'Открыть'}
              onClick={(e) => {
                e.stopPropagation()
                onClick()
              }}
              className="rounded p-1 text-graphite-600 hover:bg-graphite-100 hover:text-graphite-950"
            >
              <Icon name={icon} size={12} />
            </span>
          ))}
        </div>
      )}
      {/* Drag-to-resize handle: native-feeling like Google Calendar/YClients — grab the bottom
          edge and drag down to lengthen the booking (snaps to 15-min steps, persists on release). */}
      {canResize && (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-x-0 bottom-0 flex h-2.5 cursor-ns-resize items-center justify-center opacity-0 group-hover:opacity-100"
        >
          <span className="h-1 w-8 rounded-full bg-black/25" />
        </div>
      )}
    </button>
  )
}

// Optional narrowing used by the sto. /testnewdesign "Записи" page's filter bar — the plain
// calendar routes render this with no props and behave exactly as before.
export interface BookingsCalendarFilter {
  masterId?: string
  // Only these master columns (and their bookings) — the «Мои мастера» selector.
  masterIds?: string[]
  statuses?: BookingStatus[]
  serviceId?: string
  // Only these bookings — the «Требуют действия» filter.
  bookingIds?: Set<string>
}

// Inactive masters («неактивен») drop out of calendars, schedules and assignment lists unless
// asked for (the masters directory still lists them).
export function worksInShop(e: adminApi.Employee, shopId: string | null, includeInactive = false) {
  return !!shopId && (includeInactive || e.isActive !== false) && (e.shopId === shopId || (e.shopIds ?? []).includes(shopId))
}

export default function AdminBookingsPage({
  filter,
  selectedDate: controlledDate,
  onSelectedDateChange,
  hideDateNav,
  rich,
  onMasterClick,
}: {
  filter?: BookingsCalendarFilter
  selectedDate?: string
  onSelectedDateChange?: (iso: string) => void
  // The host page already has its own date switcher (sto. /testnewdesign filter bar).
  hideDateNav?: boolean
  // sto. /testnewdesign: icon lines in blocks + hover quick actions (call/write/reschedule).
  rich?: boolean
  // Master column header click (opens the master card in the new workspace).
  onMasterClick?: (masterId: string) => void
} = {}) {
  const admin = useAdminAuthStore((s) => s.admin)
  const canManage = admin?.role === 'admin' || admin?.role === 'sto_admin'
  // Creating a booking is separately allowed for call_center (matches POST /admin/bookings'
  // own role check) — call-center's whole job is taking calls and booking on the caller's behalf.
  const canCreateBooking = canManage || admin?.role === 'call_center'
  const canDelete = admin?.role !== 'master'
  const pushToast = useToastStore((s) => s.push)

  const [ownDate, setOwnDate] = useState<string>(todayIso())
  const selectedDate = controlledDate ?? ownDate
  const setSelectedDate = (iso: string) => {
    setOwnDate(iso)
    onSelectedDateChange?.(iso)
  }
  const [openBookingId, setOpenBookingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [createPrefill, setCreatePrefill] = useState<{ masterId?: string; time?: string }>({})
  const bookingDetailRef = useRef<BookingDetailHandle>(null)
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)

  function attemptCloseBooking() {
    if (bookingDetailRef.current?.hasUnsavedChanges()) {
      setCloseConfirmOpen(true)
    } else {
      setOpenBookingId(null)
    }
  }

  function openCreate(prefill: { masterId?: string; time?: string } = {}) {
    setCreatePrefill(prefill)
    setCreating(true)
  }

  // The current shop/branch is a single global selection (sidebar branch dropdown), not a
  // per-page selector — keeps the calendar in sync with whatever the sidebar shows.
  const { shops, shopId } = useAdminShopStore()
  const currentShop = shops.find((s) => s.id === shopId)

  const { data: employees } = useAsync(() => adminApi.getEmployees(), [])
  const shopMasters = (employees ?? []).filter((e) => e.role === 'master' && worksInShop(e, shopId))
  const masters = shopMasters.filter((m) => (!filter?.masterId || m.id === filter.masterId) && (!filter?.masterIds || filter.masterIds.includes(m.id)))

  const selected = new Date(`${selectedDate}T00:00:00`)
  const monthFrom = toIso(selected.getFullYear(), selected.getMonth(), 1)
  const monthTo = toIso(selected.getFullYear(), selected.getMonth(), new Date(selected.getFullYear(), selected.getMonth() + 1, 0).getDate())
  const { data: monthBookings } = useAsync(
    () => (shopId ? adminApi.getBookings({ from: monthFrom, to: monthTo, shopId }) : Promise.resolve([])),
    [shopId, monthFrom, monthTo],
  )
  const countsByDate = useMemo(() => {
    const map = new Map<string, number>()
    for (const b of monthBookings ?? []) map.set(b.date, (map.get(b.date) ?? 0) + 1)
    return map
  }, [monthBookings])

  const { data: dayBookings, loading: dayLoading, reload: reloadDay } = useAsync(
    () => (shopId ? adminApi.getBookings({ date: selectedDate, shopId }) : Promise.resolve([])),
    [shopId, selectedDate],
  )
  const allDayBookings = dayBookings ?? []
  const bookings = allDayBookings.filter(
    (b) =>
      (!filter?.masterId || b.masterId === filter.masterId) &&
      (!filter?.masterIds || !b.masterId || filter.masterIds.includes(b.masterId)) &&
      (!filter?.statuses?.length || filter.statuses.includes(b.status)) &&
      (!filter?.serviceId || b.serviceId === filter.serviceId) &&
      (!filter?.bookingIds || filter.bookingIds.has(b.id)),
  )
  const openBooking = allDayBookings.find((b) => b.id === openBookingId) ?? null

  const dayStartMin = currentShop ? toMinutes(currentShop.openTime) : 9 * 60
  const dayEndMin = currentShop ? toMinutes(currentShop.closeTime) : 21 * 60
  const hourMarks: number[] = []
  for (let h = Math.ceil(dayStartMin / 60); h <= Math.floor(dayEndMin / 60); h++) hourMarks.push(h)

  const unassigned = bookings.filter((b) => !b.masterId)
  const columns: { key: string; label: string; position?: string; masterId?: string; bookings: AdminBooking[] }[] = [
    ...masters.map((m) => ({
      key: m.id,
      label: m.fullName ?? m.username,
      position: m.position,
      masterId: m.id,
      bookings: bookings.filter((b) => b.masterId === m.id),
    })),
    ...(unassigned.length > 0 ? [{ key: 'unassigned', label: 'Без мастера', bookings: unassigned }] : []),
  ]

  // Fits the working window (e.g. 09:00–21:00) into whatever vertical space is left below the
  // grid, so the whole day is visible without scrolling — remeasures once loading/columns settle.
  const { wrapRef, pxPerMin, maxHeight } = useFitHeight(dayStartMin, dayEndMin, `${dayLoading}-${columns.length}`)
  const totalHeight = Math.max(dayEndMin - dayStartMin, 60) * pxPerMin

  const isTodaySelected = selectedDate === todayIso()
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes()
  const nowTop = (nowMin - dayStartMin) * pxPerMin

  // Free-time overlay: every FREE_SLOT_STEP-minute cell in a column's working hours that
  // doesn't overlap an existing booking is rendered as a clickable "свободно" cell, so open time
  // is visible and usable at a glance instead of just being blank space.
  function freeCells(colBookings: AdminBooking[]) {
    const busy = colBookings.map((b) => {
      const start = toMinutes(b.time)
      const dur = b.serviceDurationMinutes && b.serviceDurationMinutes > 0 ? b.serviceDurationMinutes : 60
      return [start, start + dur] as const
    })
    const cells: { start: number }[] = []
    for (let t = dayStartMin; t < dayEndMin; t += FREE_SLOT_STEP) {
      const cellEnd = t + FREE_SLOT_STEP
      const overlaps = busy.some(([s, e]) => t < e && cellEnd > s)
      if (!overlaps) cells.push({ start: t })
    }
    return cells
  }

  function changeDay(delta: number) {
    const d = new Date(selected)
    d.setDate(d.getDate() + delta)
    setSelectedDate(toIso(d.getFullYear(), d.getMonth(), d.getDate()))
  }

  async function handleStatus(id: string, status: BookingStatus) {
    await adminApi.updateBooking(id, { status })
    reloadDay()
  }

  async function handleMaster(id: string, masterId: string) {
    await adminApi.updateBooking(id, { masterId: masterId || null })
    reloadDay()
  }

  async function handleReschedule(id: string, date: string, time: string) {
    await adminApi.updateBooking(id, { date, time })
    if (date !== selectedDate) setSelectedDate(date)
    else reloadDay()
  }

  async function handleResize(id: string, durationMinutes: number) {
    try {
      await adminApi.updateBooking(id, { durationMinutes })
      reloadDay()
    } catch (err) {
      pushToast(err instanceof ApiError && err.status === 409 ? 'На это время уже есть другая запись — нельзя столько растянуть' : 'Не удалось изменить длительность записи', 'error')
    }
  }

  async function handleMove(id: string, masterId: string | null, time: string) {
    try {
      await adminApi.updateBooking(id, { masterId, time })
      reloadDay()
    } catch (err) {
      pushToast(err instanceof ApiError && err.status === 409 ? 'Мастер уже занят в это время' : 'Не удалось перенести запись', 'error')
    }
  }

  async function handleDelete(id: string) {
    const b = bookings.find((x) => x.id === id)
    const label = b ? `${b.contactName || b.userEmail} · ${formatDate(b.date)} ${b.time}` : 'эту запись'
    if (!confirm(`Удалить запись?\n${label}`)) return
    if (openBookingId === id) setOpenBookingId(null)
    await adminApi.deleteBooking(id)
    reloadDay()
  }

  async function handleComment(id: string, comment: string) {
    await adminApi.updateBooking(id, { comment })
    reloadDay()
  }

  async function handleVehicle(id: string, patch: adminApi.BookingVehiclePatch) {
    await adminApi.updateBookingVehicle(id, patch)
    reloadDay()
  }

  return (
    <div>
      <div className="admin-scope flex flex-wrap items-center justify-between gap-3">
        <div className={cn('flex items-center gap-2', hideDateNav && 'hidden')}>
          <AButton onClick={() => setSelectedDate(todayIso())}>Сегодня</AButton>
          <button onClick={() => changeDay(-1)} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]">
            <Icon name="chevronLeft" size={18} />
          </button>
          <span className="text-sm font-semibold capitalize text-[var(--a-text)]">
            {selected.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'short' })}
          </span>
          <button onClick={() => changeDay(1)} className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]">
            <Icon name="chevronRight" size={18} />
          </button>
        </div>

        <div className={cn('flex items-center gap-2', hideDateNav && 'ml-auto')}>
          <Link
            to={IS_STO_HOST ? '/settings' : '/admin/settings'}
            title="Настройки записи"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--a-border)] text-[var(--a-text-secondary)] hover:border-[var(--a-text-muted)] hover:text-[var(--a-text)]"
          >
            <Icon name="settings" size={18} />
          </Link>
          {canCreateBooking && (
            <AButton variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => openCreate()}>
              Новая запись
            </AButton>
          )}
        </div>
      </div>

      {columns.length > 0 && !dayLoading && (
        <div className="admin-scope mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--a-text-muted)]">
          {STATUS_LEGEND.map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <span className={cn('h-2 w-2 shrink-0 rounded-full', STATUS_BG[s])} />
              {STATUS_LABELS[s]}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full border border-dashed border-success" />
            Свободно — нажмите, чтобы записать
          </span>
        </div>
      )}

      <div className="admin-scope mt-3 flex flex-col gap-5 lg:flex-row">
        <aside className="shrink-0 lg:w-56">
          <MiniCalendar selectedDate={selectedDate} onSelect={setSelectedDate} countsByDate={countsByDate} />
        </aside>

        <div ref={wrapRef} className="min-w-0 flex-1">

          {dayLoading ? (
            <p className="mt-4 text-center text-[var(--a-text-muted)]">Загрузка…</p>
          ) : columns.length === 0 ? (
            <p className="mt-4 rounded-xl border border-[var(--a-border)] py-16 text-center text-[var(--a-text-muted)]">
              {masters.length === 0 ? 'В этом магазине пока нет мастеров' : 'На этот день записей нет'}
            </p>
          ) : (
            <div
              // A fixed `height` (not `max-height`) is required here: `max-height` shrink-wraps
              // to the in-flow content, so the small bottom "reserve" left for the last hour
              // label (see useFitHeight) was never real empty space — the box just shrank around
              // it and the absolutely-positioned label still overflowed past the (now smaller)
              // auto height. A fixed height actually reserves that room.
              className="relative overflow-auto rounded-xl border border-[var(--a-border)]"
              style={{ height: maxHeight }}
            >
              <div className="flex">
                <div className="sticky left-0 top-0 z-20 w-12 shrink-0 border-r border-[var(--a-border-light)] bg-[var(--a-surface)]">
                  <div style={{ height: HEADER_HEIGHT }} className="sticky top-0 z-20 border-b border-[var(--a-border-light)] bg-[var(--a-surface)]" />
                  <div className="relative" style={{ height: totalHeight }}>
                    {hourMarks.map((h) => (
                      <span
                        key={h}
                        style={{ top: (h * 60 - dayStartMin) * pxPerMin - 7 }}
                        className="absolute right-1.5 text-[11px] text-[var(--a-text-muted)]"
                      >
                        {h}:00
                      </span>
                    ))}
                  </div>
                </div>

                {columns.map((col) => (
                  <div
                    key={col.key}
                    data-master-col={col.masterId ?? ''}
                    style={{ minWidth: COLUMN_MIN_WIDTH }}
                    className="flex-1 border-r border-[var(--a-border-light)] last:border-r-0"
                  >
                    <div
                      style={{ height: HEADER_HEIGHT }}
                      className="sticky top-0 z-10 flex items-center gap-2 border-b border-[var(--a-border-light)] bg-[var(--a-surface)] px-3"
                    >
                      <AAvatar label={col.label} size={32} />
                      {onMasterClick && col.masterId ? (
                        <button onClick={() => onMasterClick(col.masterId!)} className="min-w-0 text-left hover:underline" title="Открыть карточку мастера">
                          <span className="block truncate text-[13px] font-medium text-[var(--a-text)]">{col.label}</span>
                          {col.position && <span className="block truncate text-[11px] text-[var(--a-text-muted)]">{col.position}</span>}
                        </button>
                      ) : (
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-medium text-[var(--a-text)]">{col.label}</span>
                          {col.position && <span className="block truncate text-[11px] text-[var(--a-text-muted)]">{col.position}</span>}
                        </span>
                      )}
                    </div>
                    <div className="relative" style={{ height: totalHeight }}>
                      {hourMarks.map((h) => (
                        <div key={`h-${h}`} className="absolute left-0 right-0 border-t border-[#D9DDE2]" style={{ top: (h * 60 - dayStartMin) * pxPerMin }} />
                      ))}
                      {hourMarks
                        // The half-hour line for the last hour mark (the day's closing boundary)
                        // would land 30 minutes past close — outside the sized box entirely, which
                        // silently inflated scrollHeight and forced a vertical scrollbar on every
                        // viewport size regardless of how much room was actually available.
                        .filter((h) => h * 60 + 30 < dayEndMin)
                        .map((h) => (
                          <div key={`hh-${h}`} className="absolute left-0 right-0 border-t border-[#ECEEF1]" style={{ top: (h * 60 + 30 - dayStartMin) * pxPerMin }} />
                        ))}
                      {canCreateBooking &&
                        freeCells(col.bookings).map((cell) => (
                          <button
                            key={cell.start}
                            type="button"
                            title={`Свободно в ${pad(Math.floor(cell.start / 60))}:${pad(cell.start % 60)} — нажмите, чтобы записать`}
                            onClick={() => openCreate({ masterId: col.masterId, time: `${pad(Math.floor(cell.start / 60))}:${pad(cell.start % 60)}` })}
                            style={{ top: (cell.start - dayStartMin) * pxPerMin, height: FREE_SLOT_STEP * pxPerMin, left: 2, right: 2 }}
                            className="group absolute rounded-lg hover:bg-success/10"
                          >
                            <span className="flex h-full items-center justify-center text-success opacity-0 group-hover:opacity-100">
                              <Icon name="plus" size={14} />
                            </span>
                          </button>
                        ))}
                      {isTodaySelected && nowTop >= 0 && nowTop <= totalHeight && (
                        <div className="pointer-events-none absolute left-0 right-0 z-10 border-t-2 border-accent" style={{ top: nowTop }} />
                      )}
                      {col.bookings.map((b) => (
                        <BookingBlock
                          key={b.id}
                          booking={b}
                          dayStartMin={dayStartMin}
                          dayEndMin={dayEndMin}
                          pxPerMin={pxPerMin}
                          masterLabel={col.label}
                          canResize={canDelete}
                          canMove={canManage}
                          onClick={() => setOpenBookingId(b.id)}
                          onResize={(durationMinutes) => handleResize(b.id, durationMinutes)}
                          onMove={(masterId, time) => handleMove(b.id, masterId, time)}
                          rich={rich}
                        />
                      ))}
                    </div>
                  </div>
                ))}

                {/* Time axis duplicated on the right — with many master columns the left gutter
                    scrolls out of view horizontally, and the current hour becomes unreadable. */}
                <div className="sticky right-0 top-0 z-20 w-12 shrink-0 border-l border-[var(--a-border-light)] bg-[var(--a-surface)]">
                  <div style={{ height: HEADER_HEIGHT }} className="sticky top-0 z-20 border-b border-[var(--a-border-light)] bg-[var(--a-surface)]" />
                  <div className="relative" style={{ height: totalHeight }}>
                    {hourMarks.map((h) => (
                      <span
                        key={h}
                        style={{ top: (h * 60 - dayStartMin) * pxPerMin - 7 }}
                        className="absolute left-1.5 text-[11px] text-[var(--a-text-muted)]"
                      >
                        {h}:00
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal open={!!openBooking} onClose={attemptCloseBooking} size="full" bare>
        {openBooking && (
          <BookingDetail
            key={openBooking.id}
            ref={bookingDetailRef}
            booking={openBooking}
            masters={shopMasters}
            canManage={canManage}
            canDelete={canDelete}
            canReschedule={canDelete}
            isMaster={admin?.role === 'master'}
            onStatus={(status) => handleStatus(openBooking.id, status)}
            onMaster={(masterId) => handleMaster(openBooking.id, masterId)}
            onReschedule={(date, time) => handleReschedule(openBooking.id, date, time)}
            onDelete={() => handleDelete(openBooking.id)}
            onCommentSave={(comment) => handleComment(openBooking.id, comment)}
            onVehicleSave={(patch) => handleVehicle(openBooking.id, patch)}
            onClose={() => setOpenBookingId(null)}
          />
        )}
      </Modal>

      <Modal open={closeConfirmOpen} onClose={() => setCloseConfirmOpen(false)} size="sm" title="Несохранённые изменения">
        <p className="text-sm text-graphite-600">В карточке записи есть несохранённые изменения. Закрыть без сохранения?</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <AButton variant="ghost" onClick={() => setCloseConfirmOpen(false)}>Остаться</AButton>
          <AButton
            variant="ghost"
            onClick={() => {
              setCloseConfirmOpen(false)
              setOpenBookingId(null)
            }}
          >
            Закрыть без сохранения
          </AButton>
          <AButton
            onClick={async () => {
              await bookingDetailRef.current?.save()
              setCloseConfirmOpen(false)
              setOpenBookingId(null)
            }}
          >
            Сохранить
          </AButton>
        </div>
      </Modal>

      {canCreateBooking && (
        <CreateBookingModal
          open={creating}
          onClose={() => setCreating(false)}
          shops={shops ?? []}
          defaultShopId={shopId}
          defaultDate={selectedDate}
          initialMasterId={createPrefill.masterId}
          initialTime={createPrefill.time}
          masters={employees?.filter((e) => e.role === 'master') ?? []}
          onCreated={() => {
            setCreating(false)
            reloadDay()
          }}
        />
      )}
    </div>
  )
}

function ClientStatsPanel({ userId }: { userId: string }) {
  const { data: stats } = useAsync(() => adminApi.getClientStats(userId), [userId])
  if (!stats) return null
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-graphite-50 p-3 text-sm">
      <div>
        <span className="block text-xs text-graphite-400">Последний визит</span>
        <span className="font-medium text-graphite-950">{stats.lastVisitDate ? formatDate(stats.lastVisitDate) : '—'}</span>
      </div>
      <div>
        <span className="block text-xs text-graphite-400">Всего визитов</span>
        <span className="font-medium text-graphite-950">{stats.totalVisits}</span>
      </div>
      <div>
        <span className="block text-xs text-graphite-400">Не пришёл</span>
        <span className="font-medium text-graphite-950">{stats.noShows} раз</span>
      </div>
      <div>
        <span className="block text-xs text-graphite-400">Бонусы</span>
        <span className="font-medium text-graphite-950">{stats.bonusBalance}</span>
      </div>
    </div>
  )
}

const inputClass = 'h-11 w-full rounded-xl border border-graphite-200 px-3.5 text-[15px] outline-none focus:border-graphite-950'
const labelClass = 'mb-1 block text-xs font-medium text-graphite-500'
const requiredMark = <span className="text-danger">*</span>

export function CreateBookingModal({
  open,
  onClose,
  shops,
  defaultShopId,
  defaultDate,
  initialMasterId,
  initialTime,
  masters,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  shops: adminApi.AdminShop[]
  defaultShopId: string | null
  defaultDate: string
  initialMasterId?: string
  initialTime?: string
  masters: adminApi.Employee[]
  onCreated: () => void
}) {
  const [shopId, setShopId] = useState(defaultShopId ?? '')
  const [serviceId, setServiceId] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [masterId, setMasterId] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [comment, setComment] = useState('')
  const [time, setTime] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setShopId(defaultShopId ?? '')
      setServiceId('')
      setDate(defaultDate)
      setMasterId(initialMasterId ?? '')
      setContactName('')
      setContactPhone('')
      setComment('')
      // A slot clicked directly on the calendar pre-fills a target time, but it's only ever a
      // starting point — real availability (service duration, master schedule) is re-checked
      // below and the slot grid still requires an explicit pick to confirm it's actually free.
      setTime('')
      setError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultShopId, defaultDate, initialMasterId])

  const selectedMaster = masters.find((m) => m.id === masterId)

  // Staff can book any active service the branch offers, including ones hidden from online booking.
  const { data: allServices } = useAsync(() => (open ? deskApi.getServices() : Promise.resolve([])), [open])
  const services = (allServices ?? [])
    .filter((s) => s.isActive && s.shops.some((sh) => sh.shopId === shopId && sh.offered))
    .map((s) => {
      const inShop = s.shops.find((sh) => sh.shopId === shopId)
      return { ...s, durationMinutes: inShop?.effectiveDurationMinutes ?? s.durationMinutes, priceFrom: inShop?.effectivePriceFrom ?? s.priceFrom }
    })
  const shopMasters = masters.filter((m) => worksInShop(m, shopId))

  const { data: slotsResult, loading: slotsLoading } = useAsync(
    () => (shopId && serviceId && date ? getAvailableSlots(shopId, serviceId, date, masterId || undefined) : Promise.resolve({ slots: [], masters: [] })),
    [shopId, serviceId, date, masterId],
  )
  const slots = slotsResult?.slots ?? []

  // Once a real slot list loads, honor the time the user clicked directly on the calendar grid
  // (an approximation — the grid doesn't know service duration) if it's actually available.
  useEffect(() => {
    if (!initialTime || time || slots.length === 0) return
    if (slots.some((s) => s.time === initialTime && s.available)) setTime(initialTime)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots])

  async function submit() {
    if (!shopId || !serviceId || !date || !time || !contactPhone) return
    setSubmitting(true)
    setError(null)
    try {
      await adminApi.createBooking({ shopId, serviceId, date, time, contactName, contactPhone, masterId: masterId || undefined, comment: comment || undefined })
      onCreated()
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? 'Это время уже занято' : 'Не удалось создать запись')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Новая запись" size="md">
      <div className="space-y-3">
        <p className="text-xs text-graphite-400">Поля, отмеченные {requiredMark}, обязательны</p>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Магазин / СТО {requiredMark}</label>
            <select value={shopId} onChange={(e) => { setShopId(e.target.value); setMasterId('') }} className={inputClass}>
              <option value="" disabled>Выберите…</option>
              {shops.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Услуга {requiredMark}</label>
            <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={inputClass}>
              <option value="" disabled>Выберите…</option>
              {(services ?? []).map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Дата {requiredMark}</label>
            <input type="date" value={date} min={todayIso()} onChange={(e) => { setDate(e.target.value); setTime('') }} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Специалист</label>
            <select value={masterId} onChange={(e) => { setMasterId(e.target.value); setTime('') }} className={inputClass}>
              <option value="">Любой свободный</option>
              {shopMasters.map((m) => (
                <option key={m.id} value={m.id}>{m.fullName ?? m.username}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Selected specialist is repeated as a visible chip, not just select text, so it's
            unmistakable who the client is being booked with before confirming. */}
        {selectedMaster && (
          <div className="flex items-center gap-2 rounded-xl bg-graphite-50 px-3 py-2">
            <AAvatar label={selectedMaster.fullName ?? selectedMaster.username} size={28} />
            <span className="text-sm text-graphite-950">
              Записываем к <span className="font-medium">{selectedMaster.fullName ?? selectedMaster.username}</span>
              {selectedMaster.position && <span className="text-graphite-400"> · {selectedMaster.position}</span>}
            </span>
          </div>
        )}

        <div>
          <label className={labelClass}>Время {requiredMark}</label>
          {!shopId || !serviceId ? (
            <p className="text-sm text-graphite-400">Сначала выберите магазин и услугу</p>
          ) : slotsLoading ? (
            <p className="text-sm text-graphite-400">Проверяем свободные слоты…</p>
          ) : slots.length === 0 ? (
            <p className="text-sm text-graphite-400">На эту дату нет доступных слотов</p>
          ) : (
            <>
              <div className="grid grid-cols-5 gap-1.5">
                {slots.map((slot) => (
                  <button
                    key={slot.time}
                    type="button"
                    disabled={!slot.available}
                    onClick={() => setTime(slot.time)}
                    className={cn(
                      'rounded-lg border py-2 text-xs font-medium disabled:cursor-not-allowed',
                      !slot.available && 'border-graphite-100 text-graphite-300 line-through',
                      slot.available && time === slot.time && 'border-graphite-950 bg-graphite-950 text-white',
                      slot.available && time !== slot.time && 'border-graphite-200 text-graphite-700 hover:border-accent hover:text-accent',
                    )}
                  >
                    {slot.time}
                  </button>
                ))}
              </div>
              <div className="mt-1.5 flex items-center gap-3 text-[11px] text-graphite-400">
                <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded border border-graphite-200" /> свободно</span>
                <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded border border-graphite-100 bg-graphite-50" /> занято</span>
              </div>
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Имя клиента</label>
            <input value={contactName} onChange={(e) => setContactName(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Телефон {requiredMark}</label>
            <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="+7…" className={inputClass} />
          </div>
        </div>

        <div>
          <label className={labelClass}>Комментарий</label>
          <input value={comment} onChange={(e) => setComment(e.target.value)} className={inputClass} />
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Отмена</Button>
          <Button loading={submitting} disabled={!shopId || !serviceId || !date || !time || !contactPhone} onClick={submit}>
            Создать запись
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function RescheduleForm({
  booking,
  onReschedule,
  onCancel,
}: {
  booking: AdminBooking
  onReschedule: (date: string, time: string) => Promise<void>
  onCancel: () => void
}) {
  const [date, setDate] = useState(booking.date)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: slotsResult, loading: slotsLoading } = useAsync(
    () =>
      booking.shopId && booking.serviceId
        ? getAvailableSlots(booking.shopId, booking.serviceId, date, booking.masterId)
        : Promise.resolve({ slots: [], masters: [] }),
    [booking.shopId, booking.serviceId, date, booking.masterId],
  )
  const slots = slotsResult?.slots ?? []

  async function pick(time: string) {
    setError(null)
    setSaving(true)
    try {
      await onReschedule(date, time)
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? 'Это время уже занято мастером' : 'Не удалось перенести запись')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-2 rounded-xl border border-graphite-100 p-3">
      <p className="mb-2 text-xs text-graphite-400">
        Сейчас: <span className="font-medium text-graphite-700">{formatDate(booking.date)} · {booking.time}</span> — выберите новую дату и время, клиент и услуга останутся прежними
      </p>
      <input
        type="date"
        value={date}
        min={todayIso()}
        onChange={(e) => setDate(e.target.value)}
        className="h-9 rounded-lg border border-graphite-200 px-2.5 text-sm outline-none focus:border-graphite-950"
      />
      <div className="mt-2.5">
        {!booking.shopId || !booking.serviceId ? (
          <p className="text-sm text-graphite-400">Для этой записи нет привязанной услуги/магазина</p>
        ) : slotsLoading ? (
          <p className="text-sm text-graphite-400">Проверяем свободные слоты…</p>
        ) : slots.length === 0 ? (
          <p className="text-sm text-graphite-400">На эту дату нет доступных слотов</p>
        ) : (
          <div className="grid grid-cols-4 gap-1.5">
            {slots.map((slot) => (
              <button
                key={slot.time}
                disabled={!slot.available || saving}
                onClick={() => pick(slot.time)}
                className={cn(
                  'rounded-lg border py-2 text-xs font-medium disabled:cursor-not-allowed',
                  !slot.available && 'border-graphite-100 text-graphite-300 line-through',
                  slot.available && 'border-graphite-200 text-graphite-700 hover:border-accent hover:text-accent',
                )}
              >
                {slot.time}
              </button>
            ))}
          </div>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      <button onClick={onCancel} className="mt-2.5 text-xs font-medium text-graphite-400 hover:text-graphite-600">
        Отмена
      </button>
    </div>
  )
}

export interface BookingDetailHandle {
  hasUnsavedChanges: () => boolean
  save: () => Promise<void>
}

interface VehicleDraft {
  make: string
  model: string
  year: string
  plate: string
  vin: string
  mileage: string
  engine: string
  transmission: string
}

function vehicleToDraft(v: AdminBooking['vehicle']): VehicleDraft {
  return {
    make: v?.make ?? '',
    model: v?.model ?? '',
    year: v?.year?.toString() ?? '',
    plate: v?.plate ?? '',
    vin: v?.vin ?? '',
    mileage: v?.mileage?.toString() ?? '',
    engine: v?.engine ?? '',
    transmission: v?.transmission ?? '',
  }
}

export const BookingDetail = forwardRef<
  BookingDetailHandle,
  {
    booking: AdminBooking
    masters: adminApi.Employee[]
    canManage: boolean
    canDelete: boolean
    canReschedule: boolean
    isMaster: boolean
    onStatus: (status: BookingStatus) => void
    onMaster: (masterId: string) => void
    onReschedule: (date: string, time: string) => Promise<void>
    onDelete: () => void
    onCommentSave: (comment: string) => Promise<void>
    onVehicleSave: (patch: adminApi.BookingVehiclePatch) => Promise<void>
    onClose: () => void
  }
>(function BookingDetail(
  { booking, masters, canManage, canDelete, canReschedule, isMaster, onStatus, onMaster, onReschedule, onDelete, onCommentSave, onVehicleSave, onClose },
  ref,
) {
  const visibleStatuses = isMaster ? MASTER_QUICK_STATUSES : QUICK_STATUSES
  const [panel, setPanel] = useState<'chat' | 'notes'>(booking.hasUnreadMessage ? 'chat' : 'notes')
  const [rescheduling, setRescheduling] = useState(false)
  const [extraFieldsOpen, setExtraFieldsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  const { data: notes, loading: notesLoading, reload: reloadNotes } = useAsync(
    () => adminApi.getBookingNotes(booking.id),
    [booking.id],
  )
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)

  async function submitNote() {
    const body = draft.trim()
    if (!body) return
    setSending(true)
    try {
      await adminApi.addBookingNote(booking.id, body)
      setDraft('')
      reloadNotes()
    } finally {
      setSending(false)
    }
  }

  const [copied, setCopied] = useState(false)
  function copyPhone() {
    navigator.clipboard.writeText(booking.contactPhone).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  // ---- editable comment + vehicle (dirty-tracked, saved together via the footer button) ----
  const [commentDraft, setCommentDraft] = useState(booking.comment ?? '')
  const [vehicleDraft, setVehicleDraft] = useState<VehicleDraft>(() => vehicleToDraft(booking.vehicle))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const commentDirty = commentDraft !== (booking.comment ?? '')
  const baselineVehicle = vehicleToDraft(booking.vehicle)
  const vehicleDirty = (Object.keys(vehicleDraft) as (keyof VehicleDraft)[]).some((k) => vehicleDraft[k] !== baselineVehicle[k])
  const dirty = commentDirty || vehicleDirty

  async function handleSave() {
    setSaving(true)
    try {
      if (commentDirty) await onCommentSave(commentDraft)
      if (vehicleDirty) {
        await onVehicleSave({
          make: vehicleDraft.make || undefined,
          model: vehicleDraft.model || undefined,
          year: vehicleDraft.year ? Number(vehicleDraft.year) : undefined,
          plate: vehicleDraft.plate || undefined,
          vin: vehicleDraft.vin || undefined,
          mileage: vehicleDraft.mileage ? Number(vehicleDraft.mileage) : undefined,
          engine: vehicleDraft.engine || undefined,
          transmission: vehicleDraft.transmission || undefined,
        })
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    } finally {
      setSaving(false)
    }
  }

  useImperativeHandle(ref, () => ({ hasUnsavedChanges: () => dirty, save: handleSave }))

  const { data: history, loading: historyLoading } = useAsync(
    () => (historyOpen ? adminApi.getClientHistory(booking.userId) : Promise.resolve(null)),
    [historyOpen, booking.userId],
  )

  const inputCls = 'w-full rounded-lg border border-graphite-200 px-2.5 py-1.5 text-sm outline-none focus:border-graphite-950'
  const labelCls = 'block text-[11px] text-graphite-400'

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-graphite-100 px-6 py-4">
        <div>
          <p className="text-lg font-semibold capitalize text-graphite-950">{formatDate(booking.date)} · {booking.time}</p>
          {booking.shopName && <p className="text-sm text-graphite-400">{booking.shopName}</p>}
        </div>
        <button onClick={onClose} aria-label="Закрыть" className="rounded-full p-2 text-graphite-500 hover:bg-graphite-100 hover:text-graphite-950">
          <Icon name="close" size={20} />
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-graphite-100 overflow-hidden lg:grid-cols-[260px_1fr_340px] lg:divide-x lg:divide-y-0">
        {/* Left: employee, schedule, actions, pinned fields */}
        <div className="space-y-5 overflow-y-auto px-5 py-5">
          <div>
            <div className="flex items-center gap-2.5">
              <AAvatar label={booking.masterName ?? '—'} size={36} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-graphite-950">{booking.masterName ?? 'Не назначен'}</p>
                <p className="text-xs text-graphite-400">Мастер</p>
              </div>
            </div>
            <p className="mt-3 text-sm text-graphite-950">{formatDate(booking.date)}</p>
            <p className="text-xs text-graphite-500">
              {booking.time}{booking.serviceDurationMinutes ? ` · ${booking.serviceDurationMinutes} мин` : ''}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {visibleStatuses.map((s) => (
              <button
                key={s}
                onClick={() => onStatus(s)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  booking.status === s
                    ? `${STATUS_SOLID_BORDER[s]} bg-graphite-950 text-white`
                    : 'border-graphite-200 text-graphite-600 hover:border-graphite-400',
                )}
              >
                {STATUS_LABELS[s]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => onStatus('completed')}
              disabled={booking.status === 'completed'}
              className={cn(
                'flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-default',
                booking.status === 'completed'
                  ? 'border-success bg-success/10 text-success'
                  : 'border-graphite-200 text-graphite-600 hover:border-success hover:text-success',
              )}
            >
              <Icon name="check" size={14} />
              Завершить
            </button>
            {!isMaster && (
              <button
                onClick={() => {
                  if (booking.status === 'cancelled') return
                  if (confirm('Отменить запись? Клиент увидит статус «Отменена».')) onStatus('cancelled')
                }}
                disabled={booking.status === 'cancelled'}
                className={cn(
                  'flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-default',
                  booking.status === 'cancelled'
                    ? 'border-danger bg-danger/10 text-danger'
                    : 'border-graphite-200 text-graphite-600 hover:border-danger hover:text-danger',
                )}
              >
                <Icon name="close" size={14} />
                Отменить
              </button>
            )}
          </div>

          {canReschedule && (
            <button
              onClick={() => setRescheduling((r) => !r)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-graphite-200 py-2.5 text-sm font-medium text-graphite-700 hover:border-graphite-400"
            >
              <Icon name="calendar" size={15} />
              Перенести запись
            </button>
          )}
          {rescheduling && (
            <RescheduleForm
              booking={booking}
              onReschedule={async (date, time) => {
                await onReschedule(date, time)
                setRescheduling(false)
              }}
              onCancel={() => setRescheduling(false)}
            />
          )}

          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Закреплённые поля</h4>
            <div className="mt-2 space-y-3 rounded-xl bg-graphite-50 p-3">
              <div>
                <label className={labelCls}>Комментарий к записи</label>
                <textarea
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  rows={3}
                  disabled={isMaster}
                  placeholder="Без комментария"
                  className="mt-1 w-full resize-y rounded-lg border border-graphite-200 bg-white px-2.5 py-2 text-sm outline-none focus:border-graphite-950 disabled:bg-graphite-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>Марка</label>
                  <input className={inputCls} value={vehicleDraft.make} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, make: e.target.value }))} />
                </div>
                <div>
                  <label className={labelCls}>Модель</label>
                  <input className={inputCls} value={vehicleDraft.model} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, model: e.target.value }))} />
                </div>
                <div>
                  <label className={labelCls}>Год выпуска</label>
                  <input className={inputCls} value={vehicleDraft.year} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, year: e.target.value.replace(/\D/g, '') }))} />
                </div>
                <div>
                  <label className={labelCls}>Госномер</label>
                  <input className={inputCls} value={vehicleDraft.plate} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, plate: e.target.value }))} />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <button
              onClick={() => setExtraFieldsOpen((o) => !o)}
              className="flex w-full items-center justify-between rounded-xl border border-graphite-200 px-3.5 py-2.5 text-sm font-medium text-graphite-700 hover:border-graphite-400"
            >
              Расширенные поля
              <Icon name={extraFieldsOpen ? 'chevronDown' : 'chevronRight'} size={15} />
            </button>
            {extraFieldsOpen && (
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-graphite-50 p-3">
                <div>
                  <label className={labelCls}>VIN</label>
                  <input className={inputCls} value={vehicleDraft.vin} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, vin: e.target.value }))} />
                </div>
                <div>
                  <label className={labelCls}>Пробег, км</label>
                  <input className={inputCls} value={vehicleDraft.mileage} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, mileage: e.target.value.replace(/\D/g, '') }))} />
                </div>
                <div>
                  <label className={labelCls}>Двигатель</label>
                  <input className={inputCls} value={vehicleDraft.engine} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, engine: e.target.value }))} />
                </div>
                <div>
                  <label className={labelCls}>Коробка передач</label>
                  <input className={inputCls} value={vehicleDraft.transmission} disabled={isMaster} onChange={(e) => setVehicleDraft((d) => ({ ...d, transmission: e.target.value }))} />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Middle: service + master + chat/notes */}
        <div className="flex min-h-0 flex-col overflow-hidden">
          <div className="shrink-0 space-y-5 px-5 py-5">
            <div className="rounded-xl border border-graphite-100 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[15px] font-medium text-graphite-950">{booking.serviceTitle ?? 'Услуга'}</p>
                  {booking.serviceDurationMinutes && (
                    <p className="text-xs text-graphite-400">{booking.serviceDurationMinutes} мин</p>
                  )}
                </div>
                {booking.servicePriceFrom !== undefined && (
                  <span className="text-[15px] font-semibold text-graphite-950">от {formatPrice(booking.servicePriceFrom)}</span>
                )}
              </div>
              {booking.servicePriceFrom !== undefined && (
                <div className="mt-3 flex items-center justify-between border-t border-graphite-100 pt-3">
                  <span className="text-sm text-graphite-500">К оплате</span>
                  <span className="text-xl font-semibold text-graphite-950">{formatPrice(booking.servicePriceFrom)}</span>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Мастер</h4>
              {canManage ? (
                <select
                  value={booking.masterId ?? ''}
                  onChange={(e) => onMaster(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-graphite-200 px-3.5 py-2.5 text-sm outline-none focus:border-graphite-950"
                >
                  <option value="">Не назначен</option>
                  {masters.map((m) => (
                    <option key={m.id} value={m.id}>{m.fullName ?? m.username}</option>
                  ))}
                </select>
              ) : (
                <p className="mt-1.5 text-[15px] text-graphite-950">{booking.masterName ?? '—'}</p>
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col border-t border-graphite-100 px-5 py-4">
            <div className="flex shrink-0 gap-1.5">
              <button
                onClick={() => setPanel('chat')}
                className={cn(
                  'flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors',
                  panel === 'chat'
                    ? 'bg-graphite-950 text-white'
                    : booking.unreadCount > 0
                      ? 'bg-accent/10 text-accent hover:bg-accent/20'
                      : 'bg-graphite-100 text-graphite-600 hover:bg-graphite-200',
                )}
              >
                <Icon name="send" size={14} />
                Чат с клиентом
                {booking.unreadCount > 0 && (
                  <span className={cn('rounded-full px-1.5 text-[10px] font-bold', panel === 'chat' ? 'bg-white/20' : 'bg-accent text-white')}>
                    {booking.unreadCount}
                  </span>
                )}
              </button>
              <button
                onClick={() => setPanel('notes')}
                className={cn(
                  'rounded-full px-4 py-2 text-sm font-medium',
                  panel === 'notes' ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600 hover:bg-graphite-200',
                )}
              >
                Заметки персонала
              </button>
            </div>

            {panel === 'chat' ? (
              <div className="mt-3 min-h-0 flex-1 overflow-hidden">
                <ChatThread
                  selfType="staff"
                  fetchMessages={() => adminApi.getBookingMessages(booking.id)}
                  sendMessage={(body, attachment) => adminApi.sendBookingMessage(booking.id, body, attachment)}
                  uploadFile={(file) => adminApi.uploadBookingChatFile(booking.id, file)}
                  emptyLabel="Сообщений от клиента пока нет"
                  placeholder="Ответить клиенту…"
                />
              </div>
            ) : (
              <>
                <p className="mt-0.5 shrink-0 text-xs text-graphite-400">Видны только сотрудникам, клиенту не отправляются</p>
                <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
                  {notesLoading ? (
                    <p className="text-sm text-graphite-400">Загрузка…</p>
                  ) : notes && notes.length > 0 ? (
                    notes.map((n) => (
                      <div key={n.id} className="rounded-xl bg-graphite-50 px-3 py-2">
                        <p className="text-sm text-graphite-950">{n.body}</p>
                        <p className="mt-1 text-xs text-graphite-400">
                          {n.authorName ?? 'Сотрудник'} · {new Date(n.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-graphite-400">Заметок пока нет</p>
                  )}
                </div>

                <div className="mt-3 flex shrink-0 gap-2">
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && submitNote()}
                    placeholder="Добавить заметку…"
                    className="h-10 flex-1 rounded-xl border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
                  />
                  <Button onClick={submitNote} loading={sending} disabled={!draft.trim()}>
                    Отправить
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right: client */}
        <div className="space-y-5 overflow-y-auto px-5 py-5">
          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Клиент</h4>
            <p className="mt-1.5 text-[15px] font-medium text-graphite-950">{booking.contactName || booking.userEmail}</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <a href={`tel:${booking.contactPhone}`} className="text-sm text-graphite-500 hover:text-accent">{booking.contactPhone}</a>
              <button onClick={copyPhone} title="Скопировать" className="rounded-md p-1 text-graphite-400 hover:bg-graphite-100 hover:text-graphite-700">
                <Icon name={copied ? 'check' : 'copy'} size={13} />
              </button>
            </div>
          </div>

          <button
            onClick={() => setHistoryOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-xl border border-graphite-200 px-3.5 py-2.5 text-sm font-medium text-graphite-700 hover:border-graphite-400"
          >
            История посещений
            <Icon name={historyOpen ? 'chevronDown' : 'chevronRight'} size={15} />
          </button>
          {historyOpen && (
            <div className="space-y-1.5">
              {historyLoading ? (
                <p className="text-sm text-graphite-400">Загрузка…</p>
              ) : history && history.length > 0 ? (
                history.map((h) => (
                  <div key={h.id} className="rounded-xl bg-graphite-50 px-3 py-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-graphite-950">{formatDate(h.date)} · {h.time}</span>
                      {h.servicePriceFrom !== undefined && <span className="text-graphite-500">от {formatPrice(h.servicePriceFrom)}</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-graphite-500">
                      {h.serviceTitle ?? 'Услуга'} · {STATUS_LABELS[h.status]}{h.masterName ? ` · ${h.masterName}` : ''}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-sm text-graphite-400">Истории посещений пока нет</p>
              )}
            </div>
          )}

          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Статистика</h4>
            <div className="mt-1.5">
              <ClientStatsPanel userId={booking.userId} />
            </div>
          </div>

          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Данные записи</h4>
            <p className="mt-1.5 text-sm text-graphite-950">
              Создана {new Date(booking.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
            </p>
            <p className="text-xs text-graphite-400">ID: {booking.id}</p>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-graphite-100 px-6 py-4">
        {canDelete ? (
          <button onClick={onDelete} className="flex items-center gap-1.5 text-sm font-medium text-danger hover:underline">
            <Icon name="trash" size={16} />
            Удалить запись
          </button>
        ) : <span />}
        <Button onClick={handleSave} loading={saving} disabled={!dirty || saving}>
          {saved ? 'Сохранено' : saving ? 'Сохранение…' : 'Сохранить запись'}
        </Button>
      </div>
    </div>
  )
})
