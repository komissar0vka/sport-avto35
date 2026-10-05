import { Link } from 'react-router-dom'
import { AccountLayout } from '../../components/layout/AccountLayout'
import { OrderCard } from '../../components/features/OrderCard'
import { EmptyState } from '../../components/ui/EmptyState'
import { Button } from '../../components/ui/Button'
import { useAsync } from '../../hooks/useAsync'
import { ordersApi } from '../../api'

export default function AccountOrdersPage() {
  const { data: orders, loading } = useAsync(() => ordersApi.getOrders(), [])

  return (
    <AccountLayout>
      <h2 className="text-xl font-bold text-graphite-950">Мои заказы</h2>
      <div className="mt-6 space-y-3">
        {loading ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : orders?.length ? (
          orders.map((o) => <OrderCard key={o.id} order={o} />)
        ) : (
          <EmptyState icon="bag" title="Заказов пока нет" action={<Link to="/catalog"><Button>В каталог</Button></Link>} />
        )}
      </div>
    </AccountLayout>
  )
}
