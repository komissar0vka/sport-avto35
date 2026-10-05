import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Icon } from '../../components/ui/Icon'
import { EmptyState } from '../../components/ui/EmptyState'
import { useCartStore } from '../../store/useCartStore'
import { useAsync } from '../../hooks/useAsync'
import { productsApi, ordersApi, shopsApi, settingsApi } from '../../api'
import { useToastStore } from '../../store/useToastStore'
import { formatPrice } from '../../utils/format'
import { cn } from '../../utils/cn'
import type { DeliveryMethod, Order } from '../../types'

const STEPS = ['Контактные данные', 'Получение', 'Оплата', 'Подтверждение']

export default function CheckoutPage() {
  const { items, promoCode, bonusesUsed, clear } = useCartStore()
  const { data: productData } = useAsync(() => productsApi.getProducts({ pageSize: 100 }), [])
  const { data: shops } = useAsync(() => shopsApi.getShops(), [])
  const { data: settings } = useAsync(() => settingsApi.getSettings(), [])
  const pushToast = useToastStore((s) => s.push)
  const onlinePaymentAvailable = Boolean(settings?.yookassaEnabled)

  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('pickup')
  const [shopId, setShopId] = useState<string | null>(null)
  const [address, setAddress] = useState('')
  const [payment, setPayment] = useState<'card' | 'cash'>('cash')
  const [submitting, setSubmitting] = useState(false)
  const [order, setOrder] = useState<Order | null>(null)

  const products = productData?.items ?? []
  const lines = items.map((item) => ({ item, product: products.find((p) => p.id === item.productId) })).filter((l) => l.product)
  const total = lines.reduce((sum, l) => sum + (l.product?.price ?? 0) * l.item.quantity, 0) - bonusesUsed

  if (!lines.length && !order) {
    return (
      <div className="container-page py-8">
        <EmptyState icon="cart" title="Корзина пуста" description="Добавьте товары, чтобы оформить заказ." action={<Link to="/catalog"><Button>В каталог</Button></Link>} />
      </div>
    )
  }

  async function handleSubmit() {
    setSubmitting(true)
    try {
      const result = await ordersApi.createOrder({
        items,
        deliveryMethod,
        shopId: deliveryMethod === 'pickup' ? shopId ?? undefined : undefined,
        address: deliveryMethod === 'courier' ? address : undefined,
        bonusesUsed,
        promoCode: promoCode ?? undefined,
        paymentMethod: payment,
      })
      clear()

      if (payment === 'card' && onlinePaymentAvailable) {
        const returnUrl = `${window.location.origin}/account/orders/${result.id}`
        const { confirmationUrl } = await ordersApi.payOrder(result.id, returnUrl)
        if (confirmationUrl) {
          window.location.href = confirmationUrl
          return
        }
        pushToast('Не удалось создать онлайн-оплату, попробуйте оплатить из личного кабинета', 'error')
      }

      setOrder(result)
      pushToast('Заказ оформлен')
      setStep(3)
    } finally {
      setSubmitting(false)
    }
  }

  const canProceed = [
    !!name && !!phone,
    deliveryMethod === 'pickup' ? !!shopId : !!address,
    true,
  ]

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Корзина', to: '/cart' }, { label: 'Оформление' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Оформление заказа</h1>

      <div className="mt-6 flex gap-2 overflow-x-auto">
        {STEPS.map((label, i) => (
          <div key={label} className={cn('flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium', i === step ? 'bg-graphite-950 text-white' : i < step ? 'bg-success/10 text-success' : 'bg-graphite-100 text-graphite-400')}>
            {i < step ? <Icon name="check" size={14} /> : <span>{i + 1}</span>}
            {label}
          </div>
        ))}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
        <div className="max-w-xl">
          {step === 0 && (
            <div className="space-y-4">
              <Input label="Имя" value={name} onChange={(e) => setName(e.target.value)} placeholder="Александр" />
              <Input label="Телефон" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 (900) 000-00-00" />
              <Input label="Email (опционально)" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              <Button onClick={() => setStep(1)} disabled={!canProceed[0]} fullWidth size="lg">Далее</Button>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div className="flex gap-2">
                <button onClick={() => setDeliveryMethod('pickup')} className={cn('flex-1 rounded-xl border p-4 text-left', deliveryMethod === 'pickup' ? 'border-accent ring-1 ring-accent' : 'border-graphite-200')}>
                  <Icon name="mapPin" size={18} className="mb-1.5 text-graphite-600" />
                  <span className="block text-sm font-medium text-graphite-950">Самовывоз</span>
                  <span className="text-xs text-graphite-500">Бесплатно</span>
                </button>
                <button onClick={() => setDeliveryMethod('courier')} className={cn('flex-1 rounded-xl border p-4 text-left', deliveryMethod === 'courier' ? 'border-accent ring-1 ring-accent' : 'border-graphite-200')}>
                  <Icon name="truck" size={18} className="mb-1.5 text-graphite-600" />
                  <span className="block text-sm font-medium text-graphite-950">Курьером</span>
                  <span className="text-xs text-graphite-500">1-2 дня</span>
                </button>
              </div>

              {deliveryMethod === 'pickup' ? (
                <div className="space-y-2">
                  {(shops ?? []).map((s) => (
                    <button key={s.id} onClick={() => setShopId(s.id)} className={cn('flex w-full items-center justify-between rounded-xl border p-4 text-left', shopId === s.id ? 'border-accent ring-1 ring-accent' : 'border-graphite-200')}>
                      <span>
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-medium text-graphite-950">{s.name}</span>
                          <span className="rounded-full bg-graphite-100 px-2 py-0.5 text-[11px] font-medium text-graphite-500">
                            {s.type === 'service' ? 'Автосервис' : s.type === 'both' ? 'Магазин + СТО' : 'Магазин'}
                          </span>
                        </span>
                        <span className="block text-xs text-graphite-500">{s.address}</span>
                      </span>
                      {shopId === s.id && <Icon name="check" size={16} className="text-accent" />}
                    </button>
                  ))}
                </div>
              ) : (
                <Input label="Адрес доставки" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="ул. Мира, 10, кв. 4" />
              )}

              <div className="flex gap-3">
                <Button variant="outline" onClick={() => setStep(0)}>Назад</Button>
                <Button className="flex-1" onClick={() => setStep(2)} disabled={!canProceed[1]}>Далее</Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <button onClick={() => setPayment('cash')} className={cn('flex w-full items-center justify-between rounded-xl border p-4 text-left', payment === 'cash' ? 'border-accent ring-1 ring-accent' : 'border-graphite-200')}>
                <span className="text-sm font-medium text-graphite-950">Наличными при получении</span>
                {payment === 'cash' && <Icon name="check" size={16} className="text-accent" />}
              </button>
              <button
                onClick={() => onlinePaymentAvailable && setPayment('card')}
                disabled={!onlinePaymentAvailable}
                title={onlinePaymentAvailable ? undefined : 'Онлайн-оплата в тестовом режиме — пока недоступна для реальных заказов'}
                className={cn(
                  'flex w-full items-center justify-between rounded-xl border p-4 text-left',
                  !onlinePaymentAvailable && 'cursor-not-allowed opacity-50',
                  payment === 'card' && onlinePaymentAvailable ? 'border-accent ring-1 ring-accent' : 'border-graphite-200',
                )}
              >
                <span className="flex items-center gap-2 text-sm font-medium text-graphite-950">
                  Картой онлайн
                  {!onlinePaymentAvailable && <span className="rounded-full bg-graphite-100 px-2 py-0.5 text-[11px] font-medium text-graphite-500">тест</span>}
                </span>
                {payment === 'card' && onlinePaymentAvailable && <Icon name="check" size={16} className="text-accent" />}
              </button>
              {!onlinePaymentAvailable && (
                <p className="text-xs text-graphite-400">Онлайн-оплата картой сейчас в тестовом режиме, доступна только оплата наличными при получении.</p>
              )}

              <div className="flex gap-3">
                <Button variant="outline" onClick={() => setStep(1)}>Назад</Button>
                <Button className="flex-1" loading={submitting} onClick={handleSubmit}>
                  {payment === 'card' && onlinePaymentAvailable ? `Перейти к оплате ${formatPrice(total)}` : `Оформить заказ на ${formatPrice(total)}`}
                </Button>
              </div>
            </div>
          )}

          {step === 3 && order && (
            <div className="rounded-2xl border border-success/30 bg-success/5 p-6 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-success">
                <Icon name="checkCircle" size={28} />
              </div>
              <h2 className="text-xl font-bold text-graphite-950">Заказ №{order.number} оформлен</h2>
              <p className="mt-2 text-graphite-600">Мы отправим статус заказа в личный кабинет.</p>
              <Link to="/account/orders">
                <Button className="mt-5" fullWidth>Мои заказы</Button>
              </Link>
            </div>
          )}
        </div>

        {step < 3 && (
          <aside className="h-fit space-y-3 rounded-2xl border border-graphite-100 p-5">
            <h3 className="text-sm font-semibold text-graphite-950">Ваш заказ</h3>
            {lines.map(({ item, product }) => (
              <div key={item.productId} className="flex justify-between text-sm">
                <span className="line-clamp-1 text-graphite-600">{product!.title} × {item.quantity}</span>
                <span className="shrink-0 font-medium text-graphite-950">{formatPrice(product!.price * item.quantity)}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-graphite-100 pt-3 text-base font-bold text-graphite-950">
              <span>Итого</span>
              <span>{formatPrice(total)}</span>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
