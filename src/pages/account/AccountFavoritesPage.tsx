import { Link } from 'react-router-dom'
import { AccountLayout } from '../../components/layout/AccountLayout'
import { ProductCard } from '../../components/features/ProductCard'
import { EmptyState } from '../../components/ui/EmptyState'
import { Button } from '../../components/ui/Button'
import { useFavoritesStore } from '../../store/useFavoritesStore'

export default function AccountFavoritesPage() {
  const products = useFavoritesStore((s) => s.products)
  const loaded = useFavoritesStore((s) => s.loaded)

  return (
    <AccountLayout>
      <h2 className="text-xl font-bold text-graphite-950">Избранное</h2>
      <div className="mt-6">
        {!loaded ? (
          <p className="text-graphite-400">Загрузка…</p>
        ) : products.length ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        ) : (
          <EmptyState icon="heart" title="Список избранного пуст" action={<Link to="/catalog"><Button>В каталог</Button></Link>} />
        )}
      </div>
    </AccountLayout>
  )
}
