import { NavLink } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { useCartStore } from '../../store/useCartStore'
import { cn } from '../../utils/cn'

const ITEMS = [
  { to: '/', label: 'Главная', icon: 'car' as const, end: true },
  { to: '/catalog', label: 'Каталог', icon: 'bag' as const },
  { to: '/auto', label: 'Авто', icon: 'car' as const, accent: true },
  { to: '/cart', label: 'Корзина', icon: 'cart' as const },
  { to: '/account', label: 'Кабинет', icon: 'user' as const },
]

export function MobileNav() {
  const cartCount = useCartStore((s) => s.items.reduce((sum, i) => sum + i.quantity, 0))

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex h-16 border-t border-graphite-100 bg-white/95 backdrop-blur lg:hidden">
      {ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            cn(
              'relative flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium',
              isActive ? 'text-accent' : 'text-graphite-500',
            )
          }
        >
          {({ isActive }) => (
            <>
              <span
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full',
                  item.accent && isActive && 'bg-accent text-white',
                  item.accent && !isActive && 'bg-graphite-950 text-white',
                )}
              >
                <Icon name={item.icon} size={item.accent ? 17 : 20} />
              </span>
              {item.label}
              {item.to === '/cart' && cartCount > 0 && (
                <span className="absolute right-4 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-semibold text-white">
                  {cartCount}
                </span>
              )}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
