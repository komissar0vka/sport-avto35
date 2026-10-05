import { Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { VehicleCard } from '../../components/features/VehicleCard'
import { EmptyState } from '../../components/ui/EmptyState'
import { CardRowSkeleton } from '../../components/ui/Skeleton'
import { useActiveVehicle } from '../../hooks/useActiveVehicle'
import { useAsync } from '../../hooks/useAsync'
import { vehiclesApi } from '../../api'

const ADAPTED_LINKS = [
  { slug: 'parts', label: 'Запчасти', icon: 'wrench' as const },
  { slug: 'to-parts', label: 'ТО', icon: 'clock' as const },
  { slug: 'oils', label: 'Масла', icon: 'car' as const },
  { slug: 'tires', label: 'Шины', icon: 'car' as const },
  { slug: 'accessories', label: 'Аксессуары', icon: 'bag' as const },
]

export default function AutoPage() {
  const { activeVehicle, activeVehicleId, setActiveVehicle } = useActiveVehicle()
  const { data: vehicles, loading } = useAsync(() => vehiclesApi.getMyVehicles(), [])

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Мой автомобиль' }]} />
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-bold text-graphite-950 sm:text-4xl">Мой автомобиль</h1>
        <Link to="/auto/select">
          <Button icon={<Icon name="plus" size={17} />}>Добавить автомобиль</Button>
        </Link>
      </div>

      {activeVehicle && (
        <div className="mt-8 rounded-2xl border border-graphite-100 bg-graphite-50 p-5">
          <p className="text-sm font-medium text-graphite-500">Активный автомобиль — каталог адаптирован под него</p>
          <h2 className="mt-1 text-xl font-bold text-graphite-950">
            {activeVehicle.make} {activeVehicle.model} · {activeVehicle.year}
          </h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {ADAPTED_LINKS.map((l) => (
              <Link
                key={l.slug}
                to={`/catalog/${l.slug}`}
                className="flex items-center gap-1.5 rounded-full border border-graphite-200 bg-white px-3.5 py-2 text-sm font-medium text-graphite-700 hover:border-graphite-950"
              >
                <Icon name={l.icon} size={15} /> {l.label}
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="mt-10">
        <h2 className="mb-4 text-xl font-bold text-graphite-950">Мои автомобили</h2>
        {loading || !vehicles ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 2 }).map((_, i) => (
              <CardRowSkeleton key={i} />
            ))}
          </div>
        ) : vehicles.length === 0 ? (
          <EmptyState
            icon="car"
            title="У вас пока нет автомобилей"
            description="Добавьте автомобиль, чтобы каталог и сервис подбирали для него подходящие товары и услуги."
            action={
              <Link to="/auto/select">
                <Button>Добавить автомобиль</Button>
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {vehicles.map((v) => (
              <VehicleCard key={v.id} vehicle={v} active={v.id === activeVehicleId} onSelect={setActiveVehicle} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
