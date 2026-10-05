import { useMemo, useState } from 'react'
import * as adminApi from '../../api/admin'
import { Icon } from '../../components/ui/Icon'
import { ACard, AButton } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useToastStore } from '../../store/useToastStore'
import { formatPrice } from '../../utils/format'
import { cn } from '../../utils/cn'
import { worksInShop } from '../admin/AdminBookingsPage'
import { EmptyState, PageTitle, addDaysIso, clientOf, dayLabel, telHref, todayIso, useDesk, useShopBookings, vehicleOf } from './shared'

// Every unconfirmed booking from today on, grouped by day, with one-click and bulk confirm —
// so the administrator never has to hunt for yellow blocks in the calendar.
export default function NewBookingsPage() {
  const { shopId } = useAdminShopStore()
  const { openBooking, setStatus, assignMaster, refresh } = useDesk()
  const pushToast = useToastStore((s) => s.push)
  const today = todayIso()
  const { data, loading } = useShopBookings(shopId, today, addDaysIso(today, 60))
  const { data: employees } = useAsync(() => adminApi.getEmployees(), [])
  const masters = (employees ?? []).filter((e) => e.role === 'master' && worksInShop(e, shopId))

  const pending = useMemo(
    () => (data ?? []).filter((b) => b.status === 'pending').sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
    [data],
  )
  const byDay = useMemo(() => {
    const m = new Map<string, typeof pending>()
    for (const b of pending) m.set(b.date, [...(m.get(b.date) ?? []), b])
    return [...m.entries()]
  }, [pending])

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const selectedIds = pending.filter((b) => selected.has(b.id)).map((b) => b.id)
  const allSelected = pending.length > 0 && selectedIds.length === pending.length

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function confirmSelected() {
    setBusy(true)
    let ok = 0
    for (const id of selectedIds) {
      try {
        await adminApi.updateBooking(id, { status: 'confirmed' })
        ok++
      } catch {
        // counted below
      }
    }
    setBusy(false)
    setSelected(new Set())
    refresh()
    pushToast(ok === selectedIds.length ? `Подтверждено записей: ${ok}` : `Подтверждено ${ok} из ${selectedIds.length}`, ok === selectedIds.length ? 'success' : 'error')
  }

  return (
    <div className="mx-auto max-w-[1100px]">
      <PageTitle title="Новые записи" subtitle={pending.length ? `Ждут подтверждения: ${pending.length}` : 'Все записи подтверждены'} />

      {pending.length > 0 && (
        <div className="sticky top-14 z-10 -mx-1 mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] px-4 py-2.5 shadow-sm lg:top-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--a-text)]">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(pending.map((b) => b.id)))}
              className="h-4 w-4 accent-[var(--a-accent)]"
            />
            Выбрать все
          </label>
          <span className="text-sm text-[var(--a-text-muted)]">{selectedIds.length ? `Выбрано: ${selectedIds.length}` : 'Отметьте записи, чтобы подтвердить их разом'}</span>
          <AButton variant="primary" className="ml-auto" icon={<Icon name="check" size={16} />} disabled={!selectedIds.length} loading={busy} onClick={confirmSelected}>
            Подтвердить выбранные
          </AButton>
        </div>
      )}

      {loading && !data ? (
        <ACard className="p-8 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</ACard>
      ) : pending.length === 0 ? (
        <ACard>
          <EmptyState icon={<Icon name="checkCircle" size={32} />} title="Новых записей нет" hint="Как только клиент запишется на сайте или колл-центр создаст запись, она появится здесь." />
        </ACard>
      ) : (
        <div className="space-y-5">
          {byDay.map(([date, list]) => (
            <section key={date}>
              <h2 className="mb-2 text-sm font-semibold capitalize text-[var(--a-text-secondary)]">
                {dayLabel(date)} <span className="font-normal text-[var(--a-text-muted)]">· {list.length}</span>
              </h2>
              <ACard className="divide-y divide-[var(--a-border-light)]">
                {list.map((b) => {
                  const vehicle = vehicleOf(b)
                  return (
                    <div key={b.id} className={cn('flex flex-wrap items-start gap-3 px-4 py-3', selected.has(b.id) && 'bg-[var(--a-accent-light)]/50')}>
                      <input type="checkbox" checked={selected.has(b.id)} onChange={() => toggle(b.id)} className="mt-1 h-4 w-4 accent-[var(--a-accent)]" />
                      <span className="w-12 shrink-0 pt-0.5 text-[15px] font-semibold tabular-nums text-[var(--a-text)]">{b.time.slice(0, 5)}</span>
                      <div className="min-w-[200px] flex-1">
                        <button onClick={() => openBooking(b)} className="text-left text-sm font-semibold text-[var(--a-text)] hover:underline">
                          {clientOf(b)}
                        </button>
                        <p className="text-[13px] text-[var(--a-text-secondary)]">
                          {[vehicle, b.serviceTitle, b.servicePriceFrom !== undefined ? formatPrice(b.servicePriceFrom) : null].filter(Boolean).join(' · ')}
                        </p>
                        <p className="text-[13px] text-[var(--a-text-secondary)]">
                          {b.contactPhone && (
                            <a href={telHref(b.contactPhone)} className="text-[var(--a-link)] hover:underline">{b.contactPhone}</a>
                          )}
                          {' · '}Мастер: {b.masterName ?? <span className="text-[#B42328]">не назначен</span>}
                        </p>
                        {b.comment && <p className="mt-1 line-clamp-2 text-[13px] italic text-[var(--a-text-muted)]">«{b.comment}»</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!b.masterId && masters.length > 0 && (
                          <select
                            value=""
                            onChange={(e) => e.target.value && assignMaster(b, e.target.value)}
                            className="h-9 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-2 text-[13px] outline-none"
                          >
                            <option value="">Мастер…</option>
                            {masters.map((m) => (
                              <option key={m.id} value={m.id}>{m.fullName ?? m.username}</option>
                            ))}
                          </select>
                        )}
                        <AButton variant="primary" className="h-9" icon={<Icon name="check" size={15} />} onClick={() => setStatus(b, 'confirmed')}>
                          Подтвердить
                        </AButton>
                        <AButton className="h-9" onClick={() => openBooking(b)}>Изменить</AButton>
                      </div>
                    </div>
                  )
                })}
              </ACard>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
