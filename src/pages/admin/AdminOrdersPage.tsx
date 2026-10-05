import { useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Drawer } from '../../components/ui/Drawer'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import { useToastStore } from '../../store/useToastStore'
import { formatPrice, formatDate } from '../../utils/format'

const STATUS_OPTIONS = ['new', 'processing', 'ready', 'shipped', 'completed', 'cancelled'] as const
const STATUS_LABELS: Record<string, string> = {
  new: 'Новый',
  processing: 'В обработке',
  ready: 'Готов к выдаче',
  shipped: 'Отправлен',
  completed: 'Завершён',
  cancelled: 'Отменён',
}
const STATUS_VARIANT: Record<string, 'neutral' | 'success' | 'warning' | 'danger' | 'accent'> = {
  new: 'accent',
  processing: 'warning',
  ready: 'warning',
  shipped: 'warning',
  completed: 'success',
  cancelled: 'danger',
}

// No online payment gateway is wired up yet (see AdminSettingsPage — ЮKassa is a placeholder),
// so in practice every order is 'unpaid' here today; this exists for when that changes.
const PAYMENT_LABELS: Record<string, string> = {
  unpaid: 'Не оплачен',
  paid: 'Оплачен',
  refunded: 'Возврат',
  failed: 'Ошибка оплаты',
}
const PAYMENT_VARIANT: Record<string, 'neutral' | 'success' | 'warning' | 'danger' | 'accent'> = {
  unpaid: 'neutral',
  paid: 'success',
  refunded: 'warning',
  failed: 'danger',
}

function OrderDetail({ orderId, onStatusChanged }: { orderId: string; onStatusChanged: () => void }) {
  const { data: order, loading, reload } = useAsync(() => adminApi.getOrder(orderId), [orderId])
  const pushToast = useToastStore((s) => s.push)

  if (loading || !order) return <p className="px-5 py-6 text-graphite-400">Загрузка…</p>

  return (
    <div className="space-y-5 px-5 py-4">
      <div className="flex items-center gap-2">
        <Badge variant={STATUS_VARIANT[order.status] ?? 'neutral'}>{STATUS_LABELS[order.status] ?? order.status}</Badge>
        <Badge variant={PAYMENT_VARIANT[order.paymentStatus] ?? 'neutral'}>{PAYMENT_LABELS[order.paymentStatus] ?? order.paymentStatus}</Badge>
        <select
          value={order.status}
          onChange={async (e) => {
            try {
              await adminApi.updateOrderStatus(order.id, e.target.value)
              reload()
              onStatusChanged()
            } catch (err) {
              pushToast(err instanceof Error ? err.message : 'Не удалось изменить статус заказа', 'error')
            }
          }}
          className="rounded-lg border border-graphite-200 px-2 py-1 text-xs outline-none"
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
          ))}
        </select>
      </div>

      <div>
        <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Клиент</h4>
        <p className="mt-1 text-[15px] text-graphite-950">{order.userName || order.userEmail}</p>
        <p className="text-sm text-graphite-500">{order.userEmail}{order.userPhone ? ` · ${order.userPhone}` : ''}</p>
      </div>

      <div>
        <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">
          {order.deliveryMethod === 'pickup' ? 'Самовывоз' : 'Доставка'}
        </h4>
        {order.deliveryMethod === 'pickup' ? (
          <p className="mt-1 text-[15px] text-graphite-950">
            {order.shopName ?? '—'}
            {order.shopAddress && <span className="block text-sm text-graphite-500">{order.shopAddress}</span>}
          </p>
        ) : (
          <p className="mt-1 text-[15px] text-graphite-950">{order.address ?? '—'}</p>
        )}
      </div>

      <div>
        <h4 className="text-xs font-medium uppercase tracking-wide text-graphite-400">Состав заказа</h4>
        <div className="mt-2 space-y-2">
          {order.items.map((item) => (
            <div key={item.id} className="flex items-center justify-between rounded-xl border border-graphite-100 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-graphite-950">{item.title}</p>
                <p className="text-xs text-graphite-400">{item.sku ? `Арт. ${item.sku} · ` : ''}{item.quantity} × {formatPrice(item.price)}</p>
              </div>
              <span className="shrink-0 text-sm font-semibold text-graphite-950">{formatPrice(item.price * item.quantity)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl bg-graphite-50 p-3 text-sm">
        <div className="flex justify-between py-0.5">
          <span className="text-graphite-500">Товары</span>
          <span className="text-graphite-950">{formatPrice(order.items.reduce((sum, i) => sum + i.price * i.quantity, 0))}</span>
        </div>
        {order.bonusesUsed > 0 && (
          <div className="flex justify-between py-0.5">
            <span className="text-graphite-500">Списано бонусов</span>
            <span className="text-graphite-950">−{order.bonusesUsed}</span>
          </div>
        )}
        {order.promoCode && (
          <div className="flex justify-between py-0.5">
            <span className="text-graphite-500">Промокод</span>
            <span className="text-graphite-950">{order.promoCode}</span>
          </div>
        )}
        <div className="mt-1 flex justify-between border-t border-graphite-200 pt-1.5 font-semibold">
          <span className="text-graphite-950">К оплате</span>
          <span className="text-graphite-950">{formatPrice(order.total)}</span>
        </div>
      </div>
    </div>
  )
}

export default function AdminOrdersPage() {
  const { data: orders, loading, reload } = useAsync(() => adminApi.getOrders(), [])
  const [openOrderId, setOpenOrderId] = useState<string | null>(null)
  const openOrder = orders?.find((o) => o.id === openOrderId) ?? null

  return (
    <div>
      <h1 className="text-2xl font-bold text-graphite-950">Заказы</h1>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-graphite-100">
        <table className="w-full text-left text-sm">
          <thead className="bg-graphite-50 text-graphite-500">
            <tr>
              <th className="px-4 py-3 font-medium">№</th>
              <th className="px-4 py-3 font-medium">Дата</th>
              <th className="px-4 py-3 font-medium">Клиент</th>
              <th className="px-4 py-3 font-medium">Сумма</th>
              <th className="px-4 py-3 font-medium">Доставка</th>
              <th className="px-4 py-3 font-medium">Оплата</th>
              <th className="px-4 py-3 font-medium">Статус</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-graphite-400">Загрузка…</td></tr>
            ) : orders?.length ? (
              orders.map((o) => (
                <tr
                  key={o.id}
                  onClick={() => setOpenOrderId(o.id)}
                  className="cursor-pointer border-t border-graphite-100 hover:bg-graphite-50"
                >
                  <td className="px-4 py-3 font-medium text-graphite-950">№{o.number}</td>
                  <td className="px-4 py-3 text-graphite-500">{formatDate(o.date)}</td>
                  <td className="px-4 py-3 text-graphite-700">{o.userName ?? o.userEmail}</td>
                  <td className="px-4 py-3 text-graphite-950">{formatPrice(o.total)}</td>
                  <td className="px-4 py-3 text-graphite-500">{o.deliveryMethod === 'pickup' ? 'Самовывоз' : 'Курьер'}</td>
                  <td className="px-4 py-3">
                    <Badge variant={PAYMENT_VARIANT[o.paymentStatus] ?? 'neutral'}>{PAYMENT_LABELS[o.paymentStatus] ?? o.paymentStatus}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={STATUS_VARIANT[o.status] ?? 'neutral'}>{STATUS_LABELS[o.status] ?? o.status}</Badge>
                  </td>
                </tr>
              ))
            ) : (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-graphite-400">Заказов пока нет</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <Drawer open={!!openOrder} onClose={() => setOpenOrderId(null)} title={openOrder ? `Заказ №${openOrder.number}` : ''}>
        {openOrder && <OrderDetail orderId={openOrder.id} onStatusChanged={reload} />}
      </Drawer>
    </div>
  )
}
