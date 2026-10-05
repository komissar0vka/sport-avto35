import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { Input } from '../../components/ui/Input'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { EmptyState } from '../../components/ui/EmptyState'
import { useCartStore } from '../../store/useCartStore'
import { useAsync } from '../../hooks/useAsync'
import { productsApi, ordersApi, bonusesApi } from '../../api'
import { useToastStore } from '../../store/useToastStore'
import { formatPrice } from '../../utils/format'

export default function CartPage() {
  const { items, setQuantity, removeItem, promoCode, applyPromoCode, bonusesUsed, setBonusesUsed } = useCartStore()
  const { data: productData } = useAsync(() => productsApi.getProducts({ pageSize: 100 }), [])
  const { data: bonusBalance } = useAsync(() => bonusesApi.getBonusBalance(), [])
  const [promoInput, setPromoInput] = useState(promoCode ?? '')
  const [promoState, setPromoState] = useState<'idle' | 'valid' | 'invalid'>('idle')
  const [discountPercent, setDiscountPercent] = useState(0)
  const pushToast = useToastStore((s) => s.push)
  const navigate = useNavigate()

  const products = productData?.items ?? []
  const lines = items.map((item) => ({ item, product: products.find((p) => p.id === item.productId) })).filter((l) => l.product)
  const subtotal = lines.reduce((sum, l) => sum + (l.product?.price ?? 0) * l.item.quantity, 0)
  const discount = Math.round((subtotal * discountPercent) / 100)
  const total = Math.max(subtotal - discount - bonusesUsed, 0)

  async function checkPromo() {
    if (!promoInput.trim()) return
    const result = await ordersApi.validatePromoCode(promoInput)
    if (result.valid) {
      applyPromoCode(promoInput.toUpperCase())
      setDiscountPercent(result.discountPercent)
      setPromoState('valid')
      pushToast(`Промокод применён: -${result.discountPercent}%`)
    } else {
      setPromoState('invalid')
    }
  }

  if (!lines.length) {
    return (
      <div className="container-page py-8">
        <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Корзина' }]} />
        <div className="mt-10">
          <EmptyState
            icon="cart"
            title="Корзина пуста"
            description="Перейдите в каталог, чтобы добавить нужные товары."
            action={
              <Link to="/catalog">
                <Button>В каталог</Button>
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Корзина' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Корзина</h1>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          {lines.map(({ item, product }) => (
            <div key={item.productId} className="flex gap-4 rounded-2xl border border-graphite-100 p-4">
              <ImagePlaceholder
                seed={product!.sku}
                src={product!.images[0]}
                fallbackImage="/img/placeholders/product-no-photo.jpg"
                className="h-20 w-20 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <Link to={`/product/${product!.id}`} className="line-clamp-2 text-sm font-medium text-graphite-950 hover:text-accent">
                  {product!.title}
                </Link>
                <p className="mt-0.5 text-xs text-graphite-400">Арт. {product!.sku}</p>
                <div className="mt-3 flex items-center justify-between">
                  <div className="flex items-center gap-1 rounded-full border border-graphite-200">
                    <button onClick={() => setQuantity(item.productId, item.quantity - 1)} className="flex h-8 w-8 items-center justify-center text-graphite-500 hover:text-graphite-950" aria-label="Уменьшить">
                      <Icon name="minus" size={14} />
                    </button>
                    <span className="w-6 text-center text-sm font-medium">{item.quantity}</span>
                    <button onClick={() => setQuantity(item.productId, item.quantity + 1)} className="flex h-8 w-8 items-center justify-center text-graphite-500 hover:text-graphite-950" aria-label="Увеличить">
                      <Icon name="plus" size={14} />
                    </button>
                  </div>
                  <span className="font-semibold text-graphite-950">{formatPrice(product!.price * item.quantity)}</span>
                </div>
              </div>
              <button onClick={() => removeItem(item.productId)} className="h-fit shrink-0 text-graphite-300 hover:text-danger" aria-label="Удалить">
                <Icon name="trash" size={18} />
              </button>
            </div>
          ))}
        </div>

        <aside className="h-fit space-y-4 rounded-2xl border border-graphite-100 p-5">
          <div>
            <p className="mb-1.5 text-sm font-medium text-graphite-700">Промокод</p>
            <div className="flex gap-2">
              <Input value={promoInput} onChange={(e) => { setPromoInput(e.target.value); setPromoState('idle') }} placeholder="SPORT10" className="flex-1" />
              <Button variant="outline" onClick={checkPromo}>Применить</Button>
            </div>
            {promoState === 'valid' && <p className="mt-1.5 text-xs font-medium text-success">Промокод применён</p>}
            {promoState === 'invalid' && <p className="mt-1.5 text-xs font-medium text-danger">Неверный промокод</p>}
          </div>

          {bonusBalance != null && bonusBalance > 0 && (
            <div>
              <p className="mb-1.5 flex items-center justify-between text-sm font-medium text-graphite-700">
                <span>Списать бонусы</span>
                <span className="text-graphite-400">Доступно: {bonusBalance}</span>
              </p>
              <Input
                type="number"
                value={bonusesUsed || ''}
                onChange={(e) => setBonusesUsed(Math.min(Number(e.target.value) || 0, bonusBalance, subtotal))}
                placeholder="0"
              />
            </div>
          )}

          <div className="space-y-1.5 border-t border-graphite-100 pt-4 text-sm">
            <div className="flex justify-between text-graphite-600">
              <span>Товары</span>
              <span>{formatPrice(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-success">
                <span>Скидка по промокоду</span>
                <span>−{formatPrice(discount)}</span>
              </div>
            )}
            {bonusesUsed > 0 && (
              <div className="flex justify-between text-success">
                <span>Бонусы</span>
                <span>−{formatPrice(bonusesUsed)}</span>
              </div>
            )}
            <div className="flex justify-between pt-2 text-lg font-bold text-graphite-950">
              <span>Итого</span>
              <span>{formatPrice(total)}</span>
            </div>
          </div>

          <Button fullWidth size="lg" onClick={() => navigate('/checkout')}>
            Оформить заказ
          </Button>
        </aside>
      </div>
    </div>
  )
}
