import { useParams, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { ShopCard } from '../../components/features/ShopCard'
import { EmptyState } from '../../components/ui/EmptyState'
import { useAsync } from '../../hooks/useAsync'
import { shopsApi } from '../../api'

export default function ServiceLocationPage() {
  const { location = '' } = useParams()
  const { data: shops, loading } = useAsync(() => shopsApi.getShops(), [])
  const filtered = (shops ?? []).filter((s) => s.city.toLowerCase() === location.toLowerCase() && s.type !== 'store')

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Автосервис', to: '/service' }, { label: location }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Автосервисы — {location}</h1>

      <div className="mt-8 space-y-3">
        {loading ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : filtered.length ? (
          filtered.map((s) => <ShopCard key={s.id} shop={s} />)
        ) : (
          <EmptyState icon="mapPin" title="Сервисов в этом городе пока нет" description="Посмотрите полный список магазинов и сервисов." action={<Link to="/shops" className="text-sm font-medium text-accent">Все точки →</Link>} />
        )}
      </div>
    </div>
  )
}
