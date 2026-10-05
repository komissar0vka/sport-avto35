import { useEffect, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Icon } from '../../components/ui/Icon'
import { cn } from '../../utils/cn'
import { useAsync } from '../../hooks/useAsync'
import { vehiclesApi, serviceApi, shopsApi } from '../../api'
import { useVehicleStore } from '../../store/useVehicleStore'
import { useAuthStore } from '../../store/useAuthStore'
import { useToastStore } from '../../store/useToastStore'
import { formatPrice } from '../../utils/format'
import type { Booking } from '../../types'

const STEPS = ['Автомобиль', 'Сервис', 'Услуга', 'Дата и время', 'Контакты', 'Готово']

function nextDays(n: number) {
  const today = new Date()
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(today)
    d.setDate(d.getDate() + i)
    return d.toISOString().slice(0, 10)
  })
}

export default function ServiceBookingPage() {
  const [params] = useSearchParams()
  const [step, setStep] = useState(0)
  const [vehicleId, setVehicleId] = useState<string | null>(useVehicleStore.getState().activeVehicleId)
  const [serviceId, setServiceId] = useState<string | null>(null)
  const [shopId, setShopId] = useState<string | null>(null)
  const [date, setDate] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [masterId, setMasterId] = useState<string | null>(null)
  const authUser = useAuthStore((s) => s.user)
  const [name, setName] = useState(authUser?.name ?? '')
  const [phone, setPhone] = useState(authUser?.phone ?? '')
  const [editingContacts, setEditingContacts] = useState(!authUser)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [booking, setBooking] = useState<Booking | null>(null)
  const pushToast = useToastStore((s) => s.push)

  const { data: vehicles } = useAsync(() => vehiclesApi.getMyVehicles(), [])
  const { data: services } = useAsync(() => serviceApi.getServices({ shopId: shopId ?? undefined }), [shopId])
  const { data: shops } = useAsync(() => shopsApi.getShops(), [])
  const { data: slotsResult, loading: slotsLoading } = useAsync(
    () =>
      shopId && serviceId && date
        ? serviceApi.getAvailableSlots(shopId, serviceId, date, masterId ?? undefined)
        : Promise.resolve({ slots: [], masters: [] }),
    [shopId, serviceId, date, masterId],
  )
  const slots = slotsResult?.slots ?? []
  const masters = slotsResult?.masters ?? []

  useEffect(() => {
    const preselect = params.get('service')
    if (preselect && services) {
      const found = services.find((s) => s.slug === preselect)
      if (found) setServiceId(found.id)
    }
  }, [params, services])

  // Services differ per branch — drop a picked service the newly chosen branch doesn't offer.
  useEffect(() => {
    if (services && serviceId && !services.some((s) => s.id === serviceId)) setServiceId(null)
  }, [services, serviceId])

  // How far ahead the chosen branch accepts bookings (sto. «Филиал» settings; default a week).
  const horizon = shops?.find((s) => s.id === shopId)?.bookingHorizonDays ?? 7
  const days = nextDays(horizon)

  function goNext() {
    setStep((s) => Math.min(STEPS.length - 1, s + 1))
  }

  async function handleSubmit() {
    if (!vehicleId || !serviceId || !shopId || !date || !time || !name || !phone) return
    setSubmitting(true)
    const result = await serviceApi.createBooking({
      vehicleId,
      serviceId,
      shopId,
      date,
      time,
      contactName: name,
      contactPhone: phone,
      comment,
      masterId: masterId ?? undefined,
    })
    setBooking(result)
    setSubmitting(false)
    pushToast('Заявка на запись отправлена')
    goNext()
  }

  const canProceed = [
    !!vehicleId,
    !!shopId,
    !!serviceId,
    !!date && !!time,
    !!name && !!phone && !!comment.trim(),
  ]

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Автосервис', to: '/service' }, { label: 'Запись' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Онлайн-запись в сервис</h1>

      <div className="mt-6 flex gap-2 overflow-x-auto">
        {STEPS.map((label, i) => (
          <div key={label} className={cn('flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium', i === step ? 'bg-graphite-950 text-white' : i < step ? 'bg-success/10 text-success' : 'bg-graphite-100 text-graphite-400')}>
            {i < step ? <Icon name="check" size={14} /> : <span>{i + 1}</span>}
            {label}
          </div>
        ))}
      </div>

      <div className="mt-8 max-w-xl">
        {step === 0 && (
          <div>
            <h2 className="mb-4 text-lg font-semibold text-graphite-950">Выберите автомобиль</h2>
            <div className="space-y-2">
              {(vehicles ?? []).map((v) => (
                <button
                  key={v.id}
                  onClick={() => setVehicleId(v.id)}
                  className={cn('flex w-full items-center justify-between rounded-xl border p-4 text-left', vehicleId === v.id ? 'border-accent ring-1 ring-accent' : 'border-graphite-200 hover:border-graphite-400')}
                >
                  <span>
                    <span className="block font-medium text-graphite-950">{v.make} {v.model}</span>
                    <span className="block text-sm text-graphite-500">{v.year} · {v.engine}</span>
                  </span>
                  {vehicleId === v.id && <Icon name="check" size={18} className="text-accent" />}
                </button>
              ))}
              <Link to="/auto/select" className="block rounded-xl border border-dashed border-graphite-300 p-4 text-center text-sm font-medium text-graphite-500 hover:border-graphite-950 hover:text-graphite-950">
                + Добавить другой автомобиль
              </Link>
            </div>
          </div>
        )}

        {step === 1 && (
          <div>
            <h2 className="mb-4 text-lg font-semibold text-graphite-950">Выберите сервис</h2>
            <div className="space-y-2">
              {(shops ?? []).filter((s) => s.type !== 'store' && s.onlineBookingEnabled !== false).map((s) => (
                <button
                  key={s.id}
                  onClick={() => setShopId(s.id)}
                  className={cn('flex w-full items-center justify-between rounded-xl border p-4 text-left', shopId === s.id ? 'border-accent ring-1 ring-accent' : 'border-graphite-200 hover:border-graphite-400')}
                >
                  <span>
                    <span className="block font-medium text-graphite-950">{s.name}</span>
                    <span className="block text-sm text-graphite-500">{s.address}</span>
                  </span>
                  {shopId === s.id && <Icon name="check" size={18} className="text-accent" />}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <h2 className="mb-4 text-lg font-semibold text-graphite-950">Выберите услугу</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(services ?? []).map((s) => (
                <button
                  key={s.id}
                  onClick={() => setServiceId(s.id)}
                  className={cn('rounded-xl border p-4 text-left', serviceId === s.id ? 'border-accent ring-1 ring-accent' : 'border-graphite-200 hover:border-graphite-400')}
                >
                  <span className="block font-medium text-graphite-950">{s.title}</span>
                  <span className="mt-0.5 block text-sm text-graphite-500">от {formatPrice(s.priceFrom)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 3 && (
          <div>
            <h2 className="mb-4 text-lg font-semibold text-graphite-950">Выберите дату</h2>
            <div className="scrollbar-none flex gap-2 overflow-x-auto pb-2">
              {days.map((d) => {
                const dateObj = new Date(d)
                return (
                  <button
                    key={d}
                    onClick={() => {
                      setDate(d)
                      setTime(null)
                      setMasterId(null)
                    }}
                    className={cn('flex w-16 shrink-0 flex-col items-center rounded-xl border py-2.5', date === d ? 'border-accent bg-accent/5 text-accent' : 'border-graphite-200 text-graphite-700 hover:border-graphite-400')}
                  >
                    <span className="text-xs">{dateObj.toLocaleDateString('ru-RU', { weekday: 'short' })}</span>
                    <span className="text-lg font-semibold">{dateObj.getDate()}</span>
                  </button>
                )
              })}
            </div>

            {date && masters.length > 0 && (
              <div className="mt-6">
                <h3 className="mb-3 text-sm font-semibold text-graphite-950">Мастер</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setMasterId(null)
                      setTime(null)
                    }}
                    className={cn('rounded-full border px-3.5 py-2 text-sm font-medium', masterId === null ? 'border-accent bg-accent/5 text-accent' : 'border-graphite-200 text-graphite-700 hover:border-graphite-400')}
                  >
                    Любой мастер
                  </button>
                  {masters.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        setMasterId(m.id)
                        setTime(null)
                      }}
                      className={cn('rounded-full border px-3.5 py-2 text-sm font-medium', masterId === m.id ? 'border-accent bg-accent/5 text-accent' : 'border-graphite-200 text-graphite-700 hover:border-graphite-400')}
                    >
                      {m.fullName ?? 'Мастер'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {date && (
              <div className="mt-6">
                <h3 className="mb-3 text-sm font-semibold text-graphite-950">Доступное время</h3>
                {slotsLoading ? (
                  <p className="text-sm text-graphite-400">Проверяем свободные слоты…</p>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {(slots ?? []).map((slot) => (
                      <button
                        key={slot.time}
                        disabled={!slot.available}
                        onClick={() => setTime(slot.time)}
                        className={cn(
                          'rounded-xl border py-2.5 text-sm font-medium',
                          !slot.available && 'cursor-not-allowed border-graphite-100 text-graphite-300 line-through',
                          slot.available && time === slot.time && 'border-accent bg-accent/5 text-accent',
                          slot.available && time !== slot.time && 'border-graphite-200 text-graphite-700 hover:border-graphite-400',
                        )}
                      >
                        {slot.time}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-graphite-950">Контактные данные</h2>

            {authUser && !editingContacts ? (
              <div className="rounded-xl border border-graphite-200 p-4">
                <p className="text-sm text-graphite-500">Записываем на эти контакты?</p>
                <p className="mt-1 font-medium text-graphite-950">{name || authUser.name}</p>
                <p className="text-graphite-700">{phone || authUser.phone}</p>
                <div className="mt-4 flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      setName(authUser.name ?? '')
                      setPhone(authUser.phone ?? '')
                    }}
                  >
                    Да, верно
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditingContacts(true)}>
                    Нет, изменить
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <Input label="Ваше имя" value={name} onChange={(e) => setName(e.target.value)} placeholder="Александр" />
                <Input label="Телефон" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 (900) 000-00-00" />
                {authUser && (
                  <button
                    type="button"
                    onClick={() => setEditingContacts(false)}
                    className="text-sm font-medium text-accent hover:text-accent-dark"
                  >
                    ← Использовать данные профиля
                  </button>
                )}
              </>
            )}

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-graphite-700">Комментарий</span>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
                className="w-full rounded-xl border border-graphite-200 p-3 text-[15px] focus:border-graphite-950 focus:outline-none"
                placeholder="Например: стук в передней подвеске — расскажите, что случилось с автомобилем"
              />
              <span className="mt-1 block text-xs text-graphite-400">Обязательно — так мастер сможет подготовиться к вашему визиту</span>
            </label>
          </div>
        )}

        {step === 5 && booking && (
          <div className="rounded-2xl border border-success/30 bg-success/5 p-6 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-success">
              <Icon name="checkCircle" size={28} />
            </div>
            <h2 className="text-xl font-bold text-graphite-950">Заявка на запись принята</h2>
            <p className="mt-2 text-graphite-600">
              {date && new Date(date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} в {time}
            </p>
            <p className="mt-1 text-sm text-graphite-400">Менеджер подтвердит время в ближайшее время</p>
            <Link to="/account/bookings">
              <Button className="mt-5" fullWidth>
                Мои записи
              </Button>
            </Link>
          </div>
        )}

        {step < 5 && (
          <div className="mt-8 flex gap-3">
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep((s) => s - 1)}>
                Назад
              </Button>
            )}
            {step < 4 ? (
              <Button className="flex-1" disabled={!canProceed[step]} onClick={goNext}>
                Далее
              </Button>
            ) : (
              <Button className="flex-1" loading={submitting} disabled={!canProceed[4]} onClick={handleSubmit}>
                Подтвердить запись
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
