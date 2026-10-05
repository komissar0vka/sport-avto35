import { useParams, useNavigate, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { ErrorState } from '../../components/ui/ErrorState'
import { useAsync } from '../../hooks/useAsync'
import { serviceApi } from '../../api'
import { formatPrice } from '../../utils/format'

export default function ServiceDetailPage() {
  const { service: slug = '' } = useParams()
  const navigate = useNavigate()
  const { data: service, loading, error } = useAsync(() => serviceApi.getService(slug), [slug])

  if (loading) return <div className="container-page py-16 text-graphite-400">Загрузка…</div>
  if (error || !service) return <div className="container-page py-16"><ErrorState message="Услуга не найдена" /></div>

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Автосервис', to: '/service' }, { label: service.title }]} />

      <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-2">
        <ImagePlaceholder seed={service.slug} icon="wrench" className="aspect-[4/3] w-full rounded-2xl" />

        <div>
          <h1 className="text-3xl font-bold text-graphite-950">{service.title}</h1>
          <p className="mt-3 text-graphite-600">{service.description}</p>

          <div className="mt-6 flex flex-wrap gap-4">
            <div className="rounded-xl bg-graphite-50 px-4 py-3">
              <p className="text-xs text-graphite-500">Стоимость от</p>
              <p className="text-lg font-bold text-graphite-950">{formatPrice(service.priceFrom)}</p>
            </div>
            <div className="rounded-xl bg-graphite-50 px-4 py-3">
              <p className="text-xs text-graphite-500">Длительность</p>
              <p className="text-lg font-bold text-graphite-950">{service.durationMinutes} мин</p>
            </div>
          </div>

          <Button size="lg" className="mt-6" fullWidth onClick={() => navigate(`/service/booking?service=${service.slug}`)}>
            Записаться на «{service.title}»
          </Button>

          <div className="mt-8">
            <h3 className="mb-2 text-sm font-semibold text-graphite-950">Что входит</h3>
            <ul className="space-y-1.5">
              {service.includes.map((i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-graphite-700">
                  <Icon name="check" size={15} className="mt-0.5 shrink-0 text-success" /> {i}
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-6">
            <h3 className="mb-2 text-sm font-semibold text-graphite-950">Преимущества</h3>
            <ul className="space-y-1.5">
              {service.benefits.map((b) => (
                <li key={b} className="flex items-start gap-2 text-sm text-graphite-700">
                  <Icon name="star" size={15} className="mt-0.5 shrink-0 text-warning" /> {b}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <Link to="/service" className="mt-14 inline-block text-sm font-medium text-graphite-500 hover:text-graphite-950">
        ← Все услуги
      </Link>
    </div>
  )
}
