import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { Tabs } from '../../components/ui/Tabs'
import { Modal } from '../../components/ui/Modal'
import { ProductCard } from '../../components/features/ProductCard'
import { ProductCardSkeleton } from '../../components/ui/Skeleton'
import { ErrorState } from '../../components/ui/ErrorState'
import { useAsync } from '../../hooks/useAsync'
import { productsApi, shopsApi } from '../../api'
import { checkCompatibility } from '../../api/products'
import { ApiError } from '../../api/client'
import { useActiveVehicle } from '../../hooks/useActiveVehicle'
import { useCartStore } from '../../store/useCartStore'
import { useFavoritesStore } from '../../store/useFavoritesStore'
import { useToastStore } from '../../store/useToastStore'
import { useAuthStore } from '../../store/useAuthStore'
import { formatPrice, stockLabel } from '../../utils/format'
import { cn } from '../../utils/cn'

const stockVariant = { in_stock: 'success', low_stock: 'warning', order: 'neutral', out_of_stock: 'danger' } as const

function ReviewForm({ productId, onSubmitted }: { productId: string; onSubmitted: () => void }) {
  const [rating, setRating] = useState(5)
  const [hoverRating, setHoverRating] = useState(0)
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  if (done) {
    return <p className="rounded-xl bg-graphite-50 px-4 py-3 text-sm text-graphite-600">Спасибо! Ваш отзыв опубликован.</p>
  }

  async function submit() {
    if (!text.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      await productsApi.submitReview(productId, rating, text.trim())
      setDone(true)
      onSubmitted()
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409
        ? 'Вы уже оставляли отзыв на этот товар'
        : 'Не удалось отправить отзыв, попробуйте ещё раз')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="rounded-xl border border-graphite-100 p-4">
      <h4 className="text-sm font-semibold text-graphite-950">Оставить отзыв</h4>
      <div className="mt-2 flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setRating(n)}
            onMouseEnter={() => setHoverRating(n)}
            onMouseLeave={() => setHoverRating(0)}
            className={(hoverRating || rating) >= n ? 'text-warning' : 'text-graphite-200'}
            aria-label={`${n} из 5`}
          >
            <Icon name="star" size={20} />
          </button>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Расскажите о своём опыте использования"
        rows={3}
        className="mt-3 w-full rounded-xl border border-graphite-200 px-3 py-2 text-sm outline-none focus:border-graphite-950"
      />
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      <Button size="sm" className="mt-3" loading={submitting} disabled={!text.trim()} onClick={submit}>
        Отправить
      </Button>
    </div>
  )
}

export default function ProductPage() {
  const { id = '' } = useParams()
  const [quantity, setQuantity] = useState(1)
  const [activeImage, setActiveImage] = useState(0)
  const [availabilityOpen, setAvailabilityOpen] = useState(false)

  const { data: product, loading, error } = useAsync(() => productsApi.getProduct(id), [id])
  const { data: reviews, reload: reloadReviews } = useAsync(() => (id ? productsApi.getProductReviews(id) : Promise.resolve([])), [id])
  const currentUser = useAuthStore((s) => s.user)
  const { data: recommended } = useAsync(() => (id ? productsApi.getRecommendedProducts(id) : Promise.resolve([])), [id])
  const { data: availability } = useAsync(() => (id ? shopsApi.getProductAvailabilityByShop(id) : Promise.resolve([])), [id])
  const { data: categoryInfo } = useAsync(
    () => (id ? productsApi.getProduct(id).then((p) => productsApi.getCategory(p.categorySlug)) : Promise.resolve(null)),
    [id],
  )
  const { activeVehicle, activeVehicleId } = useActiveVehicle()

  const addItem = useCartStore((s) => s.addItem)
  const isFavorite = useFavoritesStore((s) => (product ? s.has(product.id) : false))
  const toggleFavorite = useFavoritesStore((s) => s.toggle)
  const pushToast = useToastStore((s) => s.push)

  function handleToggleFavorite() {
    if (!product) return
    if (!currentUser) {
      pushToast('Войдите, чтобы добавить в избранное', 'info')
      return
    }
    toggleFavorite(product)
  }

  if (loading || !product) {
    return (
      <div className="container-page py-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
          <ProductCardSkeleton />
          <div className="space-y-3">
            <div className="h-4 w-24 animate-pulse rounded bg-graphite-100" />
            <div className="h-8 w-2/3 animate-pulse rounded bg-graphite-100" />
            <div className="h-10 w-1/3 animate-pulse rounded bg-graphite-100" />
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="container-page py-16">
        <ErrorState message="Товар не найден" />
      </div>
    )
  }

  const compatibility = checkCompatibility(product, activeVehicleId)

  return (
    <div className="container-page py-8">
      <Breadcrumbs
        items={[
          { label: 'Главная', to: '/' },
          { label: 'Каталог', to: '/catalog' },
          { label: categoryInfo?.title ?? product.categorySlug, to: `/catalog/${product.categorySlug}` },
          { label: product.title },
        ]}
      />

      <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-2">
        <div>
          <ImagePlaceholder
            seed={product.sku + activeImage}
            src={product.images[activeImage] ?? product.images[0]}
            icon="bag"
            fallbackImage="/img/placeholders/product-no-photo.jpg"
            className="aspect-square w-full rounded-2xl"
          />
          {product.images.length > 1 && (
            <div className="mt-3 flex gap-2">
              {product.images.map((img, i) => (
                <button
                  key={img}
                  onClick={() => setActiveImage(i)}
                  className={cn('h-16 w-16 shrink-0 overflow-hidden rounded-xl ring-2', activeImage === i ? 'ring-accent' : 'ring-transparent')}
                >
                  <ImagePlaceholder seed={product.sku + i} src={img} className="h-full w-full" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-graphite-500">{product.brand}</span>
            {product.isOriginal && <Badge variant="dark">Оригинал</Badge>}
          </div>
          <h1 className="mt-1 text-2xl font-bold text-graphite-950 sm:text-3xl">{product.title}</h1>
          <div className="mt-2 flex items-center gap-3 text-sm text-graphite-500">
            <span className="flex items-center gap-1">
              <Icon name="star" size={14} className="text-warning" /> {product.rating} ({product.reviewsCount} отзывов)
            </span>
            <span>Арт. {product.sku}</span>
          </div>

          {compatibility === 'compatible' && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-success/10 px-3.5 py-2.5 text-sm font-medium text-success">
              <Icon name="check" size={16} /> Подходит для вашего автомобиля ({activeVehicle?.make} {activeVehicle?.model})
            </div>
          )}
          {compatibility === 'unknown' && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-graphite-100 px-3.5 py-2.5 text-sm font-medium text-graphite-600">
              <Icon name="warning" size={16} /> Совместимость не подтверждена —{' '}
              <Link to="/auto/select" className="underline">
                выберите автомобиль
              </Link>
            </div>
          )}
          {compatibility === 'incompatible' && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-danger/10 px-3.5 py-2.5 text-sm font-medium text-danger">
              <Icon name="warning" size={16} /> Не подходит для вашего автомобиля
            </div>
          )}

          <div className="mt-6 flex items-baseline gap-3">
            <span className="text-3xl font-bold text-graphite-950">{formatPrice(product.price)}</span>
            {product.oldPrice && <span className="text-lg text-graphite-400 line-through">{formatPrice(product.oldPrice)}</span>}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Badge variant={stockVariant[product.stock]}>{stockLabel[product.stock]}</Badge>
            <span className="text-sm text-graphite-500">
              {product.deliveryDays === 0 ? 'Доставка сегодня' : `Доставка за ${product.deliveryDays} дн.`}
            </span>
          </div>

          <div className="mt-6 flex items-center gap-3">
            <div className="flex items-center gap-1 rounded-full border border-graphite-200">
              <button onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="flex h-11 w-11 items-center justify-center text-graphite-600 hover:text-graphite-950" aria-label="Уменьшить">
                <Icon name="minus" size={15} />
              </button>
              <span className="w-6 text-center font-medium">{quantity}</span>
              <button onClick={() => setQuantity((q) => q + 1)} className="flex h-11 w-11 items-center justify-center text-graphite-600 hover:text-graphite-950" aria-label="Увеличить">
                <Icon name="plus" size={15} />
              </button>
            </div>
            <Button
              size="lg"
              className="flex-1"
              disabled={product.stock === 'out_of_stock'}
              icon={<Icon name="cart" size={18} />}
              onClick={() => {
                addItem(product.id, quantity)
                pushToast(`${product.title} добавлен в корзину`)
              }}
            >
              Добавить в корзину
            </Button>
            <button
              onClick={handleToggleFavorite}
              className={cn('flex h-13 w-13 shrink-0 items-center justify-center rounded-full border', isFavorite ? 'border-accent text-accent' : 'border-graphite-200 text-graphite-400 hover:text-graphite-700')}
              aria-label="В избранное"
            >
              <Icon name="heart" size={20} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          </div>

          <button onClick={() => setAvailabilityOpen(true)} className="mt-3 flex items-center gap-1.5 text-sm font-medium text-graphite-600 hover:text-graphite-950">
            <Icon name="mapPin" size={15} /> Где забрать — проверить наличие рядом
          </button>

          {(product.analogSkus?.length || product.originalSku) && (
            <div className="mt-6 space-y-1 rounded-xl bg-graphite-50 p-4 text-sm">
              {product.originalSku && (
                <div className="flex justify-between">
                  <span className="text-graphite-500">Оригинальный артикул</span>
                  <span className="font-medium text-graphite-950">{product.originalSku}</span>
                </div>
              )}
              {product.analogSkus?.length ? (
                <div className="flex justify-between">
                  <span className="text-graphite-500">Аналоги</span>
                  <span className="font-medium text-graphite-950">{product.analogSkus.join(', ')}</span>
                </div>
              ) : null}
            </div>
          )}
          {!!product.fitment?.length && (
            <div className="mt-4 rounded-xl bg-graphite-50 p-4 text-sm">
              <span className="text-graphite-500">Подходит для</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {product.fitment.map((f, i) => (
                  <span key={i} className="rounded-lg bg-white px-2 py-1 font-medium text-graphite-950">
                    {f.make}{f.model ? ` ${f.model}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-14">
        <Tabs
          tabs={[
            {
              key: 'description',
              label: 'Описание',
              content: (
                <p className="max-w-2xl whitespace-pre-line text-graphite-700">
                  {product.description || 'Описание для этого товара пока не заполнено.'}
                </p>
              ),
            },
            {
              key: 'specs',
              label: 'Характеристики',
              content: (
                <div className="max-w-xl divide-y divide-graphite-100">
                  {[
                    ...(product.brand ? [['Бренд', product.brand]] : []),
                    ['Артикул', product.sku],
                    ...Object.entries(product.specs),
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between py-2.5 text-sm">
                      <span className="text-graphite-500">{k}</span>
                      <span className="font-medium text-graphite-950">{v}</span>
                    </div>
                  ))}
                </div>
              ),
            },
            {
              key: 'reviews',
              label: `Отзывы (${reviews?.length ?? 0})`,
              content: (
                <div className="max-w-xl space-y-4">
                  {currentUser ? (
                    <ReviewForm productId={product.id} onSubmitted={reloadReviews} />
                  ) : (
                    <p className="rounded-xl bg-graphite-50 px-4 py-3 text-sm text-graphite-500">
                      <Link to="/account" className="font-medium text-graphite-950 hover:underline">Войдите</Link>, чтобы оставить отзыв
                    </p>
                  )}
                  {reviews?.length ? (
                    reviews.map((r) => (
                      <div key={r.id} className="rounded-xl border border-graphite-100 p-4">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-graphite-950">{r.author}</span>
                          <span className="flex items-center gap-1 text-sm text-warning">
                            <Icon name="star" size={13} /> {r.rating}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-graphite-600">{r.text}</p>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-graphite-400">Пока нет отзывов об этом товаре.</p>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      {!!recommended?.length && (
        <div className="mt-14">
          <h2 className="mb-6 text-2xl font-bold text-graphite-950">Рекомендуем также</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {recommended.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}

      <Modal open={availabilityOpen} onClose={() => setAvailabilityOpen(false)} title="Наличие в магазинах">
        <div className="space-y-3">
          {availability?.map(({ shop, quantity: qty }) => (
            <div key={shop.id} className="flex items-center justify-between rounded-xl border border-graphite-100 p-3.5">
              <div>
                <p className="font-medium text-graphite-950">{shop.name}</p>
                <p className="text-sm text-graphite-500">{shop.address}</p>
              </div>
              <Badge variant={qty > 0 ? 'success' : 'danger'}>{qty > 0 ? `${qty} шт.` : 'Нет в наличии'}</Badge>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}
