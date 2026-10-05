import { Link } from 'react-router-dom'
import type { Order } from '../../types'
import { Badge } from '../ui/Badge'
import { formatDate, formatPrice } from '../../utils/format'

const statusLabel: Record<Order['status'], string> = {
  new: 'Оформлен',
  processing: 'Собирается',
  ready: 'Готов к выдаче',
  shipped: 'В доставке',
  completed: 'Выполнен',
  cancelled: 'Отменён',
}

const statusVariant: Record<Order['status'], 'neutral' | 'success' | 'warning' | 'danger' | 'accent'> = {
  new: 'neutral',
  processing: 'warning',
  ready: 'accent',
  shipped: 'accent',
  completed: 'success',
  cancelled: 'danger',
}

export function OrderCard({ order }: { order: Order }) {
  return (
    <Link
      to={`/account/orders/${order.id}`}
      className="flex items-center justify-between gap-4 rounded-2xl border border-graphite-100 bg-white p-4 transition-shadow duration-200 hover:shadow-[var(--shadow-card-hover)]"
    >
      <div>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-graphite-950">Заказ №{order.number}</span>
          <Badge variant={statusVariant[order.status]}>{statusLabel[order.status]}</Badge>
        </div>
        <p className="mt-1 text-sm text-graphite-500">
          {formatDate(order.date)} · {order.items.length} товар(ов)
        </p>
      </div>
      <span className="shrink-0 text-lg font-semibold text-graphite-950">{formatPrice(order.total)}</span>
    </Link>
  )
}
