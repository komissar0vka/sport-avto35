import { useState } from 'react'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { ShopCard } from '../../components/features/ShopCard'
import { CardRowSkeleton } from '../../components/ui/Skeleton'
import { Icon } from '../../components/ui/Icon'
import { cn } from '../../utils/cn'
import { useAsync } from '../../hooks/useAsync'
import { shopsApi } from '../../api'

const FILTERS = [
  { key: 'all', label: 'Все' },
  { key: 'store', label: 'Магазины' },
  { key: 'service', label: 'Автосервисы' },
] as const

export default function ShopsPage() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all')
  const { data: shops, loading } = useAsync(() => shopsApi.getShops(), [])

  const filtered = (shops ?? []).filter((s) => {
    if (filter === 'all') return true
    if (filter === 'store') return s.type === 'store' || s.type === 'both'
    return s.type === 'service' || s.type === 'both'
  })

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Магазины' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Магазины и сервисы</h1>
      <p className="mt-2 max-w-xl text-graphite-500">Все точки Спорт-авто на карте города — выберите ближайшую для покупки или записи.</p>

      <div className="mt-6 flex gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cn('rounded-full px-4 py-2 text-sm font-medium', filter === f.key ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600 hover:bg-graphite-200')}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-3">
          {loading || !shops
            ? Array.from({ length: 3 }).map((_, i) => <CardRowSkeleton key={i} />)
            : filtered.map((s) => <ShopCard key={s.id} shop={s} />)}
        </div>

        <div className="hidden h-[420px] rounded-2xl bg-graphite-100 lg:flex lg:items-center lg:justify-center">
          <div className="text-center text-graphite-400">
            <Icon name="mapPin" size={32} className="mx-auto mb-2" />
            <p className="text-sm">Карта точек подключается через API</p>
          </div>
        </div>
      </div>
    </div>
  )
}
