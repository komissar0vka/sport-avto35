import { useMemo, useState } from 'react'
import * as deskApi from '../../api/stoDesk'
import { getShops as getPublicShops } from '../../api/shops'
import { Icon } from '../../components/ui/Icon'
import * as adminApi from '../../api/admin'
import { ACard, AAvatar, AButton, AInput, AModal, ASwitch } from '../../components/admin-ui'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useToastStore } from '../../store/useToastStore'
import { useNavigate } from 'react-router-dom'
import { useAsync } from '../../hooks/useAsync'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { cn } from '../../utils/cn'
import { TYPE_SHORT, addDays, startOfWeek, toIso } from './scheduleLogic'
import { useShopSchedule } from './useShopSchedule'
import { BASE, PageTitle, useDesk, useShopBookings } from './shared'

// «Мастера»: the branch's service staff (слесари, электрики, диагносты…) as objects of management —
// where each works, what they do, whether customers can book them, today's shift and load. They
// never log in; system users (admins, call centre) are under «Пользователи».

const shortShop = (name?: string) => (name ?? '—').replace('Спорт-авто на ', '')
type Filter = 'all' | 'active' | 'inactive' | 'issues'

export default function StaffPage() {
  const { shopId } = useAdminShopStore()
  const { openMaster } = useDesk()
  const [adding, setAdding] = useState(false)
  const today = toIso(new Date())
  const weekStart = startOfWeek(today)
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

  const { data: todayBookings } = useShopBookings(shopId, today, today)
  const schedule = useShopSchedule(shopId, weekStart, addDays(weekStart, 6), todayBookings, { includeInactive: true })
  const { data: services } = useAsync(() => deskApi.getServices(), [])
  const { data: branches } = useAsync(() => deskApi.getBranches(), [])
  const { data: shops } = useAsync(() => getPublicShops().catch(() => []), [])
  const branch = branches?.find((b) => b.id === shopId)
  const activeServices = (services ?? []).filter((s) => s.isActive)

  const rows = useMemo(() => {
    return schedule.masters.map((m) => {
      const svcCount = activeServices.filter((s) => s.shops.some((sh) => sh.masters.some((x) => x.id === m.id))).length
      const week = Array.from({ length: 7 }, (_, i) => schedule.day(m, addDays(weekStart, i)))
      const hasSchedule = week.some((d) => d.type)
      const todayState = schedule.day(m, today)
      const load = (todayBookings ?? []).filter((b) => b.masterId === m.id && b.status !== 'cancelled')
      const issues = [m.isActive === false && 'неактивен', !hasSchedule && 'нет графика на неделю', !m.onlineBookingEnabled && 'онлайн-запись выключена', svcCount === 0 && 'нет услуг', !m.phone && 'нет телефона'].filter(
        Boolean,
      ) as string[]
      return { m, svcCount, hasSchedule, todayState, load, issues }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule.masters, schedule.rulesByMaster, services, todayBookings])

  const live = rows.filter((r) => r.m.isActive !== false)
  const active = live.filter((r) => r.hasSchedule && r.m.onlineBookingEnabled).length
  const notConfigured = live.filter((r) => r.hasSchedule && r.issues.length > 0).length
  const noSchedule = live.filter((r) => !r.hasSchedule).length
  const inactive = rows.length - live.length

  const shown = rows.filter(
    (r) =>
      (filter === 'all' ||
        (filter === 'active' && r.m.isActive !== false) ||
        (filter === 'inactive' && r.m.isActive === false) ||
        (filter === 'issues' && r.issues.length > 0)) &&
      (!q || `${r.m.fullName} ${r.m.position}`.toLowerCase().includes(q.toLowerCase())),
  )

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageTitle title="Мастера" subtitle={branch ? `${branch.name} · слесари и мастера, без входа в систему` : undefined}>
        <AButton variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => setAdding(true)}>
          Добавить мастера
        </AButton>
      </PageTitle>

      {/* Health of the branch's staff */}
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {[
          { label: 'Мастеров', value: live.length, sub: inactive ? `ещё неактивных: ${inactive}` : 'все активны', tone: 'text-[var(--a-text)]', f: 'all' as Filter },
          { label: '🟢 Работают', value: active, sub: 'есть график и онлайн-запись', tone: 'text-[#1E7A45]', f: 'active' as Filter },
          { label: '🟡 Не настроены', value: notConfigured, sub: 'выключена запись, нет услуг или телефона', tone: 'text-[#A15C00]', f: 'issues' as Filter },
          { label: '🔴 Без графика', value: noSchedule, sub: 'на этой неделе нет смен', tone: 'text-[#B42328]', f: 'issues' as Filter },
        ].map((t) => (
          <button key={t.label} onClick={() => setFilter(t.f)} className="rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] px-3.5 py-3 text-left hover:border-[var(--a-text-muted)]">
            <div className="text-xs text-[var(--a-text-secondary)]">{t.label}</div>
            <div className={cn('mt-1 text-[26px] font-semibold leading-none tabular-nums', t.tone)}>{t.value}</div>
            <div className="mt-1 truncate text-[11px] text-[var(--a-text-muted)]">{t.sub}</div>
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] p-0.5">
          {(
            [
              ['all', 'Все'],
              ['active', 'Активные'],
              ['inactive', 'Неактивные'],
              ['issues', 'С проблемами'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} onClick={() => setFilter(v)} className={cn('rounded-md px-3 py-1.5 text-[13px] font-medium', filter === v ? 'bg-[var(--a-text)] text-white' : 'text-[var(--a-text-secondary)]')}>
              {l}
            </button>
          ))}
        </div>
        <div className="relative w-64">
          <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
          <AInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти сотрудника" className="h-9 pl-9" />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map(({ m, svcCount, todayState, load, issues }) => (
            <button key={m.id} onClick={() => openMaster(m.id)} className="text-left">
              <ACard className={cn('h-full p-4 transition-colors hover:border-[var(--a-text-muted)]', m.isActive === false && 'opacity-60')}>
                <div className="flex items-start gap-3">
                  <AAvatar label={m.fullName ?? m.username} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-[var(--a-text)]">{m.fullName ?? m.username}</div>
                    <div className="truncate text-[13px] text-[var(--a-text-secondary)]">
                      {m.position || 'Мастер'}
                      {m.isActive === false && <span className="ml-1.5 rounded bg-[#F2F3F5] px-1.5 text-[11px] font-semibold">неактивен</span>}
                    </div>
                  </div>
                  <Icon name="chevronRight" size={16} className="mt-1 text-[var(--a-text-muted)]" />
                </div>
                <ul className="mt-3 space-y-1 text-[13px] text-[var(--a-text)]">
                  <li>🏢 {m.shopIds.map((id) => shortShop(shops?.find((s) => s.id === id)?.name ?? id)).join(', ')}</li>
                  <li>🔧 {svcCount === activeServices.length ? 'Все услуги' : `${svcCount} услуг`}</li>
                  <li className={m.onlineBookingEnabled ? 'text-[#1E7A45]' : 'text-[#B42328]'}>● Онлайн-запись {m.onlineBookingEnabled ? 'включена' : 'выключена'}</li>
                  <li>
                    🕐 Сегодня{' '}
                    {todayState.start
                      ? `${todayState.start}–${todayState.end}${todayState.shopId && todayState.shopId !== shopId ? ` · ${shortShop(shops?.find((s) => s.id === todayState.shopId)?.name)}` : ''}`
                      : todayState.type
                        ? TYPE_SHORT[todayState.type].toLowerCase()
                        : 'нет смены'}
                    {load.length > 0 && <span className="text-[var(--a-text-secondary)]"> · 📅 {load.length} записей</span>}
                  </li>
                </ul>
                {issues.length > 0 && (
                  <p className="mt-2.5 rounded-md bg-[#FFF8EB] px-2 py-1 text-xs text-[#A15C00]">⚠ {issues.join(' · ')}</p>
                )}
              </ACard>
            </button>
          ))}
      </div>
      {schedule.loaded && shown.length === 0 && <p className="mt-6 text-center text-sm text-[var(--a-text-muted)]">Никого не найдено</p>}
      {adding && shopId && <AddMasterModal shopId={shopId} onClose={() => setAdding(false)} />}
    </div>
  )
}

// A master is a staff record, not an account: name, phone, position, branch, services, online
// booking, active — no e-mail, no password.
function AddMasterModal({ shopId, onClose }: { shopId: string; onClose: () => void }) {
  const admin = useAdminAuthStore((s) => s.admin)
  const pushToast = useToastStore((s) => s.push)
  const { refresh } = useDesk()
  const navigate = useNavigate()
  const { data: services } = useAsync(() => deskApi.getServices(), [])
  const { data: shops } = useAsync(() => getPublicShops().catch(() => []), [])
  const active = (services ?? []).filter((s) => s.isActive)
  const [f, setF] = useState({ fullName: '', phone: '', position: '', shopId, online: true, isActive: true })
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const chosen = picked ?? new Set(active.map((s) => s.id))
  const [busy, setBusy] = useState(false)
  const label = 'mb-1 block text-xs font-medium text-[var(--a-text-secondary)]'

  async function save(openSchedule: boolean) {
    setBusy(true)
    try {
      const m = await adminApi.createEmployee({
        role: 'master',
        fullName: f.fullName.trim(),
        phone: f.phone.trim() || undefined,
        position: f.position.trim() || undefined,
        shopId: f.shopId,
        onlineBookingEnabled: f.online,
        isActive: f.isActive,
      })
      if (chosen.size !== active.length) await adminApi.setMasterServices(m.id, [...chosen])
      pushToast(`Мастер ${f.fullName.trim()} добавлен`, 'success')
      refresh()
      onClose()
      if (openSchedule) navigate(`${BASE}/schedule?master=${m.id}`)
    } catch {
      pushToast('Не удалось добавить мастера', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AModal open onClose={onClose} title="Новый мастер" width={600}>
      <div className="space-y-3">
        <div>
          <label className={label}>ФИО *</label>
          <AInput value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} placeholder="Смирнов Андрей" autoFocus />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={label}>Телефон</label>
            <AInput value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+7…" />
          </div>
          <div>
            <label className={label}>Должность</label>
            <AInput value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} list="master-positions" placeholder="Автослесарь" />
            <datalist id="master-positions">
              {['Слесарь', 'Автослесарь', 'Автоэлектрик', 'Диагност', 'Моторист', 'Шиномонтажник', 'Мастер по подвеске'].map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
        </div>
        <div>
          <label className={label}>Филиал</label>
          <select
            value={f.shopId}
            disabled={admin?.role === 'sto_admin'}
            onChange={(e) => setF({ ...f, shopId: e.target.value })}
            className="h-10 w-full rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-3 text-sm disabled:bg-[#FAFAFB]"
          >
            {(shops ?? []).filter((s) => s.type !== 'store').map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--a-text-secondary)]">Услуги · {chosen.size} из {active.length}</span>
            <button type="button" onClick={() => setPicked(chosen.size === active.length ? new Set() : new Set(active.map((s) => s.id)))} className="text-xs text-[var(--a-link)] hover:underline">
              {chosen.size === active.length ? 'Снять все' : 'Все'}
            </button>
          </div>
          <div className="grid max-h-40 grid-cols-2 gap-0.5 overflow-y-auto rounded-lg border border-[var(--a-border)] p-1.5">
            {active.map((s) => (
              <label key={s.id} className="flex items-center gap-1.5 rounded px-1 py-0.5 text-[13px] hover:bg-[#F5F6F8]">
                <input
                  type="checkbox"
                  checked={chosen.has(s.id)}
                  onChange={() => {
                    const n = new Set(chosen)
                    if (n.has(s.id)) n.delete(s.id)
                    else n.add(s.id)
                    setPicked(n)
                  }}
                  className="h-3.5 w-3.5 accent-[var(--a-accent)]"
                />
                <span className="truncate">{s.title}</span>
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Онлайн-запись
            <span className="block text-xs text-[var(--a-text-muted)]">Клиенты смогут выбрать мастера на сайте</span>
          </span>
          <ASwitch checked={f.online} onChange={(v) => setF({ ...f, online: v })} />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Активен
            <span className="block text-xs text-[var(--a-text-muted)]">Неактивный мастер не показывается в календаре и записи</span>
          </span>
          <ASwitch checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} />
        </label>
        <p className="rounded-lg bg-[#F5F6F8] px-3 py-2 text-[13px] text-[var(--a-text-secondary)]">E-mail и пароль мастеру не нужны: он не входит в систему, а работает со своими записями в «Режиме мастера» на компьютере СТО.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <AButton variant="ghost" onClick={onClose}>Отмена</AButton>
          <AButton disabled={!f.fullName.trim() || chosen.size === 0} loading={busy} onClick={() => save(false)}>Добавить</AButton>
          <AButton variant="primary" disabled={!f.fullName.trim() || chosen.size === 0} loading={busy} onClick={() => save(true)}>
            Добавить и настроить график
          </AButton>
        </div>
      </div>
    </AModal>
  )
}

