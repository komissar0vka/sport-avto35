import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AccountLayout } from '../../components/layout/AccountLayout'
import { EmptyState } from '../../components/ui/EmptyState'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Icon } from '../../components/ui/Icon'
import { Drawer } from '../../components/ui/Drawer'
import { ChatThread } from '../../components/features/ChatThread'
import { useAsync } from '../../hooks/useAsync'
import { serviceApi, shopsApi, vehiclesApi } from '../../api'
import { formatDate, formatPrice } from '../../utils/format'
import type { Booking } from '../../types'

const STATUS_LABELS: Record<Booking['status'], string> = {
  pending: 'Ожидает',
  confirmed: 'Подтверждена',
  arrived: 'Вы пришли',
  in_progress: 'В работе',
  no_show: 'Не пришли',
  completed: 'Выполнена',
  cancelled: 'Отменена',
}
const STATUS_VARIANT: Record<Booking['status'], 'neutral' | 'success' | 'warning' | 'danger'> = {
  pending: 'warning',
  confirmed: 'success',
  arrived: 'success',
  in_progress: 'success',
  no_show: 'danger',
  completed: 'success',
  cancelled: 'danger',
}

export default function AccountBookingsPage() {
  const { data: bookings, loading } = useAsync(() => serviceApi.getMyBookings(), [])
  const { data: services } = useAsync(() => serviceApi.getServices({ all: true }), [])
  const { data: shops } = useAsync(() => shopsApi.getShops(), [])
  const { data: vehicles } = useAsync(() => vehiclesApi.getMyVehicles(), [])
  const [openBookingId, setOpenBookingId] = useState<string | null>(null)
  const openBooking = bookings?.find((b) => b.id === openBookingId) ?? null
  const openService = services?.find((s) => s.id === openBooking?.serviceId)
  const openShop = shops?.find((s) => s.id === openBooking?.shopId)
  const openVehicle = vehicles?.find((v) => v.id === openBooking?.vehicleId)

  return (
    <AccountLayout>
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-graphite-950">Записи в сервис</h2>
        <Link to="/service/booking">
          <Button icon={<Icon name="plus" size={16} />} className="shadow-lg shadow-accent/30 hover:shadow-xl hover:shadow-accent/40">
            Записаться
          </Button>
        </Link>
      </div>
      <div className="mt-6 space-y-4">
        {loading ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : bookings?.length ? (
          bookings.map((b) => {
            const service = services?.find((s) => s.id === b.serviceId)
            const shop = shops?.find((s) => s.id === b.shopId)
            const vehicle = vehicles?.find((v) => v.id === b.vehicleId)
            return (
              <button
                key={b.id}
                onClick={() => setOpenBookingId(b.id)}
                className="flex w-full flex-col gap-3 rounded-2xl border border-graphite-100 p-5 text-left hover:border-graphite-300 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[17px] font-semibold text-graphite-950">{service?.title ?? 'Услуга'}</span>
                    {b.hasUnreadMessage && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" title="Новое сообщение от сервиса" />}
                  </div>
                  <p className="mt-1 text-sm text-graphite-500">{formatDate(b.date)} в {b.time}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-graphite-500">
                    {shop && (
                      <span className="flex items-center gap-1">
                        <Icon name="mapPin" size={14} className="shrink-0 text-graphite-400" />
                        {shop.name}
                      </span>
                    )}
                    {vehicle && (
                      <span className="flex items-center gap-1">
                        <Icon name="car" size={14} className="shrink-0 text-graphite-400" />
                        {[vehicle.make, vehicle.model].filter(Boolean).join(' ')}
                      </span>
                    )}
                    {service?.priceFrom !== undefined && <span>от {formatPrice(service.priceFrom)}</span>}
                  </div>
                  {b.comment && <p className="mt-1.5 truncate text-sm text-graphite-400">«{b.comment}»</p>}
                </div>
                <Badge variant={STATUS_VARIANT[b.status] ?? 'neutral'}>{STATUS_LABELS[b.status] ?? b.status}</Badge>
              </button>
            )
          })
        ) : (
          <EmptyState icon="wrench" title="Записей пока нет" action={<Link to="/service/booking"><Button>Записаться</Button></Link>} />
        )}
      </div>

      <Drawer open={!!openBooking} onClose={() => setOpenBookingId(null)} title={openBooking ? `Запись на ${openBooking.time}` : ''}>
        {openBooking && (
          <BookingDrawerBody
            key={openBooking.id}
            booking={openBooking}
            service={openService}
            shop={openShop}
            vehicle={openVehicle}
          />
        )}
      </Drawer>
    </AccountLayout>
  )
}

// Chat used to be a section at the bottom of a growing info list — easy to miss, and it got
// pushed down further once shop/vehicle info was added above it. Tabbed like the staff-side
// drawer (AdminBookingsPage's BookingDetail) instead, defaulting straight to the chat tab when
// there's something unread, so "where's the chat" isn't a real question anymore.
function BookingDrawerBody({
  booking,
  service,
  shop,
  vehicle,
}: {
  booking: Booking
  service?: { title: string; priceFrom?: number; durationMinutes?: number }
  shop?: { name: string; address: string }
  vehicle?: { make?: string; model?: string; plate?: string }
}) {
  const [tab, setTab] = useState<'info' | 'chat'>(booking.hasUnreadMessage ? 'chat' : 'info')

  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 px-5 pt-4">
        <button
          onClick={() => setTab('info')}
          className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${tab === 'info' ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600 hover:bg-graphite-200'}`}
        >
          Информация
        </button>
        <button
          onClick={() => setTab('chat')}
          className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ${tab === 'chat' ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600 hover:bg-graphite-200'}`}
        >
          <Icon name="send" size={14} />
          Чат с сервисом
          {booking.unreadCount ? (
            <span className={`rounded-full px-1.5 text-[10px] font-bold ${tab === 'chat' ? 'bg-white/20' : 'bg-accent text-white'}`}>{booking.unreadCount}</span>
          ) : null}
        </button>
      </div>

      {tab === 'info' ? (
        <div className="space-y-4 px-5 py-4">
          <div className="flex items-center gap-2">
            <Badge variant={STATUS_VARIANT[booking.status] ?? 'neutral'}>{STATUS_LABELS[booking.status] ?? booking.status}</Badge>
          </div>
          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Услуга</h4>
            <p className="mt-1 text-[15px] text-graphite-950">
              {service?.title ?? '—'}
              {service?.priceFrom !== undefined && <span className="text-graphite-500"> · от {formatPrice(service.priceFrom)}</span>}
              {service?.durationMinutes !== undefined && <span className="text-graphite-500"> · {service.durationMinutes} мин</span>}
            </p>
          </div>
          <div>
            <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Дата и время</h4>
            <p className="mt-1 text-[15px] text-graphite-950">{formatDate(booking.date)} в {booking.time}</p>
          </div>
          {shop && (
            <div>
              <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Магазин / СТО</h4>
              <p className="mt-1 text-[15px] text-graphite-950">{shop.name}</p>
              <p className="text-sm text-graphite-500">{shop.address}</p>
            </div>
          )}
          {vehicle && (
            <div>
              <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Автомобиль</h4>
              <p className="mt-1 text-[15px] text-graphite-950">
                {[vehicle.make, vehicle.model].filter(Boolean).join(' ')}
                {vehicle.plate && <span className="text-graphite-500"> · {vehicle.plate}</span>}
              </p>
            </div>
          )}
          {booking.comment && (
            <div>
              <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Комментарий</h4>
              <p className="mt-1 whitespace-pre-wrap text-[15px] text-graphite-950">{booking.comment}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2 flex-1 overflow-hidden px-5 pb-4">
          <ChatThread
            selfType="customer"
            fetchMessages={() => serviceApi.getBookingMessages(booking.id)}
            sendMessage={(body, attachment) => serviceApi.sendBookingMessage(booking.id, body, attachment)}
            uploadFile={(file) => serviceApi.uploadBookingChatFile(booking.id, file)}
            emptyLabel="Напишите, если есть вопросы по записи"
            placeholder="Ваше сообщение…"
          />
        </div>
      )}
    </div>
  )
}
