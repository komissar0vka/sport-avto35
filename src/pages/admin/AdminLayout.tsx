import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '../../components/ui/Icon'
import { ToastContainer } from '../../components/ui/Toast'
import { AAvatar, ADropdown, ADropdownItem } from '../../components/admin-ui'
import { cn } from '../../utils/cn'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'

const NAV_BY_ROLE: Record<string, { to: string; label: string; icon: IconName }[]> = {
  admin: [
    { to: '/admin/bookings', label: 'Записи', icon: 'calendar' },
    { to: '/admin/products', label: 'Товары', icon: 'bag' },
    { to: '/admin/fitment', label: 'Совместимость с авто', icon: 'car' },
    { to: '/admin/orders', label: 'Заказы', icon: 'cart' },
    { to: '/admin/content', label: 'Блог и акции', icon: 'file' },
    { to: '/admin/employees', label: 'Сотрудники', icon: 'user' },
    { to: '/admin/schedule', label: 'График работы', icon: 'clock' },
    { to: '/admin/push', label: 'Push-уведомления', icon: 'bell' },
    { to: '/admin/settings', label: 'Настройки', icon: 'settings' },
  ],
  call_center: [
    { to: '/admin/bookings', label: 'Записи', icon: 'calendar' },
    { to: '/admin/settings', label: 'Настройки', icon: 'settings' },
  ],
  sto_admin: [
    { to: '/admin/bookings', label: 'Записи', icon: 'calendar' },
    { to: '/admin/employees', label: 'Сотрудники', icon: 'user' },
    { to: '/admin/schedule', label: 'График работы', icon: 'clock' },
    { to: '/admin/settings', label: 'Настройки', icon: 'settings' },
  ],
  master: [
    { to: '/admin/bookings', label: 'Записи', icon: 'calendar' },
    { to: '/admin/settings', label: 'Настройки', icon: 'settings' },
  ],
}

const SCHEDULE_LABEL = 'Моё расписание'
const PERSONAL_ACCOUNT = { to: '/admin/settings', label: 'Личный кабинет', icon: 'user' as IconName }

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  call_center: 'Колцентр',
  sto_admin: 'Администратор СТО',
  master: 'Мастер',
}

const COLLAPSE_KEY = 'admin_sidebar_collapsed'

function BranchDropdown({ collapsed }: { collapsed: boolean }) {
  const { shops, shopId, setShopId } = useAdminShopStore()
  const current = shops.find((s) => s.id === shopId) ?? shops[0]

  return (
    <ADropdown
      width={340}
      trigger={({ toggle }) => (
        <button
          onClick={toggle}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[#F5F6F8]',
            collapsed && 'justify-center px-0',
          )}
        >
          <img src="/img/brand/logo-mark.png" alt="" className="h-8 w-8 shrink-0 rounded-lg object-contain" />
          {!collapsed && (
            // ADropdown's trigger wrapper is `inline-block` (shrink-to-fit), so a percentage-based
            // `flex-1`/`min-w-0` never gets a real width to truncate against and long shop names
            // silently overflow past the sidebar. Capped in px here (not on the shared ADropdown
            // component, to avoid touching its other call sites) so it actually ellipsizes.
            <span className="min-w-0 flex-1" style={{ maxWidth: 128 }}>
              <span className="block truncate text-[13px] font-semibold leading-tight text-[var(--a-text)]">
                {current?.name ?? 'Спорт-авто'}
              </span>
              {current?.address && <span className="block truncate text-[11px] leading-tight text-[var(--a-text-muted)]">{current.address}</span>}
            </span>
          )}
          {!collapsed && shops.length > 1 && <Icon name="chevronDown" size={14} className="shrink-0 text-[var(--a-text-muted)]" />}
        </button>
      )}
    >
      <div className="flex items-center justify-between px-3.5 pb-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Филиалы</span>
      </div>
      {shops.map((s) => (
        <button
          key={s.id}
          onClick={() => setShopId(s.id)}
          className={cn(
            'flex w-full flex-col items-start px-3.5 py-2 text-left text-sm hover:bg-[#F5F6F8]',
            s.id === shopId && 'bg-[var(--a-accent-light)]',
          )}
        >
          <span className="font-medium text-[var(--a-text)]">{s.name}</span>
          {s.address && <span className="text-xs text-[var(--a-text-muted)]">{s.address}</span>}
        </button>
      ))}
    </ADropdown>
  )
}

export default function AdminLayout() {
  const { admin, status, init, logout } = useAdminAuthStore()
  const { load: loadShops } = useAdminShopStore()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(() => typeof window !== 'undefined' && localStorage.getItem(COLLAPSE_KEY) === '1')
  // Below the md breakpoint the sidebar is an off-canvas drawer instead of a static column — the
  // desktop icon-only "collapsed" state doesn't make sense there (nothing to slide in narrower).
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  useEffect(() => {
    if (status === 'idle') init()
  }, [status, init])

  useEffect(() => {
    loadShops()
  }, [loadShops])

  function toggleCollapsed() {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1')
      return !c
    })
  }

  if (status !== 'ready') {
    return <div className="flex min-h-screen items-center justify-center text-graphite-400">Загрузка…</div>
  }

  if (!admin) {
    navigate('/admin/login', { replace: true })
    return null
  }

  const nav = [...(NAV_BY_ROLE[admin.role] ?? NAV_BY_ROLE.master)]
  if (admin.role === 'master') {
    nav.splice(nav.length - 1, 0, { to: `/admin/schedule/${admin.id}`, label: SCHEDULE_LABEL, icon: 'calendar' })
  }
  nav.push(PERSONAL_ACCOUNT)

  const displayName = admin.fullName || admin.username

  return (
    <div className="admin-scope flex min-h-screen bg-[var(--a-bg)]">
      {mobileNavOpen && (
        <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={() => setMobileNavOpen(false)} />
      )}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[220px] shrink-0 flex-col border-r border-[var(--a-border-light)] bg-[var(--a-surface)] transition-transform duration-150 print:hidden',
          'md:relative md:z-auto md:translate-x-0 md:transition-[width]',
          collapsed ? 'md:w-16' : 'md:w-[196px]',
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center gap-1.5 border-b border-[var(--a-border-light)] px-3 py-3">
          <button
            onClick={() => {
              toggleCollapsed()
              setMobileNavOpen((v) => !v)
            }}
            title={collapsed ? 'Развернуть меню' : 'Свернуть меню'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--a-border)] text-[var(--a-text-secondary)] hover:border-[var(--a-text-muted)] hover:text-[var(--a-text)]"
          >
            <Icon name="menu" size={18} />
          </button>
        </div>

        <div className="border-b border-[var(--a-border-light)] px-2 py-3">
          <BranchDropdown collapsed={collapsed} />
        </div>

        <nav className="flex-1 space-y-0.5 px-2 py-3">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/admin/bookings'}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                  collapsed && 'justify-center px-0',
                  isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
                )
              }
            >
              <Icon name={item.icon} size={18} />
              {!collapsed && item.label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-[var(--a-border-light)] p-2">
          <ADropdown
            align="start"
            width={180}
            trigger={({ toggle }) => (
              <button onClick={toggle} className={cn('flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-[#F5F6F8]', collapsed && 'justify-center px-0')}>
                <AAvatar label={displayName} size={32} />
                {!collapsed && (
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-[13px] font-medium text-[var(--a-text)]">{displayName}</span>
                    <span className="block truncate text-[11px] text-[var(--a-text-muted)]">{ROLE_LABELS[admin.role] ?? admin.role}</span>
                  </span>
                )}
              </button>
            )}
          >
            <ADropdownItem
              icon={<Icon name="logout" size={16} />}
              onClick={async () => {
                await logout()
                navigate('/admin/login', { replace: true })
              }}
            >
              Выйти
            </ADropdownItem>
          </ADropdown>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-4 sm:px-8 sm:py-8">
        <button
          onClick={() => setMobileNavOpen(true)}
          className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--a-border)] text-[var(--a-text-secondary)] hover:border-[var(--a-text-muted)] hover:text-[var(--a-text)] md:hidden print:hidden"
          title="Меню"
        >
          <Icon name="menu" size={18} />
        </button>
        <Outlet />
      </main>
      <ToastContainer />
    </div>
  )
}
