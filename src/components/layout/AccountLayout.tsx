import type { ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { cn } from '../../utils/cn'
import { useAuthStore } from '../../store/useAuthStore'

const NAV = [
  { to: '/account', label: 'Обзор', icon: 'user' as const, end: true },
  { to: '/account/cars', label: 'Мои автомобили', icon: 'car' as const },
  { to: '/account/orders', label: 'Заказы', icon: 'bag' as const },
  { to: '/account/bookings', label: 'Записи в сервис', icon: 'wrench' as const },
  { to: '/account/service-history', label: 'История обслуживания', icon: 'clock' as const },
  { to: '/account/bonuses', label: 'Бонусы', icon: 'gift' as const },
  { to: '/account/favorites', label: 'Избранное', icon: 'heart' as const },
  { to: '/account/documents', label: 'Документы', icon: 'file' as const },
  { to: '/account/settings', label: 'Настройки', icon: 'settings' as const },
]

export function AccountLayout({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()

  return (
    <div className="container-page py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-graphite-950 sm:text-4xl">Личный кабинет</h1>
          {user && <p className="mt-1 text-sm text-graphite-500">{user.email}</p>}
        </div>
        <button
          onClick={async () => {
            await logout()
            navigate('/')
          }}
          className="flex items-center gap-1.5 rounded-full border border-graphite-200 px-3.5 py-2 text-sm font-medium text-graphite-600 hover:border-graphite-950 hover:text-graphite-950"
        >
          <Icon name="close" size={15} /> Выйти
        </button>
      </div>
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[240px_1fr]">
        <nav className="scrollbar-none flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap',
                  isActive ? 'bg-graphite-950 text-white' : 'text-graphite-600 hover:bg-graphite-100',
                )
              }
            >
              <Icon name={item.icon} size={16} /> {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  )
}
