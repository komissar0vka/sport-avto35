import { Link } from 'react-router-dom'
import { UniversalSearch } from '../components/features/UniversalSearch'
import { Icon } from '../components/ui/Icon'
import { Button } from '../components/ui/Button'
import { ImagePlaceholder } from '../components/ui/Placeholder'
import { ProductCard } from '../components/features/ProductCard'
import { ServiceCard } from '../components/features/ServiceCard'
import { useAsync } from '../hooks/useAsync'
import { productsApi, serviceApi, contentApi } from '../api'
import { ProductCardSkeleton } from '../components/ui/Skeleton'
import { useActiveVehicle } from '../hooks/useActiveVehicle'
import { PromoCarousel } from '../components/features/PromoCarousel'

export default function HomePage() {
  const { data: featured, loading } = useAsync(() => productsApi.getProducts({ sort: 'rating', pageSize: 4 }), [])
  const { data: services } = useAsync(() => serviceApi.getServices(), [])
  const { data: categories } = useAsync(() => productsApi.getCategories(), [])
  const { data: offersData } = useAsync(() => contentApi.getOffers(), [])
  const { data: articlesData } = useAsync(() => contentApi.getArticles(), [])
  const OFFERS = (offersData ?? []).slice(0, 3)
  const ARTICLES = (articlesData ?? []).slice(0, 3)
  const { activeVehicle } = useActiveVehicle()

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden bg-graphite-950">
        <div className="container-page relative grid gap-10 py-16 lg:grid-cols-2 lg:items-center lg:py-24">
          <div className="relative z-10">
            <h1 className="text-balance text-4xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-6xl">
              ВСЁ ДЛЯ ВАШЕГО <span className="text-accent">АВТОМОБИЛЯ</span>
            </h1>
            <p className="mt-5 max-w-lg text-lg text-graphite-300">
              Запчасти, обслуживание и сервис в одном месте.
            </p>

            <div className="mt-8 max-w-xl">
              <UniversalSearch variant="hero" placeholder="Найдите запчасть, артикул, VIN или товар" />
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <Link to="/catalog">
                <Button size="lg" icon={<Icon name="search" size={18} />}>
                  Найти запчасть
                </Button>
              </Link>
              <Link to="/auto/select">
                <Button size="lg" variant="outline" className="!border-graphite-700 !text-white hover:!border-white" icon={<Icon name="car" size={18} />}>
                  Выбрать автомобиль
                </Button>
              </Link>
              <Link to="/service/booking">
                <Button size="lg" variant="ghost" className="!text-white hover:!bg-white/10" icon={<Icon name="wrench" size={18} />}>
                  Записаться в сервис
                </Button>
              </Link>
            </div>
          </div>

          <div className="relative hidden lg:block">
            <div className="aspect-[4/3] w-full rounded-3xl bg-gradient-to-br from-graphite-800 to-graphite-900 ring-1 ring-white/5">
              <div className="flex h-full items-center justify-center">
                <Icon name="car" size={140} className="text-white/10" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {offersData && offersData.length > 0 && (
        <section className="container-page py-10">
          <PromoCarousel offers={offersData} />
        </section>
      )}

      {activeVehicle && (
        <section className="border-b border-graphite-100 bg-graphite-50">
          <div className="container-page flex flex-wrap items-center justify-between gap-4 py-4">
            <span className="flex items-center gap-2.5 text-sm text-graphite-700">
              <Icon name="check" size={16} className="text-success" />
              Каталог адаптирован под <strong className="font-semibold text-graphite-950">{activeVehicle.make} {activeVehicle.model} {activeVehicle.year}</strong>
            </span>
            <Link to="/auto" className="text-sm font-medium text-accent hover:text-accent-dark">
              Сменить автомобиль →
            </Link>
          </div>
        </section>
      )}

      {/* Categories */}
      <section className="container-page py-14">
        <div className="mb-6 flex items-end justify-between">
          <h2 className="text-2xl font-bold text-graphite-950 sm:text-3xl">Каталог</h2>
          <Link to="/catalog" className="hidden text-sm font-medium text-graphite-500 hover:text-graphite-950 sm:block">
            Весь каталог →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {(categories ?? []).map((cat) => (
            <Link
              key={cat.id}
              to={`/catalog/${cat.slug}`}
              className="group flex flex-col overflow-hidden rounded-2xl border border-graphite-100 bg-white transition-shadow hover:shadow-[var(--shadow-card-hover)]"
            >
              <ImagePlaceholder
                seed={cat.slug}
                src={cat.image}
                icon={(cat.icon as Parameters<typeof ImagePlaceholder>[0]['icon']) ?? 'bag'}
                className="h-24 w-full"
              />
              <div className="p-3">
                <span className="block text-sm font-semibold text-graphite-950">{cat.title}</span>
                <span className="text-xs text-graphite-400">{cat.productCount.toLocaleString('ru-RU')} товаров</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured products */}
      <section className="container-page py-6">
        <div className="mb-6 flex items-end justify-between">
          <h2 className="text-2xl font-bold text-graphite-950 sm:text-3xl">Популярные товары</h2>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {loading || !featured
            ? Array.from({ length: 4 }).map((_, i) => <ProductCardSkeleton key={i} />)
            : featured.items.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      </section>

      {/* Service promo */}
      <section className="container-page py-14">
        <div className="mb-6 flex items-end justify-between">
          <h2 className="text-2xl font-bold text-graphite-950 sm:text-3xl">Автосервис</h2>
          <Link to="/service" className="hidden text-sm font-medium text-graphite-500 hover:text-graphite-950 sm:block">
            Все услуги →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(services ?? []).slice(0, 4).map((s) => (
            <ServiceCard key={s.id} service={s} />
          ))}
        </div>
      </section>

      {/* Offers strip */}
      <section className="container-page py-6">
        <div className="mb-6 flex items-end justify-between">
          <h2 className="text-2xl font-bold text-graphite-950 sm:text-3xl">Акции</h2>
          <Link to="/offers" className="hidden text-sm font-medium text-graphite-500 hover:text-graphite-950 sm:block">
            Все акции →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {OFFERS.map((o) => (
            <Link key={o.id} to="/offers" className="group flex items-center gap-4 rounded-2xl border border-graphite-100 bg-white p-4 transition-shadow hover:shadow-[var(--shadow-card-hover)]">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent/10 text-lg font-bold text-accent">
                {o.discount}
              </div>
              <div className="min-w-0">
                <h3 className="line-clamp-1 text-sm font-semibold text-graphite-950">{o.title}</h3>
                <p className="line-clamp-1 text-xs text-graphite-500">{o.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Blog preview */}
      <section className="container-page py-14">
        <div className="mb-6 flex items-end justify-between">
          <h2 className="text-2xl font-bold text-graphite-950 sm:text-3xl">Полезные статьи</h2>
          <Link to="/blog" className="hidden text-sm font-medium text-graphite-500 hover:text-graphite-950 sm:block">
            Все статьи →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {ARTICLES.map((a) => (
            <Link key={a.id} to={`/blog/${a.slug}`} className="group flex flex-col overflow-hidden rounded-2xl border border-graphite-100 bg-white transition-shadow hover:shadow-[var(--shadow-card-hover)]">
              <ImagePlaceholder seed={a.slug} icon="file" className="h-40 w-full" />
              <div className="p-4">
                <span className="text-xs font-medium uppercase tracking-wide text-accent">{a.category}</span>
                <h3 className="mt-1 line-clamp-2 text-[15px] font-semibold text-graphite-950">{a.title}</h3>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
