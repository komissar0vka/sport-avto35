import { useEffect, useState } from 'react'
import * as adminApi from '../../api/admin'
import * as deskApi from '../../api/stoDesk'
import { Icon } from '../../components/ui/Icon'
import { ACard, AAvatar, AInput, AModal } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { formatPrice } from '../../utils/format'
import { EmptyState, PageTitle, StatusChip, dayLabel, telHref, useDesk } from './shared'

function shortDate(iso?: string) {
  if (!iso) return '—'
  return new Date(`${iso}T00:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function ClientsPage() {
  const { shopId } = useAdminShopStore()
  const { version } = useDesk()
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])
  const { data, loading } = useAsync(() => deskApi.getClients(debounced, shopId), [debounced, shopId, version])
  const [open, setOpen] = useState<deskApi.DeskClient | null>(null)
  const clients = data ?? []

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageTitle title="Клиенты" subtitle="Все, кто записывался в этот филиал: визиты, неявки, машины и ближайшая запись" />
      <div className="relative mb-3 max-w-md">
        <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
        <AInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Имя, телефон, email или госномер" className="pl-9" />
      </div>

      {loading && !data ? (
        <ACard className="p-8 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</ACard>
      ) : clients.length === 0 ? (
        <ACard>
          <EmptyState icon={<Icon name="users" size={30} />} title={debounced ? 'Никого не нашли' : 'Клиентов пока нет'} />
        </ACard>
      ) : (
        <ACard className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-[var(--a-border)] text-left text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">
                <th className="px-4 py-2.5">Клиент</th>
                <th className="px-3 py-2.5">Телефон</th>
                <th className="px-3 py-2.5">Автомобили</th>
                <th className="px-3 py-2.5 text-right">Визиты</th>
                <th className="px-3 py-2.5 text-right">Неявки</th>
                <th className="px-3 py-2.5">Последний визит</th>
                <th className="px-3 py-2.5">Следующая запись</th>
                <th className="px-4 py-2.5 text-right">Бонусы</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--a-border-light)]">
              {clients.map((c) => (
                <tr key={c.id} onClick={() => setOpen(c)} className="cursor-pointer hover:bg-[#FAFAFB]">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <AAvatar label={c.name || '?'} size={30} />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--a-text)]">{c.name || 'Без имени'}</div>
                        {c.email && <div className="truncate text-xs text-[var(--a-text-muted)]">{c.email}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {c.phone ? (
                      <a href={telHref(c.phone)} onClick={(e) => e.stopPropagation()} className="text-[var(--a-link)] hover:underline">{c.phone}</a>
                    ) : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-[var(--a-text-secondary)]">{c.vehicles.join(', ') || '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.visits}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${c.noShows > 0 ? 'font-semibold text-[#B42328]' : ''}`}>{c.noShows}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-[var(--a-text-secondary)]">{shortDate(c.lastVisit)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{c.nextVisit ? <span className="font-medium text-[var(--a-text)]">{dayLabel(c.nextVisit)}</span> : '—'}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c.bonusBalance || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {clients.length >= 300 && <p className="px-4 py-2 text-xs text-[var(--a-text-muted)]">Показаны первые 300 — уточните поиск.</p>}
        </ACard>
      )}

      <ClientModal client={open} onClose={() => setOpen(null)} />
    </div>
  )
}

function ClientModal({ client, onClose }: { client: deskApi.DeskClient | null; onClose: () => void }) {
  const { data: visits, loading } = useAsync(() => (client ? adminApi.getClientHistory(client.id) : Promise.resolve(null)), [client?.id])
  return (
    <AModal open={!!client} onClose={onClose} title={client?.name || 'Клиент'} width={620}>
      {client && (
        <div>
          <div className="flex flex-wrap gap-2">
            {client.phone && (
              <a href={telHref(client.phone)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--a-accent)] px-3 text-sm font-medium text-white">
                <Icon name="phone" size={15} /> Позвонить · {client.phone}
              </a>
            )}
            {client.email && <span className="inline-flex h-9 items-center rounded-lg bg-[#F5F6F8] px-3 text-sm text-[var(--a-text-secondary)]">{client.email}</span>}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Визиты', client.visits],
              ['Неявки', client.noShows],
              ['Всего записей', client.bookingsTotal],
              ['Бонусы', client.bonusBalance],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-[#F5F6F8] px-3 py-2">
                <div className="text-[11px] text-[var(--a-text-muted)]">{label}</div>
                <div className="text-lg font-semibold tabular-nums text-[var(--a-text)]">{value}</div>
              </div>
            ))}
          </div>
          {client.vehicles.length > 0 && (
            <p className="mt-3 text-sm text-[var(--a-text-secondary)]">
              <Icon name="car" size={15} className="mr-1 inline" /> {client.vehicles.join(', ')}
            </p>
          )}
          <h3 className="mb-2 mt-5 text-sm font-semibold text-[var(--a-text)]">История записей</h3>
          {loading ? (
            <p className="text-sm text-[var(--a-text-muted)]">Загрузка…</p>
          ) : !visits?.length ? (
            <p className="text-sm text-[var(--a-text-muted)]">Записей нет</p>
          ) : (
            <ul className="divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)]">
              {visits.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <span className="w-36 shrink-0 font-medium text-[var(--a-text)]">
                    {shortDate(v.date)} {v.time.slice(0, 5)}
                  </span>
                  <span className="min-w-0 flex-1 text-[var(--a-text-secondary)]">
                    {[v.serviceTitle, v.masterName, v.shopName?.replace('Спорт-авто на ', '')].filter(Boolean).join(' · ')}
                    {v.servicePriceFrom !== undefined && ` · от ${formatPrice(v.servicePriceFrom)}`}
                  </span>
                  <StatusChip status={v.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </AModal>
  )
}
