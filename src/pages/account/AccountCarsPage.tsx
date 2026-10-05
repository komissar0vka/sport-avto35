import { Link } from 'react-router-dom'
import { AccountLayout } from '../../components/layout/AccountLayout'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { VehicleCard } from '../../components/features/VehicleCard'
import { EmptyState } from '../../components/ui/EmptyState'
import { useAsync } from '../../hooks/useAsync'
import { vehiclesApi } from '../../api'
import { useVehicleStore } from '../../store/useVehicleStore'

export default function AccountCarsPage() {
  const { data: vehicles, loading } = useAsync(() => vehiclesApi.getMyVehicles(), [])
  const activeVehicleId = useVehicleStore((s) => s.activeVehicleId)
  const setActiveVehicle = useVehicleStore((s) => s.setActiveVehicle)

  return (
    <AccountLayout>
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-graphite-950">Мои автомобили</h2>
        <Link to="/auto/select">
          <Button size="sm" icon={<Icon name="plus" size={15} />}>Добавить</Button>
        </Link>
      </div>

      <div className="mt-6">
        {loading ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : vehicles?.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {vehicles.map((v) => (
              <VehicleCard key={v.id} vehicle={v} active={v.id === activeVehicleId} onSelect={setActiveVehicle} />
            ))}
          </div>
        ) : (
          <EmptyState icon="car" title="Пока нет автомобилей" action={<Link to="/auto/select"><Button>Добавить автомобиль</Button></Link>} />
        )}
      </div>
    </AccountLayout>
  )
}
