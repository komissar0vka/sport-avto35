import { Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { Input } from '../../components/ui/Input'
import { useState } from 'react'
import { useToastStore } from '../../store/useToastStore'

const SECTIONS = [
  { icon: 'bag' as const, title: 'Оптовые продажи', text: 'Специальные цены при заказе от объёма, отгрузка со склада.' },
  { icon: 'building' as const, title: 'Корпоративные клиенты', text: 'Индивидуальные условия обслуживания для компаний.' },
  { icon: 'truck' as const, title: 'Автопарки', text: 'Учёт всех автомобилей компании, история и расходы по каждому.' },
  { icon: 'wrench' as const, title: 'Снабжение СТО', text: 'Регулярные поставки запчастей и расходников для сервисов.' },
  { icon: 'bolt' as const, title: 'Оборудование', text: 'Поставка профессионального оборудования для автосервисов.' },
  { icon: 'user' as const, title: 'Персональный менеджер', text: 'Отдельный менеджер для всех вопросов по счетам и заказам.' },
]

export default function BusinessPage() {
  const [phone, setPhone] = useState('')
  const [sent, setSent] = useState(false)
  const pushToast = useToastStore((s) => s.push)

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'B2B' }]} />
      <div className="mt-3 grid grid-cols-1 items-center gap-8 lg:grid-cols-2">
        <div>
          <h1 className="text-3xl font-bold text-graphite-950 sm:text-4xl">Спорт-авто для бизнеса</h1>
          <p className="mt-3 max-w-lg text-graphite-500">Опт, снабжение СТО, автопарки и специальные цены — с персональным менеджером на связи.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/business/fleet">
              <Button icon={<Icon name="truck" size={17} />}>Автопарк компании</Button>
            </Link>
          </div>
        </div>
        <div className="rounded-2xl border border-graphite-100 bg-graphite-50 p-6">
          <h3 className="text-[15px] font-semibold text-graphite-950">Оставить заявку на подключение</h3>
          <p className="mt-1 text-sm text-graphite-500">Менеджер свяжется с вами в течение рабочего дня.</p>
          {sent ? (
            <p className="mt-4 flex items-center gap-2 text-sm font-medium text-success">
              <Icon name="check" size={16} /> Заявка отправлена
            </p>
          ) : (
            <div className="mt-4 flex gap-2">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 (900) 000-00-00" className="flex-1" />
              <Button
                onClick={() => {
                  if (!phone) return
                  setSent(true)
                  pushToast('Заявка отправлена, менеджер свяжется с вами')
                }}
              >
                Отправить
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SECTIONS.map((s) => (
          <div key={s.title} className="rounded-2xl border border-graphite-100 p-6">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-graphite-100 text-graphite-700">
              <Icon name={s.icon} size={20} />
            </div>
            <h3 className="mt-4 text-[15px] font-semibold text-graphite-950">{s.title}</h3>
            <p className="mt-2 text-sm text-graphite-500">{s.text}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
