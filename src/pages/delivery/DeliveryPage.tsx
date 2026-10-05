import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Icon } from '../../components/ui/Icon'

const OPTIONS = [
  { icon: 'mapPin' as const, title: 'Самовывоз', text: 'Бесплатно из любого магазина Спорт-авто. Готовность — от 30 минут после подтверждения наличия.' },
  { icon: 'truck' as const, title: 'Курьерская доставка', text: 'По городу — на следующий день. Стоимость зависит от объёма заказа, рассчитывается в корзине.' },
  { icon: 'bag' as const, title: 'Доставка транспортной компанией', text: 'В другие регионы — сроки и стоимость уточняются при оформлении заказа.' },
]

export default function DeliveryPage() {
  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Доставка' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Доставка и самовывоз</h1>

      <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {OPTIONS.map((o) => (
          <div key={o.title} className="rounded-2xl border border-graphite-100 p-6">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-graphite-100 text-graphite-700">
              <Icon name={o.icon} size={20} />
            </div>
            <h3 className="mt-4 text-[15px] font-semibold text-graphite-950">{o.title}</h3>
            <p className="mt-2 text-sm text-graphite-500">{o.text}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
