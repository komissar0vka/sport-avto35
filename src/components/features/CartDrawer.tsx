import { Link } from 'react-router-dom'
import { Drawer } from '../ui/Drawer'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { EmptyState } from '../ui/EmptyState'
import { ImagePlaceholder } from '../ui/Placeholder'
import { useCartStore } from '../../store/useCartStore'
import { useAsync } from '../../hooks/useAsync'
import { productsApi } from '../../api'
import { formatPrice } from '../../utils/format'

export function CartDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { items, setQuantity, removeItem } = useCartStore()
  const { data } = useAsync(() => productsApi.getProducts({ pageSize: 100 }), [])
  const products = data?.items ?? []

  const lines = items
    .map((item) => ({ item, product: products.find((p) => p.id === item.productId) }))
    .filter((l) => l.product)

  const total = lines.reduce((sum, l) => sum + (l.product?.price ?? 0) * l.item.quantity, 0)

  return (
    <Drawer open={open} onClose={onClose} title={`Корзина${items.length ? ` (${items.length})` : ''}`}>
      {!lines.length ? (
        <div className="p-5">
          <EmptyState icon="cart" title="Корзина пуста" description="Добавьте товары из каталога, чтобы оформить заказ." />
        </div>
      ) : (
        <div className="flex h-full flex-col">
          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            {lines.map(({ item, product }) => (
              <div key={item.productId} className="flex gap-3">
                <ImagePlaceholder
                  seed={product!.sku}
                  src={product!.images[0]}
                  fallbackImage="/img/placeholders/product-no-photo.jpg"
                  className="h-16 w-16 shrink-0 rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <Link to={`/product/${product!.id}`} onClick={onClose} className="line-clamp-2 text-sm font-medium text-graphite-950 hover:text-accent">
                    {product!.title}
                  </Link>
                  <div className="mt-1.5 flex items-center justify-between">
                    <div className="flex items-center gap-1 rounded-full border border-graphite-200">
                      <button onClick={() => setQuantity(item.productId, item.quantity - 1)} className="flex h-7 w-7 items-center justify-center text-graphite-500 hover:text-graphite-950" aria-label="Уменьшить">
                        <Icon name="minus" size={13} />
                      </button>
                      <span className="w-5 text-center text-sm font-medium">{item.quantity}</span>
                      <button onClick={() => setQuantity(item.productId, item.quantity + 1)} className="flex h-7 w-7 items-center justify-center text-graphite-500 hover:text-graphite-950" aria-label="Увеличить">
                        <Icon name="plus" size={13} />
                      </button>
                    </div>
                    <span className="text-sm font-semibold text-graphite-950">{formatPrice(product!.price * item.quantity)}</span>
                  </div>
                </div>
                <button onClick={() => removeItem(item.productId)} className="h-fit shrink-0 text-graphite-300 hover:text-danger" aria-label="Удалить">
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>
          <div className="border-t border-graphite-100 p-5">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-graphite-600">Итого</span>
              <span className="text-xl font-semibold text-graphite-950">{formatPrice(total)}</span>
            </div>
            <Link to="/cart" onClick={onClose}>
              <Button fullWidth size="lg">
                Оформить заказ
              </Button>
            </Link>
          </div>
        </div>
      )}
    </Drawer>
  )
}
