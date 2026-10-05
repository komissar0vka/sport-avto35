import { Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { ServiceCard } from '../../components/features/ServiceCard'
import { ProductCardSkeleton } from '../../components/ui/Skeleton'
import { useAsync } from '../../hooks/useAsync'
import { serviceApi } from '../../api'

export default function ServicePage() {
  const { data: services, loading } = useAsync(() => serviceApi.getServices(), [])

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Автосервис' }]} />
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-graphite-950 sm:text-4xl">Автосервис</h1>
          <p className="mt-2 max-w-xl text-graphite-500">ТО, диагностика и ремонт любой сложности — с гарантией и отчётом по каждой работе.</p>
        </div>
        <Link to="/service/booking">
          <Button size="lg" icon={<Icon name="wrench" size={17} />}>
            Записаться
          </Button>
        </Link>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading || !services
          ? Array.from({ length: 6 }).map((_, i) => <ProductCardSkeleton key={i} />)
          : services.map((s) => <ServiceCard key={s.id} service={s} />)}
      </div>
    </div>
  )
}
