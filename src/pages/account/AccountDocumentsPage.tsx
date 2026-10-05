import { AccountLayout } from '../../components/layout/AccountLayout'
import { Icon } from '../../components/ui/Icon'
import { EmptyState } from '../../components/ui/EmptyState'
import { useAsync } from '../../hooks/useAsync'
import { ordersApi, serviceApi } from '../../api'
import { formatDate } from '../../utils/format'

export default function AccountDocumentsPage() {
  const { data: orders, loading: ordersLoading } = useAsync(() => ordersApi.getOrders(), [])
  const { data: history, loading: historyLoading } = useAsync(() => serviceApi.getServiceHistory(), [])

  const loading = ordersLoading || historyLoading
  const documents = [
    ...(history ?? [])
      .filter((h) => h.documentUrl)
      .map((h) => ({ id: h.id, title: `Заказ-наряд от ${formatDate(h.date)}`, date: h.date })),
    ...(orders ?? []).map((o) => ({ id: o.id, title: `Товарный чек №${o.number}`, date: o.date })),
  ]

  return (
    <AccountLayout>
      <h2 className="text-xl font-bold text-graphite-950">Документы</h2>
      <div className="mt-6 space-y-2">
        {loading ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : documents.length ? (
          documents.map((d) => (
            <a key={d.id} href="#" className="flex items-center justify-between rounded-xl border border-graphite-100 p-4 hover:border-graphite-950">
              <span className="flex items-center gap-3 text-sm font-medium text-graphite-800">
                <Icon name="file" size={17} className="text-graphite-400" /> {d.title}
              </span>
              <span className="text-xs text-graphite-400">{formatDate(d.date)}</span>
            </a>
          ))
        ) : (
          <EmptyState icon="file" title="Документов пока нет" />
        )}
      </div>
    </AccountLayout>
  )
}
