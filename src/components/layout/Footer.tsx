import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { settingsApi } from '../../api'
import type { SiteSettings } from '../../api/settings'

const COLUMNS = [
  {
    title: 'Магазин',
    links: [
      { to: '/catalog', label: 'Каталог' },
      { to: '/offers', label: 'Акции' },
      { to: '/delivery', label: 'Доставка' },
      { to: '/cart', label: 'Корзина' },
    ],
  },
  {
    title: 'Автосервис',
    links: [
      { to: '/service', label: 'Все услуги' },
      { to: '/service/booking', label: 'Записаться' },
      { to: '/shops', label: 'Магазины и сервисы' },
    ],
  },
  {
    title: 'Компания',
    links: [
      { to: '/about', label: 'О нас' },
      { to: '/business', label: 'B2B' },
      { to: '/blog', label: 'Блог' },
      { to: '/contacts', label: 'Контакты' },
    ],
  },
  {
    title: 'Клиентам',
    links: [
      { to: '/account', label: 'Личный кабинет' },
      { to: '/account/bonuses', label: 'Бонусная программа' },
      { to: '/account/orders', label: 'Мои заказы' },
      { to: '/privacy', label: 'Политика конфиденциальности' },
    ],
  },
]

const DEFAULT_PHONE = '+7 (8172) 54-00-44'

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

export function Footer() {
  const [settings, setSettings] = useState<SiteSettings | null>(null)

  useEffect(() => {
    settingsApi.getSettings().then(setSettings).catch(() => {})
  }, [])

  const phone = settings?.phone ?? DEFAULT_PHONE

  return (
    <footer className="mt-24 border-t border-graphite-100 bg-graphite-950 text-graphite-300">
      <div className="container-page py-14">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4 lg:grid-cols-6">
          <div className="col-span-2 lg:col-span-2">
            <img src="/img/brand/logo-wide.png" alt="Спорт-авто" className="h-10 w-auto max-w-full" />
            <p className="mt-4 max-w-xs text-sm text-graphite-400">
              Запчасти, обслуживание и сервис в одном месте. Один аккаунт — один автомобиль — все возможности Спорт-авто.
            </p>
            <div className="mt-4 flex items-center gap-2 text-sm text-graphite-300">
              <Icon name="phone" size={15} />
              <a href={telHref(phone)} className="hover:text-white">{phone}</a>
            </div>
            {(settings?.vkUrl || settings?.telegramUrl || settings?.whatsappUrl || settings?.maxUrl) && (
              <div className="mt-3 flex items-center gap-3">
                {settings.vkUrl && (
                  <a href={settings.vkUrl} target="_blank" rel="noreferrer" className="text-sm text-graphite-400 hover:text-white">VK</a>
                )}
                {settings.telegramUrl && (
                  <a href={settings.telegramUrl} target="_blank" rel="noreferrer" className="text-sm text-graphite-400 hover:text-white">Telegram</a>
                )}
                {settings.maxUrl && (
                  <a href={settings.maxUrl} target="_blank" rel="noreferrer" className="text-sm text-graphite-400 hover:text-white">MAX</a>
                )}
                {settings.whatsappUrl && (
                  <a href={settings.whatsappUrl} target="_blank" rel="noreferrer" className="text-sm text-graphite-400 hover:text-white">WhatsApp</a>
                )}
              </div>
            )}
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title}>
              <h4 className="text-sm font-semibold text-white">{col.title}</h4>
              <ul className="mt-3 space-y-2">
                {col.links.map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="text-sm text-graphite-400 hover:text-white">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-col gap-3 border-t border-graphite-800 pt-6 text-xs text-graphite-500 sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Спорт-авто · Кирилл Комиссаров. Все права защищены.</span>
          <span>avto.komissarovka.ru — единая платформа запчастей и автосервиса</span>
        </div>
      </div>
    </footer>
  )
}
