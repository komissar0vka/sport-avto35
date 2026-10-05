import { useParams, Link, useNavigate } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { Badge } from '../../components/ui/Badge'
import { ErrorState } from '../../components/ui/ErrorState'
import { useAsync } from '../../hooks/useAsync'
import { vehiclesApi, serviceApi } from '../../api'
import { useVehicleStore } from '../../store/useVehicleStore'
import { useToastStore } from '../../store/useToastStore'
import { formatMileage, formatDate } from '../../utils/format'

export default function AutoDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const pushToast = useToastStore((s) => s.push)
  const { data: vehicle, loading, error } = useAsync(() => vehiclesApi.getVehicle(id), [id])
  const { data: history } = useAsync(() => serviceApi.getServiceHistory(id), [id])
  const activeVehicleId = useVehicleStore((s) => s.activeVehicleId)
  const setActiveVehicle = useVehicleStore((s) => s.setActiveVehicle)

  if (loading) return <div className="container-page py-16 text-graphite-400">Загрузка…</div>
  if (error || !vehicle) return <div className="container-page py-16"><ErrorState message="Автомобиль не найден" /></div>

  const isActive = vehicle.id === activeVehicleId

  async function handleRemove() {
    await vehiclesApi.removeVehicle(vehicle!.id)
    pushToast('Автомобиль удалён')
    navigate('/auto')
  }

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Мой автомобиль', to: '/auto' }, { label: `${vehicle.make} ${vehicle.model}` }]} />

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_320px]">
        <div>
          {vehicle.image && vehicle.image !== '/img/car-generic.jpg' ? (
            <img src={vehicle.image} alt={`${vehicle.make} ${vehicle.model}`} className="h-64 w-full rounded-2xl object-cover sm:h-80" />
          ) : (
            <ImagePlaceholder seed={vehicle.id} icon="car" className="h-64 w-full rounded-2xl sm:h-80" />
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-graphite-950 sm:text-3xl">
                {vehicle.make} {vehicle.model} {vehicle.generation}
              </h1>
              <p className="mt-1 text-graphite-500">
                {vehicle.year} · {vehicle.engine} · {vehicle.transmission}
              </p>
            </div>
            {isActive ? (
              <Badge variant="accent">Активный автомобиль</Badge>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setActiveVehicle(vehicle.id)}>
                Сделать активным
              </Button>
            )}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Пробег', value: formatMileage(vehicle.mileage) },
              { label: 'VIN', value: vehicle.vin ?? '—' },
              { label: 'Госномер', value: vehicle.plate ?? '—' },
              { label: 'КПП', value: vehicle.transmission },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-graphite-50 p-3.5">
                <p className="text-xs text-graphite-500">{item.label}</p>
                <p className="mt-0.5 truncate text-sm font-semibold text-graphite-950">{item.value}</p>
              </div>
            ))}
          </div>

          <div className="mt-10">
            <h2 className="mb-4 text-xl font-bold text-graphite-950">История обслуживания</h2>
            {history?.length ? (
              <div className="space-y-3">
                {history.map((h) => (
                  <div key={h.id} className="rounded-2xl border border-graphite-100 p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-graphite-950">{formatDate(h.date)}</span>
                      <span className="text-sm text-graphite-500">{h.shopName}</span>
                    </div>
                    <p className="mt-1 text-sm text-graphite-600">{h.works.join(', ')}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-graphite-400">История обслуживания пока пуста.</p>
            )}
            <Link to="/account/service-history" className="mt-3 inline-block text-sm font-medium text-accent hover:text-accent-dark">
              Вся история обслуживания →
            </Link>
          </div>

          <button onClick={handleRemove} className="mt-10 flex items-center gap-1.5 text-sm font-medium text-danger hover:text-danger/80">
            <Icon name="trash" size={15} /> Удалить автомобиль
          </button>
        </div>

        <aside className="space-y-4">
          {vehicle.nextServiceKm != null && (
            <div className="rounded-2xl border border-graphite-100 bg-graphite-50 p-5">
              <p className="text-sm font-medium text-graphite-500">Следующее ТО</p>
              <p className="mt-1 text-2xl font-bold text-graphite-950">через {vehicle.nextServiceKm.toLocaleString('ru-RU')} км</p>
              {vehicle.nextServiceDate && <p className="mt-0.5 text-sm text-graphite-500">Ориентировочно {formatDate(vehicle.nextServiceDate)}</p>}
              <Link to="/service/booking">
                <Button fullWidth className="mt-4">
                  Записаться на ТО
                </Button>
              </Link>
            </div>
          )}

          <div className="rounded-2xl border border-graphite-100 p-5">
            <p className="mb-3 text-sm font-semibold text-graphite-950">Подобрать для этого автомобиля</p>
            <div className="flex flex-col gap-2">
              {[
                { slug: 'parts', label: 'Запчасти' },
                { slug: 'to-parts', label: 'Запчасти для ТО' },
                { slug: 'oils', label: 'Масла и жидкости' },
                { slug: 'tires', label: 'Шины' },
              ].map((c) => (
                <Link key={c.slug} to={`/catalog/${c.slug}`} className="flex items-center justify-between rounded-xl border border-graphite-100 px-3.5 py-2.5 text-sm text-graphite-700 hover:border-graphite-950">
                  {c.label} <Icon name="chevronRight" size={15} />
                </Link>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
