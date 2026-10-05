import { useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '../../components/ui/Icon'
import { ToastContainer } from '../../components/ui/Toast'
import { AAvatar, ADropdown, ADropdownItem } from '../../components/admin-ui'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useAsync } from '../../hooks/useAsync'
import * as deskApi from '../../api/stoDesk'
import { cn } from '../../utils/cn'
import { BASE, DeskProvider, addDaysIso, todayIso, useDesk, useShopBookings } from './shared'

// sto.komissarovka.ru/testnewdesign — trial workspace for the СТО administrator, built around
// one morning routine: see what needs me → confirm new → watch today's arrivals → hand over to
// masters → close. Runs side by side with the current sto. app; same login, same data.

const ROLE_LABELS: Record<string, string> = {
  admin: 'Руководитель',
  sto_admin: 'Администратор СТО',
  call_center: 'Колл-центр',
}

interface NavItem {
  to: string
  label: string
  icon: IconName
  badge?: number
  badgeTone?: 'accent' | 'warn'
  end?: boolean
}

function ShopPicker() {
  const { shops, shopId, setShopId } = useAdminShopStore()
  const current = shops.find((s) => s.id === shopId) ?? shops[0]
  if (!current) return null
  return (
    <ADropdown
      width={280}
      trigger={({ toggle }) => (
        <button
          onClick={toggle}
          className="flex w-full items-center gap-2 rounded-lg border border-[var(--a-border)] px-2.5 py-2 text-left hover:border-[var(--a-text-muted)]"
        >
          <Icon name="mapPin" size={16} className="shrink-0 text-[var(--a-text-muted)]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] uppercase tracking-wide text-[var(--a-text-muted)]">Филиал</span>
            <span className="block truncate text-[13px] font-medium text-[var(--a-text)]">{current.name.replace('Спорт-авто на ', '')}</span>
          </span>
          {shops.length > 1 && <Icon name="chevronDown" size={14} className="shrink-0 text-[var(--a-text-muted)]" />}
        </button>
      )}
    >
      {shops.map((s) => (
        <button
          key={s.id}
          onClick={() => setShopId(s.id)}
          className={cn('flex w-full flex-col items-start px-3.5 py-2 text-left text-sm hover:bg-[#F5F6F8]', s.id === shopId && 'bg-[var(--a-accent-light)]')}
        >
          <span className="font-medium text-[var(--a-text)]">{s.name}</span>
          {s.address && <span className="text-xs text-[var(--a-text-muted)]">{s.address}</span>}
        </button>
      ))}
    </ADropdown>
  )
}

function Shell() {
  const { admin, logout } = useAdminAuthStore()
  const { shopId } = useAdminShopStore()
  const { version } = useDesk()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  useEffect(() => setMobileOpen(false), [location.pathname])

  const today = todayIso()
  const { data: upcoming } = useShopBookings(shopId, today, addDaysIso(today, 60))
  const { data: chats } = useAsync(() => deskApi.getChats(shopId), [shopId, version])
  const newCount = (upcoming ?? []).filter((b) => b.status === 'pending').length
  const unread = (chats ?? []).reduce((n, c) => n + c.unread, 0)

  if (!admin) return null
  // A computer left in «Режим мастера» stays there until an admin leaves it with their password.
  let locked = false
  try {
    locked = localStorage.getItem('sto-terminal-lock') === '1'
  } catch {
    locked = false
  }
  if (locked && !location.pathname.startsWith(`${BASE}/terminal`)) return <Navigate to={`${BASE}/terminal`} replace />
  // «Режим мастера» takes the whole screen — no admin navigation on the shop-floor terminal.
  if (location.pathname.startsWith(`${BASE}/terminal`)) {
    return (
      <>
        <Outlet />
        <ToastContainer />
      </>
    )
  }
  const isManager = admin.role === 'admin' || admin.role === 'sto_admin'

  // Menu follows the user's permissions (server/src/permissions.js) — the server enforces the same.
  const perms = new Set(admin.permissions ?? [])
  const has = (p: string) => perms.has(p)
  const main: NavItem[] = [
    { to: BASE, label: 'Рабочий стол', icon: 'home', end: true },
    ...(has('bookings.view')
      ? ([
          { to: `${BASE}/new`, label: 'Новые записи', icon: 'bell', badge: newCount, badgeTone: 'warn' },
          { to: `${BASE}/bookings`, label: 'Записи', icon: 'calendar' },
        ] as NavItem[])
      : []),
    ...(has('clients.view') ? [{ to: `${BASE}/clients`, label: 'Клиенты', icon: 'users' } as NavItem] : []),
    ...(has('chats.use') ? [{ to: `${BASE}/chats`, label: 'Чаты', icon: 'chat', badge: unread, badgeTone: 'accent' } as NavItem] : []),
  ]
  const setup: NavItem[] = [
    ...(has('services.view') ? [{ to: `${BASE}/services`, label: 'Услуги', icon: 'wrench' } as NavItem] : []),
    ...(isManager && has('employees.view') ? [{ to: `${BASE}/staff`, label: 'Мастера', icon: 'user' } as NavItem] : []),
    ...(isManager && has('schedule.view') ? [{ to: `${BASE}/schedule`, label: 'График', icon: 'clock' } as NavItem] : []),
    ...(isManager ? [{ to: `${BASE}/branch`, label: 'Филиал', icon: 'building' } as NavItem] : []),
    ...(has('users.view') ? [{ to: `${BASE}/users`, label: 'Пользователи системы', icon: 'users' } as NavItem] : []),
    ...(has('history.view') ? [{ to: `${BASE}/history`, label: 'История', icon: 'list' } as NavItem] : []),
    { to: `${BASE}/settings`, label: 'Настройки', icon: 'settings' },
  ]

  const link = (item: NavItem) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
          isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
        )
      }
    >
      <Icon name={item.icon} size={18} />
      <span className="flex-1">{item.label}</span>
      {!!item.badge && (
        <span
          className={cn(
            'min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-semibold leading-5',
            item.badgeTone === 'warn' ? 'bg-[#F5A524] text-white' : 'bg-[var(--a-accent)] text-white',
          )}
        >
          {item.badge}
        </span>
      )}
    </NavLink>
  )

  const displayName = admin.fullName || admin.username

  return (
    <div className="admin-scope flex min-h-screen bg-[var(--a-bg)]">
      {mobileOpen && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setMobileOpen(false)} />}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[240px] shrink-0 flex-col border-r border-[var(--a-border-light)] bg-[var(--a-surface)] transition-transform duration-150 print:hidden',
          'lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
          <img src="/img/brand/logo-mark.png" alt="" className="h-8 w-8 rounded-lg object-contain" />
          <span className="text-[13px] font-semibold leading-tight text-[var(--a-text)]">
            Спорт-авто
            <br />
            <span className="font-medium text-[var(--a-text-muted)]">Рабочее место СТО</span>
          </span>
        </div>
        <div className="px-3 pb-3">
          <ShopPicker />
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
          {main.map(link)}
          <div className="px-2.5 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Справочники</div>
          {setup.map(link)}
        </nav>
        <div className="border-t border-[var(--a-border-light)] p-2">
          <ADropdown
            align="start"
            width={220}
            trigger={({ toggle }) => (
              <button onClick={toggle} className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-[#F5F6F8]">
                <AAvatar label={displayName} size={32} />
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-[13px] font-medium text-[var(--a-text)]">{displayName}</span>
                  <span className="block truncate text-[11px] text-[var(--a-text-muted)]">{admin.isOwner ? 'Главный администратор' : ROLE_LABELS[admin.role] ?? admin.role}</span>
                </span>
              </button>
            )}
          >
            <ADropdownItem icon={<Icon name="undo" size={16} />} onClick={() => navigate('/')}>
              Старый интерфейс
            </ADropdownItem>
            <ADropdownItem
              icon={<Icon name="logout" size={16} />}
              onClick={async () => {
                await logout()
                navigate('/login', { replace: true })
              }}
            >
              Выйти
            </ADropdownItem>
          </ADropdown>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[var(--a-border-light)] bg-[var(--a-surface)] px-4 lg:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Меню"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--a-border)] text-[var(--a-text-secondary)]"
          >
            <Icon name="menu" size={18} />
          </button>
          <span className="text-sm font-semibold text-[var(--a-text)]">Рабочее место СТО</span>
          {newCount > 0 && (
            <NavLink to={`${BASE}/new`} className="ml-auto rounded-full bg-[#F5A524] px-2.5 py-1 text-xs font-semibold text-white">
              Новые · {newCount}
            </NavLink>
          )}
        </header>
        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
          <Outlet />
        </main>
      </div>
      <ToastContainer />
    </div>
  )
}

export default function StoNewLayout() {
  const { admin, status, init } = useAdminAuthStore()
  const { load: loadShops } = useAdminShopStore()
  const navigate = useNavigate()

  useEffect(() => {
    if (status === 'idle') init()
  }, [status, init])
  useEffect(() => {
    loadShops()
  }, [loadShops])

  useEffect(() => {
    if (status === 'ready' && !admin) navigate('/login', { replace: true })
  }, [status, admin, navigate])

  if (status !== 'ready' || !admin) {
    return <div className="flex min-h-screen items-center justify-center text-graphite-400">Загрузка…</div>
  }

  return (
    <DeskProvider>
      <Shell />
    </DeskProvider>
  )
}
