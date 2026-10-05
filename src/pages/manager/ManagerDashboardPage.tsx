import { Link } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { ACard, ACardHeader } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import * as managerApi from '../../api/manager'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'

const ACTION_LABELS: Record<string, string> = {
  field_updated: 'изменено',
  images_added: 'добавлены фото',
  image_removed: 'удалено фото',
  image_set_primary: 'выбрано главное фото',
  fitment_added: 'добавлена совместимость',
  fitment_removed: 'удалена совместимость',
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export default function ManagerDashboardPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const { data, loading } = useAsync(() => managerApi.getDashboard(), [])

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-medium text-[var(--a-text)]">Здравствуйте, {admin?.fullName ?? admin?.username}</h1>
        <p className="mt-1 text-sm text-[var(--a-text-secondary)]">Рабочий кабинет менеджера по подбору автозапчастей</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Link to="/manager/catalog" className="flex items-center gap-3 rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-4 hover:border-[var(--a-accent)]">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--a-accent-light)] text-[var(--a-accent)]">
            <Icon name="search" size={18} />
          </span>
          <span>
            <span className="block text-sm font-semibold text-[var(--a-text)]">Поиск товара</span>
            <span className="block text-xs text-[var(--a-text-muted)]">Артикул, название, бренд, OEM</span>
          </span>
        </Link>
        <Link to="/manager/catalog?vin=1" className="flex items-center gap-3 rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-4 hover:border-[var(--a-accent)]">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--a-accent-light)] text-[var(--a-accent)]">
            <Icon name="vin" size={18} />
          </span>
          <span>
            <span className="block text-sm font-semibold text-[var(--a-text)]">Поиск по VIN</span>
            <span className="block text-xs text-[var(--a-text-muted)]">Определить автомобиль клиента</span>
          </span>
        </Link>
        <Link to="/manager/catalog" className="flex items-center gap-3 rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-4 hover:border-[var(--a-accent)]">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--a-accent-light)] text-[var(--a-accent)]">
            <Icon name="bag" size={18} />
          </span>
          <span>
            <span className="block text-sm font-semibold text-[var(--a-text)]">Каталог</span>
            <span className="block text-xs text-[var(--a-text-muted)]">Все товары</span>
          </span>
        </Link>
      </div>

      <ACard className="p-6">
        <ACardHeader icon="clock" title="Мои последние изменения" />
        {loading ? (
          <p className="mt-4 text-sm text-[var(--a-text-muted)]">Загрузка…</p>
        ) : !data?.recentChanges.length ? (
          <p className="mt-4 text-sm text-[var(--a-text-muted)]">Пока нет изменений — начните с поиска товара.</p>
        ) : (
          <div className="mt-4 space-y-2">
            {data.recentChanges.map((c) => (
              <Link
                key={c.id}
                to={`/manager/products/${c.productId}`}
                className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-[#F5F6F8]"
              >
                <span className="min-w-0 flex-1 truncate text-[var(--a-text)]">
                  {c.productTitle} <span className="text-[var(--a-text-muted)]">— {ACTION_LABELS[c.action] ?? c.action}{c.field ? `: ${c.field}` : ''}</span>
                </span>
                <span className="shrink-0 text-xs text-[var(--a-text-muted)]">{formatDateTime(c.createdAt)}</span>
              </Link>
            ))}
          </div>
        )}
      </ACard>
    </div>
  )
}
