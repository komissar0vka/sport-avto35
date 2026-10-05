import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { Badge } from '../../components/ui/Badge'
import { useAsync } from '../../hooks/useAsync'
import { contentApi } from '../../api'
import { formatDate } from '../../utils/format'

const typeLabel = { product: 'Товары', service: 'Сервис', seasonal: 'Сезонное', personal: 'Персональное' } as const

export default function OffersPage() {
  const { data: offers, loading } = useAsync(() => contentApi.getOffers(), [])

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Акции' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Акции и предложения</h1>
      <p className="mt-2 max-w-xl text-graphite-500">Актуальные скидки на товары и услуги автосервиса.</p>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading
          ? Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-56 animate-pulse rounded-2xl bg-graphite-100" />)
          : (offers ?? []).map((o) => (
          <div key={o.id} className="overflow-hidden rounded-2xl border border-graphite-100 bg-white">
            <ImagePlaceholder seed={o.id} icon="gift" className="h-36 w-full" />
            <div className="p-4">
              <div className="flex items-center justify-between">
                <Badge variant="neutral">{typeLabel[o.type]}</Badge>
                <span className="text-lg font-bold text-accent">{o.discount}</span>
              </div>
              <h3 className="mt-2 text-[15px] font-semibold text-graphite-950">{o.title}</h3>
              <p className="mt-1 text-sm text-graphite-500">{o.description}</p>
              <p className="mt-3 text-xs text-graphite-400">До {formatDate(o.validUntil)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
