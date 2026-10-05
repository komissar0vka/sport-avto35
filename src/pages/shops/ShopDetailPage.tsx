import { useParams, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { ErrorState } from '../../components/ui/ErrorState'
import { useAsync } from '../../hooks/useAsync'
import { shopsApi } from '../../api'

export default function ShopDetailPage() {
  const { id = '' } = useParams()
  const { data: shop, loading, error } = useAsync(() => shopsApi.getShop(id), [id])

  if (loading) return <div className="container-page py-16 text-graphite-400">Загрузка…</div>
  if (error || !shop) return <div className="container-page py-16"><ErrorState message="Точка не найдена" /></div>

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Магазины', to: '/shops' }, { label: shop.name }]} />

      <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-2">
        <ImagePlaceholder seed={shop.id} icon="building" className="aspect-[4/3] w-full rounded-2xl" />

        <div>
          <h1 className="text-3xl font-bold text-graphite-950">{shop.name}</h1>
          <div className="mt-4 space-y-2.5 text-graphite-700">
            <p className="flex items-center gap-2"><Icon name="mapPin" size={17} className="text-graphite-400" /> {shop.address}</p>
            <p className="flex items-center gap-2"><Icon name="clock" size={17} className="text-graphite-400" /> {shop.hours}</p>
            <p className="flex items-center gap-2"><Icon name="phone" size={17} className="text-graphite-400" /> <a href={`tel:${shop.phone}`} className="hover:text-accent">{shop.phone}</a></p>
          </div>

          <div className="mt-6">
            <h3 className="mb-2 text-sm font-semibold text-graphite-950">Услуги</h3>
            <div className="flex flex-wrap gap-2">
              {shop.services.map((s) => (
                <span key={s} className="rounded-full bg-graphite-100 px-3 py-1.5 text-sm text-graphite-700">{s}</span>
              ))}
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/service/booking">
              <Button icon={<Icon name="wrench" size={17} />}>Записаться сюда</Button>
            </Link>
            <a href={`https://maps.google.com/?q=${shop.lat},${shop.lng}`} target="_blank" rel="noreferrer">
              <Button variant="outline" icon={<Icon name="mapPin" size={17} />}>Маршрут</Button>
            </a>
          </div>

          <div className="mt-8 h-48 rounded-2xl bg-graphite-100 flex items-center justify-center text-graphite-400 text-sm">
            Карта подключается через API
          </div>
        </div>
      </div>
    </div>
  )
}
