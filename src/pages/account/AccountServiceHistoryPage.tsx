import { AccountLayout } from '../../components/layout/AccountLayout'
import { EmptyState } from '../../components/ui/EmptyState'
import { Icon } from '../../components/ui/Icon'
import { useAsync } from '../../hooks/useAsync'
import { serviceApi } from '../../api'
import { formatDate, formatPrice } from '../../utils/format'

export default function AccountServiceHistoryPage() {
  const { data: history, loading } = useAsync(() => serviceApi.getServiceHistory(), [])

  return (
    <AccountLayout>
      <h2 className="text-xl font-bold text-graphite-950">История обслуживания</h2>
      <div className="mt-6 space-y-4">
        {loading ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : history?.length ? (
          history.map((h) => (
            <div key={h.id} className="rounded-2xl border border-graphite-100 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-graphite-950">{formatDate(h.date)}</span>
                <span className="text-sm text-graphite-500">{h.shopName}</span>
              </div>
              <p className="mt-2 text-sm text-graphite-700">{h.works.join(', ')}</p>
              <div className="mt-3 space-y-1 border-t border-graphite-100 pt-3">
                {h.parts.map((p) => (
                  <div key={p.sku} className="flex justify-between text-sm text-graphite-600">
                    <span>{p.title} ({p.sku})</span>
                    <span>{formatPrice(p.price)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-base font-bold text-graphite-950">{formatPrice(h.total)}</span>
                {h.documentUrl && (
                  <a href={h.documentUrl} className="flex items-center gap-1.5 text-sm font-medium text-accent hover:text-accent-dark">
                    <Icon name="file" size={15} /> Заказ-наряд
                  </a>
                )}
              </div>
            </div>
          ))
        ) : (
          <EmptyState icon="clock" title="История обслуживания пуста" />
        )}
      </div>
    </AccountLayout>
  )
}
