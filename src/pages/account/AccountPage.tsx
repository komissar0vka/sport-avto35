import { Link } from 'react-router-dom'
import { AccountLayout } from '../../components/layout/AccountLayout'
import { Icon } from '../../components/ui/Icon'
import { Button } from '../../components/ui/Button'
import { VehicleCard } from '../../components/features/VehicleCard'
import { OrderCard } from '../../components/features/OrderCard'
import { useAsync } from '../../hooks/useAsync'
import { vehiclesApi, ordersApi, bonusesApi, serviceApi } from '../../api'
import { useVehicleStore } from '../../store/useVehicleStore'
import { useAuthStore } from '../../store/useAuthStore'
import { formatPrice } from '../../utils/format'

export default function AccountPage() {
  const user = useAuthStore((s) => s.user)
  const { data: vehicles } = useAsync(() => vehiclesApi.getMyVehicles(), [])
  const { data: orders } = useAsync(() => ordersApi.getOrders(), [])
  const { data: bookings } = useAsync(() => serviceApi.getMyBookings(), [])
  const { data: bonusBalance } = useAsync(() => bonusesApi.getBonusBalance(), [])
  const { data: loyaltyCard, loading: loyaltyLoading } = useAsync(() => bonusesApi.getLoyaltyCard(), [])
  const displayedBonuses = loyaltyLoading ? '—' : loyaltyCard?.linked ? loyaltyCard.balance : (bonusBalance ?? '—')
  const activeVehicleId = useVehicleStore((s) => s.activeVehicleId)
  const setActiveVehicle = useVehicleStore((s) => s.setActiveVehicle)

  const hour = new Date().getHours()
  const greeting = hour < 6 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер'

  return (
    <AccountLayout>
      <h2 className="text-xl font-bold text-graphite-950">{greeting}{user ? `, ${user.name ?? user.email.split('@')[0]}` : ''}!</h2>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Link to="/account/orders" className="rounded-2xl border border-graphite-100 p-4 hover:border-graphite-950">
          <Icon name="bag" size={18} className="text-graphite-500" />
          <p className="mt-2 text-lg font-bold text-graphite-950">{orders?.length ?? '—'}</p>
          <p className="text-xs text-graphite-500">Заказов</p>
        </Link>
        <Link to="/account/bookings" className="rounded-2xl border border-graphite-100 p-4 hover:border-graphite-950">
          <Icon name="wrench" size={18} className="text-graphite-500" />
          <p className="mt-2 text-lg font-bold text-graphite-950">{bookings?.length ?? 0}</p>
          <p className="text-xs text-graphite-500">Записей в сервис</p>
        </Link>
        <Link to="/account/bonuses" className="rounded-2xl border border-graphite-100 p-4 hover:border-graphite-950">
          <Icon name="gift" size={18} className="text-accent" />
          <p className="mt-2 text-lg font-bold text-graphite-950">{displayedBonuses}</p>
          <p className="text-xs text-graphite-500">Бонусов</p>
        </Link>
        <Link to="/account/cars" className="rounded-2xl border border-graphite-100 p-4 hover:border-graphite-950">
          <Icon name="car" size={18} className="text-graphite-500" />
          <p className="mt-2 text-lg font-bold text-graphite-950">{vehicles?.length ?? 0}</p>
          <p className="text-xs text-graphite-500">Автомобилей</p>
        </Link>
      </div>

      <div className="mt-10 flex items-center justify-between">
        <h3 className="text-lg font-bold text-graphite-950">Мои автомобили</h3>
        <Link to="/account/cars" className="text-sm font-medium text-graphite-500 hover:text-graphite-950">Все →</Link>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(vehicles ?? []).slice(0, 2).map((v) => (
          <VehicleCard key={v.id} vehicle={v} active={v.id === activeVehicleId} onSelect={setActiveVehicle} />
        ))}
        {!vehicles?.length && (
          <Link to="/auto/select" className="flex items-center justify-center rounded-2xl border border-dashed border-graphite-300 p-8 text-sm font-medium text-graphite-500 hover:border-graphite-950">
            + Добавить автомобиль
          </Link>
        )}
      </div>

      <div className="mt-10 flex items-center justify-between">
        <h3 className="text-lg font-bold text-graphite-950">Последние заказы</h3>
        <Link to="/account/orders" className="text-sm font-medium text-graphite-500 hover:text-graphite-950">Все →</Link>
      </div>
      <div className="mt-4 space-y-3">
        {(orders ?? []).slice(0, 2).map((o) => (
          <OrderCard key={o.id} order={o} />
        ))}
      </div>

      <div className="mt-10 rounded-2xl bg-graphite-950 p-6 text-white">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-graphite-300">Спорт-авто Клуб</p>
            <p className="mt-1 text-2xl font-bold">
              {loyaltyLoading ? '—' : formatPrice(Number(displayedBonuses) || 0).replace('₽', 'бонусов')}
            </p>
          </div>
          <Link to="/account/bonuses">
            <Button variant="ghost" className="!text-white hover:!bg-white/10">История →</Button>
          </Link>
        </div>
      </div>
    </AccountLayout>
  )
}
