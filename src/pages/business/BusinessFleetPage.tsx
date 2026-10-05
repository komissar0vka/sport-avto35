import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Icon } from '../../components/ui/Icon'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { formatMileage, formatPrice } from '../../utils/format'

const FLEET = [
  { id: 'f1', make: 'Ford', model: 'Transit', mileage: 142000, expenses: 186400, nextService: '3 200 км' },
  { id: 'f2', make: 'KIA', model: 'Rio', mileage: 58000, expenses: 64200, nextService: '5 000 км' },
  { id: 'f3', make: 'ГАЗель', model: 'Next', mileage: 210000, expenses: 312800, nextService: '900 км' },
  { id: 'f4', make: 'Toyota', model: 'Camry', mileage: 34000, expenses: 41500, nextService: '8 000 км' },
]

export default function BusinessFleetPage() {
  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'B2B', to: '/business' }, { label: 'Автопарк' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Автопарк компании</h1>
      <p className="mt-2 max-w-xl text-graphite-500">Учёт пробега, ТО, ремонта и расходов по каждому автомобилю в парке.</p>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FLEET.map((v) => (
          <div key={v.id} className="overflow-hidden rounded-2xl border border-graphite-100 bg-white">
            <ImagePlaceholder seed={v.id} icon="truck" className="h-28 w-full" />
            <div className="p-4">
              <h3 className="text-[15px] font-semibold text-graphite-950">{v.make} {v.model}</h3>
              <div className="mt-3 space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-graphite-500">Пробег</span><span className="font-medium text-graphite-950">{formatMileage(v.mileage)}</span></div>
                <div className="flex justify-between"><span className="text-graphite-500">Расходы</span><span className="font-medium text-graphite-950">{formatPrice(v.expenses)}</span></div>
                <div className="flex justify-between items-center"><span className="text-graphite-500">След. ТО</span><span className="flex items-center gap-1 font-medium text-accent"><Icon name="clock" size={13} /> {v.nextService}</span></div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
