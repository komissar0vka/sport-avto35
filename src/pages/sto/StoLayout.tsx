import { useEffect } from 'react'
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { ToastContainer } from '../../components/ui/Toast'
import { AAvatar, ADropdown } from '../../components/admin-ui'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { cn } from '../../utils/cn'

// call_center/admin span every shop (see canAccessShop in adminAuth.js) — this lets them switch
// which shop's bookings/addresses they're looking at. sto_admin/master get back just their own
// shop from GET /admin/shops, so the dropdown has nothing to switch to and just shows it.
function ShopSwitcher() {
  const { shops, shopId, setShopId } = useAdminShopStore()
  const current = shops.find((s) => s.id === shopId) ?? shops[0]
  if (!current) return null

  return (
    <ADropdown
      width={300}
      trigger={({ toggle }) => (
        <button
          onClick={toggle}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]"
        >
          <Icon name="mapPin" size={16} />
          <span className="max-w-[160px] truncate">{current.name}</span>
          {shops.length > 1 && <Icon name="chevronDown" size={14} className="shrink-0 text-[var(--a-text-muted)]" />}
        </button>
      )}
    >
      <div className="px-3.5 pb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Филиалы</div>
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

export default function StoLayout() {
  const { admin, status, init, logout } = useAdminAuthStore()
  const { load: loadShops } = useAdminShopStore()
  const navigate = useNavigate()

  useEffect(() => {
    if (status === 'idle') init()
  }, [status, init])

  useEffect(() => {
    loadShops()
  }, [loadShops])

  if (status !== 'ready') {
    return <div className="flex min-h-screen items-center justify-center text-graphite-400">Загрузка…</div>
  }

  if (!admin) {
    navigate('/login', { replace: true })
    return null
  }

  // A shop-floor computer left in «Режим мастера» (/testnewdesign/terminal) can't wander into the
  // admin views — leaving the mode needs the administrator's password.
  let terminalLocked = false
  try {
    terminalLocked = localStorage.getItem('sto-terminal-lock') === '1'
  } catch {
    terminalLocked = false
  }
  if (terminalLocked) return <Navigate to="/testnewdesign/terminal" replace />

  return (
    <div className="admin-scope min-h-screen bg-[var(--a-bg)]">
      <header className="border-b border-[var(--a-border-light)] bg-[var(--a-surface)] print:hidden">
        <div className="mx-auto flex h-[70px] max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-8">
            <span className="flex items-center gap-2.5">
              <img src="/img/brand/logo-mark.png" alt="" className="h-8 w-8 rounded-lg object-contain" />
              <span className="text-[13px] font-semibold leading-tight text-[var(--a-text)]">Спорт-авто<br /><span className="font-medium text-[var(--a-text-muted)]">Записи в СТО</span></span>
            </span>
            <nav className="flex items-center gap-1">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
                  )
                }
              >
                <Icon name="calendar" size={16} />
                Записи
              </NavLink>
              {(admin.role === 'admin' || admin.role === 'sto_admin') && (
                <NavLink
                  to="/employees"
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
                    )
                  }
                >
                  <Icon name="user" size={16} />
                  Сотрудники
                </NavLink>
              )}
              {(admin.role === 'admin' || admin.role === 'sto_admin') && (
                <NavLink
                  to="/schedule"
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
                    )
                  }
                >
                  <Icon name="clock" size={16} />
                  График работы
                </NavLink>
              )}
              {admin.role === 'master' && (
                <NavLink
                  to={`/schedule/${admin.id}`}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
                    )
                  }
                >
                  <Icon name="calendar" size={16} />
                  Моё расписание
                </NavLink>
              )}
              <NavLink
                to="/settings"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-text)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
                  )
                }
              >
                <Icon name="settings" size={16} />
                Настройки
              </NavLink>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <ShopSwitcher />
            <AAvatar label={admin.fullName || admin.username} size={30} />
            <span className="text-sm text-[var(--a-text-secondary)]">{admin.fullName || admin.username}</span>
            <button
              onClick={async () => {
                await logout()
                navigate('/login', { replace: true })
              }}
              title="Выйти"
              className="rounded-lg p-2 text-[var(--a-text-muted)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]"
            >
              <Icon name="logout" size={17} />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Outlet />
      </main>
      <ToastContainer />
    </div>
  )
}
