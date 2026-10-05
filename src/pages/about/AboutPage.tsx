import { Breadcrumbs } from '../../components/ui/Breadcrumbs'

const STATS = [
  { value: '3', label: 'точки в городе' },
  { value: '11', label: 'категорий каталога' },
  { value: '1', label: 'аккаунт на все сервисы' },
  { value: '24/7', label: 'доступ к личному кабинету' },
]

export default function AboutPage() {
  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'О нас' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">О проекте Спорт-авто</h1>
      <p className="mt-4 max-w-2xl text-graphite-600">
        Спорт-авто — это единая платформа для владельцев автомобилей: запчасти, автосервис и снабжение бизнеса в одном личном кабинете.
        Мы объединяем магазин, сервис и оптовые продажи в одну экосистему, чтобы вам не приходилось иметь дело с разными сайтами и аккаунтами.
      </p>
      <p className="mt-3 max-w-2xl text-sm text-graphite-500">
        Владелец сайта: Кирилл Комиссаров.
      </p>

      <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {STATS.map((s) => (
          <div key={s.label} className="rounded-2xl bg-graphite-50 p-5 text-center">
            <p className="text-2xl font-bold text-graphite-950 sm:text-3xl">{s.value}</p>
            <p className="mt-1 text-sm text-graphite-500">{s.label}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
