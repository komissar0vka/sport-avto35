import { useEffect, useRef } from 'react'
import { useParams, Link } from 'react-router-dom'
import { AccountLayout } from '../../components/layout/AccountLayout'
import { Badge } from '../../components/ui/Badge'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { ErrorState } from '../../components/ui/ErrorState'
import { useAsync } from '../../hooks/useAsync'
import { ordersApi } from '../../api'
import { formatDate, formatPrice } from '../../utils/format'

const statusLabel: Record<string, string> = {
  new: 'Оформлен', processing: 'Собирается', ready: 'Готов к выдаче', shipped: 'В доставке', completed: 'Выполнен', cancelled: 'Отменён',
}

const paymentStatusLabel: Record<string, string> = {
  unpaid: 'Не оплачен', pending: 'Ожидает оплаты', paid: 'Оплачен', failed: 'Оплата не прошла',
}

export default function AccountOrderDetailPage() {
  const { id = '' } = useParams()
  const { data: order, loading, error, reload } = useAsync(() => ordersApi.getOrder(id), [id])

  // The customer usually lands back here right after paying on YooKassa's page — the webhook
  // that flips paymentStatus to 'paid' can trail the redirect by a second or two, so poll briefly
  // instead of leaving them stuck on "Ожидает оплаты" until they manually refresh.
  const pollCount = useRef(0)
  useEffect(() => {
    if (order?.paymentMethod !== 'card' || order?.paymentStatus !== 'pending') return
    if (pollCount.current >= 10) return
    const t = setTimeout(() => {
      pollCount.current += 1
      reload()
    }, 3000)
    return () => clearTimeout(t)
  }, [order?.paymentStatus, order?.paymentMethod, reload])

  return (
    <AccountLayout>
      {loading && !order ? (
        <p className="text-graphite-400">Загрузка…</p>
      ) : error || !order ? (
        <ErrorState message="Заказ не найден" />
      ) : (
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-bold text-graphite-950">Заказ №{order.number}</h2>
            <Badge variant="accent">{statusLabel[order.status]}</Badge>
            {order.paymentMethod === 'card' && order.paymentStatus && (
              <Badge variant={order.paymentStatus === 'paid' ? 'success' : order.paymentStatus === 'failed' ? 'danger' : 'warning'}>
                {paymentStatusLabel[order.paymentStatus]}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-graphite-500">{formatDate(order.date)}</p>

          <div className="mt-6 space-y-3">
            {order.items.map((line) => (
              <div key={line.product.id} className="flex items-center gap-4 rounded-2xl border border-graphite-100 p-4">
                <ImagePlaceholder
                  seed={line.product.sku}
                  src={line.product.images[0]}
                  fallbackImage="/img/placeholders/product-no-photo.jpg"
                  className="h-14 w-14 shrink-0 rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <Link to={`/product/${line.product.id}`} className="line-clamp-1 text-sm font-medium text-graphite-950 hover:text-accent">{line.product.title}</Link>
                  <p className="text-xs text-graphite-400">{line.quantity} × {formatPrice(line.price)}</p>
                </div>
                <span className="font-semibold text-graphite-950">{formatPrice(line.price * line.quantity)}</span>
              </div>
            ))}
          </div>

          <div className="mt-6 flex justify-between rounded-2xl bg-graphite-50 p-4 text-lg font-bold text-graphite-950">
            <span>Итого</span>
            <span>{formatPrice(order.total)}</span>
          </div>

          <p className="mt-4 text-sm text-graphite-500">
            {order.deliveryMethod === 'pickup' ? 'Самовывоз из магазина' : `Доставка: ${order.address}`}
          </p>
        </div>
      )}
    </AccountLayout>
  )
}
