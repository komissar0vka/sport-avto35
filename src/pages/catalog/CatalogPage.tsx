import { Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { UniversalSearch } from '../../components/features/UniversalSearch'
import { useAsync } from '../../hooks/useAsync'
import { productsApi } from '../../api'

export default function CatalogPage() {
  const { data: categories, loading } = useAsync(() => productsApi.getCategories(), [])

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Каталог' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Каталог</h1>
      <p className="mt-2 max-w-xl text-graphite-500">Выберите категорию или воспользуйтесь поиском по артикулу или названию.</p>

      <div className="mt-6 max-w-xl">
        <UniversalSearch variant="hero" />
      </div>

      <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {loading
          ? Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-graphite-100" />)
          : (categories ?? []).map((cat) => (
              <Link
                key={cat.id}
                to={`/catalog/${cat.slug}`}
                className="group flex flex-col overflow-hidden rounded-2xl border border-graphite-100 bg-white transition-shadow hover:shadow-[var(--shadow-card-hover)]"
              >
                <ImagePlaceholder
                  seed={cat.slug}
                  src={cat.image}
                  icon={(cat.icon as Parameters<typeof ImagePlaceholder>[0]['icon']) ?? 'bag'}
                  className="h-32 w-full"
                />
                <div className="p-4">
                  <span className="block text-[15px] font-semibold text-graphite-950">{cat.title}</span>
                  <span className="text-sm text-graphite-400">{cat.productCount.toLocaleString('ru-RU')} товаров</span>
                </div>
              </Link>
            ))}
      </div>
    </div>
  )
}
