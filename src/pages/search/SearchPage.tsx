import { useSearchParams, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { UniversalSearch } from '../../components/features/UniversalSearch'
import { ProductCard } from '../../components/features/ProductCard'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { EmptyState } from '../../components/ui/EmptyState'
import { ProductCardSkeleton } from '../../components/ui/Skeleton'
import { useAsync } from '../../hooks/useAsync'
import { productsApi } from '../../api'

export default function SearchPage() {
  const [params] = useSearchParams()
  const query = params.get('q') ?? ''
  const { data, loading } = useAsync(() => productsApi.searchAll(query), [query])

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Поиск' }]} />
      <h1 className="mt-3 text-2xl font-bold text-graphite-950 sm:text-3xl">Результаты по запросу «{query}»</h1>

      <div className="mt-6 max-w-xl">
        <UniversalSearch variant="hero" />
      </div>

      {loading ? (
        <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <ProductCardSkeleton key={i} />)}
        </div>
      ) : !data || (data.products.length === 0 && data.categories.length === 0) ? (
        <div className="mt-10">
          <EmptyState icon="search" title="Ничего не найдено" description="Попробуйте изменить запрос, ввести артикул или название бренда." />
        </div>
      ) : (
        <>
          {data.categories.length > 0 && (
            <div className="mt-10">
              <h2 className="mb-3 text-lg font-semibold text-graphite-950">Категории</h2>
              <div className="flex flex-wrap gap-2">
                {data.categories.map((c) => (
                  <Link key={c.id} to={`/catalog/${c.slug}`} className="flex items-center gap-2 rounded-full border border-graphite-200 bg-white px-3.5 py-2 text-sm hover:border-graphite-950">
                    <ImagePlaceholder seed={c.slug} className="h-5 w-5 rounded-full" /> {c.title}
                  </Link>
                ))}
              </div>
            </div>
          )}
          {data.products.length > 0 && (
            <div className="mt-10">
              <h2 className="mb-3 text-lg font-semibold text-graphite-950">Товары ({data.products.length})</h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {data.products.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
