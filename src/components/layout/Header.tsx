import { useEffect, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { UniversalSearch } from '../features/UniversalSearch'
import { useCartStore } from '../../store/useCartStore'
import { useFavoritesStore } from '../../store/useFavoritesStore'
import { useActiveVehicle } from '../../hooks/useActiveVehicle'
import { useAuthStore } from '../../store/useAuthStore'
import { cn } from '../../utils/cn'
import { CartDrawer } from '../features/CartDrawer'
import { settingsApi } from '../../api'
import type { SiteSettings } from '../../api/settings'

const NAV_LINKS = [
  { to: '/catalog', label: 'Каталог' },
  { to: '/service', label: 'Автосервис' },
  { to: '/shops', label: 'Магазины' },
  { to: '/offers', label: 'Акции' },
  { to: '/business', label: 'B2B' },
]

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

export function Header() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [contactsOpen, setContactsOpen] = useState(false)
  const [settings, setSettings] = useState<SiteSettings | null>(null)
  const cartCount = useCartStore((s) => s.items.reduce((sum, i) => sum + i.quantity, 0))
  const favoritesCount = useFavoritesStore((s) => s.ids.size)
  const { activeVehicle } = useActiveVehicle()
  const authUser = useAuthStore((s) => s.user)

  useEffect(() => {
    settingsApi.getSettings().then(setSettings).catch(() => {})
  }, [])

  const contactLinks = [
    settings?.telegramUrl && { label: 'Telegram', href: settings.telegramUrl },
    settings?.vkUrl && { label: 'VK', href: settings.vkUrl },
    settings?.maxUrl && { label: 'MAX', href: settings.maxUrl },
    settings?.whatsappUrl && { label: 'WhatsApp', href: settings.whatsappUrl },
  ].filter((l): l is { label: string; href: string } => Boolean(l))

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-graphite-100 bg-white/95 backdrop-blur">
        <div className="container-page flex h-16 items-center gap-4 lg:h-[72px]">
          <button
            className="flex h-9 w-9 items-center justify-center rounded-full text-graphite-700 hover:bg-graphite-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Меню"
          >
            <Icon name="menu" size={22} />
          </button>

          <Link to="/" className="flex shrink-0 items-center gap-2">
            <img src="/img/brand/logo-mark.png" alt="Спорт-авто" className="h-9 w-auto lg:h-10" />
          </Link>

          <nav className="hidden flex-1 items-center justify-center gap-1 lg:flex">
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  cn(
                    'rounded-full px-4 py-2 text-[15px] font-medium transition-colors',
                    isActive ? 'bg-graphite-950 text-white' : 'text-graphite-700 hover:bg-graphite-100',
                  )
                }
              >
                {link.label}
              </NavLink>
            ))}

            <div className="relative">
              <button
                type="button"
                onClick={() => setContactsOpen((v) => !v)}
                className={cn(
                  'flex items-center gap-1 rounded-full px-4 py-2 text-[15px] font-medium transition-colors',
                  contactsOpen ? 'bg-graphite-950 text-white' : 'text-graphite-700 hover:bg-graphite-100',
                )}
              >
                Контакты
                <Icon name="chevronDown" size={14} />
              </button>
              {contactsOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setContactsOpen(false)} />
                  <div className="absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 rounded-2xl border border-graphite-100 bg-white p-2 shadow-xl">
                    {settings?.phone && (
                      <a
                        href={telHref(settings.phone)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-graphite-800 hover:bg-graphite-100"
                      >
                        <Icon name="phone" size={16} />
                        {settings.phone}
                      </a>
                    )}
                    <Link
                      to="/contacts"
                      onClick={() => setContactsOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-graphite-800 hover:bg-graphite-100"
                    >
                      <Icon name="mapPin" size={16} />
                      Адреса и магазины
                    </Link>
                    {contactLinks.length > 0 && (
                      <div className="mt-1 flex flex-col gap-0.5 border-t border-graphite-100 pt-1">
                        {contactLinks.map((l) => (
                          <a
                            key={l.label}
                            href={l.href}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl px-3 py-2 text-sm text-graphite-800 hover:bg-graphite-100"
                          >
                            {l.label}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </nav>

          <div className="hidden max-w-xs flex-1 lg:block xl:max-w-sm">
            <UniversalSearch variant="header" />
          </div>

          <div className="ml-auto flex items-center gap-1 lg:ml-0">
            <Link
              to="/auto"
              className="mr-1 hidden items-center gap-1.5 rounded-full border border-graphite-200 px-3 py-1.5 text-sm font-medium text-graphite-700 hover:border-graphite-950 md:flex"
            >
              <Icon name="car" size={16} />
              {activeVehicle ? `${activeVehicle.make} ${activeVehicle.model}` : 'Мой автомобиль'}
            </Link>
            <button
              className="flex h-9 w-9 items-center justify-center rounded-full text-graphite-700 hover:bg-graphite-100 lg:hidden"
              onClick={() => setSearchOpen(true)}
              aria-label="Поиск"
            >
              <Icon name="search" size={20} />
            </button>
            <Link to="/account/favorites" className="relative hidden h-9 w-9 items-center justify-center rounded-full text-graphite-700 hover:bg-graphite-100 sm:flex" aria-label="Избранное">
              <Icon name="heart" size={20} />
              {favoritesCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">
                  {favoritesCount}
                </span>
              )}
            </Link>
            <Link
              to="/account"
              className={cn(
                'hidden h-9 w-9 items-center justify-center rounded-full sm:flex',
                authUser ? 'bg-accent/10 text-accent hover:bg-accent/20' : 'text-graphite-700 hover:bg-graphite-100',
              )}
              aria-label="Личный кабинет"
            >
              <Icon name="user" size={20} />
            </Link>
            <button
              onClick={() => setCartOpen(true)}
              className="relative flex h-9 w-9 items-center justify-center rounded-full text-graphite-700 hover:bg-graphite-100"
              aria-label="Корзина"
            >
              <Icon name="cart" size={20} />
              {cartCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {searchOpen && (
          <div className="border-t border-graphite-100 p-3 lg:hidden">
            <UniversalSearch variant="header" />
          </div>
        )}
      </header>

      {mobileOpen && (
        <div className="fixed inset-0 z-[90] lg:hidden">
          <div className="absolute inset-0 bg-ink/50" onClick={() => setMobileOpen(false)} />
          <div className="absolute left-0 top-0 h-full w-72 max-w-[80vw] bg-white p-5 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <img src="/img/brand/logo-mark.png" alt="Спорт-авто" className="h-9 w-auto" />
              <button onClick={() => setMobileOpen(false)} aria-label="Закрыть" className="rounded-full p-1.5 hover:bg-graphite-100">
                <Icon name="close" size={20} />
              </button>
            </div>
            <nav className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn('rounded-xl px-3 py-3 text-[15px] font-medium', isActive ? 'bg-graphite-950 text-white' : 'text-graphite-800 hover:bg-graphite-100')
                  }
                >
                  {link.label}
                </NavLink>
              ))}
              <NavLink to="/auto" onClick={() => setMobileOpen(false)} className="rounded-xl px-3 py-3 text-[15px] font-medium text-graphite-800 hover:bg-graphite-100">
                Мой автомобиль
              </NavLink>
              <NavLink to="/account" onClick={() => setMobileOpen(false)} className="rounded-xl px-3 py-3 text-[15px] font-medium text-graphite-800 hover:bg-graphite-100">
                Личный кабинет
              </NavLink>
              <NavLink to="/contacts" onClick={() => setMobileOpen(false)} className="rounded-xl px-3 py-3 text-[15px] font-medium text-graphite-800 hover:bg-graphite-100">
                Контакты
              </NavLink>
              {contactLinks.length > 0 && (
                <div className="mt-1 flex flex-col gap-0.5 border-t border-graphite-100 pt-2">
                  {contactLinks.map((l) => (
                    <a
                      key={l.label}
                      href={l.href}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-xl px-3 py-2 text-sm text-graphite-600 hover:bg-graphite-100"
                    >
                      {l.label}
                    </a>
                  ))}
                </div>
              )}
            </nav>
          </div>
        </div>
      )}

      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </>
  )
}
