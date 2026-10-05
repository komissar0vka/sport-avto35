import { Link } from 'react-router-dom'
import type { Product } from '../../types'
import { Badge } from '../ui/Badge'
import { Icon } from '../ui/Icon'
import { ImagePlaceholder } from '../ui/Placeholder'
import { formatPrice, stockLabel } from '../../utils/format'
import { useFavoritesStore } from '../../store/useFavoritesStore'
import { useCartStore } from '../../store/useCartStore'
import { useCompareStore } from '../../store/useCompareStore'
import { useToastStore } from '../../store/useToastStore'
import { useAuthStore } from '../../store/useAuthStore'
import { useActiveVehicle } from '../../hooks/useActiveVehicle'
import { checkCompatibility } from '../../api/products'
import { cn } from '../../utils/cn'

const stockVariant = {
  in_stock: 'success',
  low_stock: 'warning',
  order: 'neutral',
  out_of_stock: 'danger',
} as const

export function ProductCard({ product }: { product: Product }) {
  const isFavorite = useFavoritesStore((s) => s.has(product.id))
  const toggleFavorite = useFavoritesStore((s) => s.toggle)
  const isCompared = useCompareStore((s) => s.productIds.includes(product.id))
  const toggleCompare = useCompareStore((s) => s.toggle)
  const addItem = useCartStore((s) => s.addItem)
  const pushToast = useToastStore((s) => s.push)
  const user = useAuthStore((s) => s.user)
  const { activeVehicleId } = useActiveVehicle()

  const compatibility = checkCompatibility(product, activeVehicleId)

  function handleToggleFavorite() {
    if (!user) {
      pushToast('Войдите, чтобы добавить в избранное', 'info')
      return
    }
    toggleFavorite(product)
  }

  return (
    <div className="group relative flex flex-col rounded-2xl border border-graphite-100 bg-white p-3 transition-shadow duration-200 hover:shadow-[var(--shadow-card-hover)]">
      <div className="relative">
        <Link to={`/product/${product.id}`} className="block">
          <ImagePlaceholder
            seed={product.sku}
            src={product.images[0]}
            icon="bag"
            fallbackImage="/img/placeholders/product-no-photo.jpg"
            className="aspect-square w-full rounded-xl"
          />
        </Link>
        <button
          onClick={handleToggleFavorite}
          aria-label="В избранное"
          className={cn(
            'absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 backdrop-blur transition-colors',
            isFavorite ? 'text-accent' : 'text-graphite-400 hover:text-graphite-700',
          )}
        >
          <Icon name="heart" size={17} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
        {product.oldPrice && (
          <span className="absolute left-2 top-2 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-white">
            -{Math.round(100 - (product.price / product.oldPrice) * 100)}%
          </span>
        )}
      </div>

      <Link to={`/product/${product.id}`} className="mt-3 flex flex-1 flex-col">
        <span className="text-xs font-medium text-graphite-500">{product.brand}</span>
        <span className="mt-0.5 line-clamp-2 text-[14px] font-medium leading-snug text-graphite-950">{product.title}</span>
        <span className="mt-0.5 text-xs text-graphite-400">Арт. {product.sku}</span>

        {compatibility === 'compatible' && (
          <span className="mt-1.5 flex items-center gap-1 text-xs font-medium text-success">
            <Icon name="check" size={13} /> Подходит вашему автомобилю
          </span>
        )}
        {compatibility === 'incompatible' && (
          <span className="mt-1.5 flex items-center gap-1 text-xs font-medium text-warning">
            <Icon name="warning" size={13} /> Не подходит
          </span>
        )}

        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-lg font-semibold text-graphite-950">{formatPrice(product.price)}</span>
          {product.oldPrice && <span className="text-xs text-graphite-400 line-through">{formatPrice(product.oldPrice)}</span>}
        </div>
        <Badge variant={stockVariant[product.stock]} className="mt-2 w-fit">
          {stockLabel[product.stock]}
        </Badge>
      </Link>

      <div className="mt-3 flex gap-2">
        <button
          onClick={() => {
            addItem(product.id)
            pushToast(`${product.title} добавлен в корзину`)
          }}
          disabled={product.stock === 'out_of_stock'}
          className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-graphite-950 text-sm font-medium text-white transition-colors hover:bg-graphite-800 disabled:bg-graphite-200 disabled:text-graphite-400"
        >
          <Icon name="cart" size={15} /> В корзину
        </button>
        <button
          onClick={() => toggleCompare(product.id)}
          aria-label="Сравнить"
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors',
            isCompared ? 'border-accent text-accent' : 'border-graphite-200 text-graphite-400 hover:text-graphite-700',
          )}
        >
          <Icon name="filter" size={15} />
        </button>
      </div>
    </div>
  )
}
