import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '../../components/ui/Icon'
import { AAvatar, ADropdown, ADropdownItem, AInput } from '../../components/admin-ui'
import { cn } from '../../utils/cn'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'

// Deliberately its own shell, not AdminLayout's sidebar reused — section 35 of the spec is
// explicit about this: a working cabinet for one job (parts selection), not a second admin panel
// with every unrelated section visible. No settings/payments/1С/employees/schedules/push here —
// those stay exclusively in /admin, which a manager account can't do anything useful in anyway
// (server/src/manager.js is the only namespace their session is allowed to call for real work).
const NAV: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/manager', label: 'Главная', icon: 'building', end: true },
  { to: '/manager/catalog', label: 'Каталог', icon: 'bag' },
]

export default function ManagerLayout() {
  const { admin, status, init, logout } = useAdminAuthStore()
  const navigate = useNavigate()
  const [q, setQ] = useState('')

  useEffect(() => {
    if (status === 'idle') init()
  }, [status, init])

  if (status !== 'ready') {
    return <div className="flex min-h-screen items-center justify-center text-graphite-400">Загрузка…</div>
  }
  if (!admin || (admin.role !== 'admin' && admin.role !== 'manager')) {
    navigate('/manager/login', { replace: true })
    return null
  }

  function runSearch(e: React.FormEvent) {
    e.preventDefault()
    if (q.trim()) navigate(`/manager/catalog?q=${encodeURIComponent(q.trim())}`)
  }

  return (
    <div className="admin-scope flex min-h-screen bg-[var(--a-bg)]">
      <aside className="hidden w-56 shrink-0 border-r border-[var(--a-border)] bg-[var(--a-surface)] md:flex md:flex-col">
        <div className="px-5 py-5 text-base font-bold text-[var(--a-text)]">Спорт-авто</div>
        <nav className="flex-1 space-y-0.5 px-3">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium',
                  isActive ? 'bg-[var(--a-accent-light)] text-[var(--a-accent)]' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
                )
              }
            >
              <Icon name={item.icon} size={17} />
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center gap-4 border-b border-[var(--a-border)] bg-[var(--a-surface)] px-5">
          <form onSubmit={runSearch} className="max-w-md flex-1">
            <div className="relative">
              <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
              <AInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск товара — артикул, название, бренд, OEM" className="pl-9" />
            </div>
          </form>
          <button
            onClick={() => navigate('/manager/catalog?vin=1')}
            className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-[var(--a-border)] px-3 py-2 text-sm font-medium text-[var(--a-text-secondary)] hover:text-[var(--a-text)] sm:flex"
          >
            <Icon name="vin" size={15} /> VIN
          </button>

          <div className="ml-auto flex items-center gap-3">
            <ADropdown trigger={({ toggle }) => <button onClick={toggle}><AAvatar label={admin.fullName ?? admin.username} size={32} /></button>} align="end">
              <div className="border-b border-[var(--a-border-light)] px-3 py-2 text-sm font-medium text-[var(--a-text)]">
                {admin.fullName ?? admin.username}
                <div className="text-xs font-normal text-[var(--a-text-muted)]">Менеджер по подбору</div>
              </div>
              <ADropdownItem
                icon={<Icon name="logout" size={14} />}
                danger
                onClick={async () => {
                  await logout()
                  navigate('/manager/login', { replace: true })
                }}
              >
                Выйти
              </ADropdownItem>
            </ADropdown>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
