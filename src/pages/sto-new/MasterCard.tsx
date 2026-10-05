import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as adminApi from '../../api/admin'
import * as deskApi from '../../api/stoDesk'
import { getShops as getPublicShops } from '../../api/shops'
import { Icon } from '../../components/ui/Icon'
import { AAvatar, AButton, AInput, AModal, ASwitch } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'
import { TYPE_SHORT, addDays, dayHours, fromIso, resolveDay, startOfWeek, toIso } from './scheduleLogic'
import { BASE, StatusChip, clientOf, useDesk, vehicleOf } from './shared'

// Master as an object of management: who (name/phone/position/norm), where (branches), what
// (services), when (schedule), bookable online or not, today's bookings and 30-day stats — opened
// from any master name in the workspace.

const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const shortShop = (name?: string) => (name ?? '—').replace('Спорт-авто на ', '')

export default function MasterCard({ masterId, onClose }: { masterId: string; onClose: () => void }) {
  const admin = useAdminAuthStore((s) => s.admin)
  const pushToast = useToastStore((s) => s.push)
  const { openBooking, refresh, version } = useDesk()
  const navigate = useNavigate()
  const today = toIso(new Date())
  const weekStart = startOfWeek(today)

  const { data: employees } = useAsync(() => adminApi.getEmployees(), [version])
  const master = employees?.find((e) => e.id === masterId)
  const { data: shops } = useAsync(() => getPublicShops().catch(() => []), [])
  const { data: services } = useAsync(() => deskApi.getServices(), [])
  const { data: summary, reload: reloadSummary } = useAsync(() => deskApi.getMasterSummary(masterId), [masterId, version])
  const { data: rules } = useAsync(() => adminApi.getScheduleRange([masterId], weekStart, addDays(weekStart, 6)), [masterId, version])
  const { data: todayBookings } = useAsync(() => adminApi.getBookings({ date: today }), [version])
  const { data: ownServiceIds } = useAsync(() => adminApi.getMasterServices(masterId), [masterId])
  const { data: history } = useAsync(() => deskApi.getHistory(null, 30, masterId).catch(() => []), [masterId, version])

  const isAdmin = admin?.role === 'admin'
  const canEdit = isAdmin || (admin?.role === 'sto_admin' && master?.shopId === admin.shopId)
  const activeServices = useMemo(() => (services ?? []).filter((s) => s.isActive), [services])

  const [form, setForm] = useState({ fullName: '', phone: '', position: '', norm: 0 })
  const [serviceIds, setServiceIds] = useState<Set<string>>(new Set())
  const [shopIds, setShopIds] = useState<Set<string>>(new Set())
  const [online, setOnline] = useState(true)
  const [active, setActive] = useState(true)
  const [confirmOff, setConfirmOff] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!master) return
    setForm({ fullName: master.fullName ?? '', phone: master.phone ?? '', position: master.position ?? '', norm: master.normHoursMonth })
    setShopIds(new Set(master.shopIds))
    setOnline(master.onlineBookingEnabled)
    setActive(master.isActive !== false)
  }, [master])
  useEffect(() => {
    if (ownServiceIds && services) setServiceIds(new Set(ownServiceIds.length ? ownServiceIds : activeServices.map((s) => s.id)))
  }, [ownServiceIds, services, activeServices])

  if (!master) {
    return (
      <AModal open onClose={onClose} title="Мастер" width={720}>
        <p className="text-sm text-[var(--a-text-muted)]">Загрузка…</p>
      </AModal>
    )
  }

  const masterRules = rules?.[master.id] ?? []
  const todayState = resolveDay(masterRules, master, today, false)
  const mine = (todayBookings ?? []).filter((b) => b.masterId === master.id && b.status !== 'cancelled').sort((a, b) => a.time.localeCompare(b.time))
  const bookedHours = mine.reduce((h, b) => h + (b.serviceDurationMinutes || 60) / 60, 0)
  const shopName = (id?: string) => shortShop(shops?.find((s) => s.id === id)?.name ?? id)

  function toggle(set: Set<string>, id: string) {
    const n = new Set(set)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  }

  async function save() {
    setSaving(true)
    try {
      await adminApi.updateEmployee(master!.id, {
        fullName: form.fullName.trim() || undefined,
        phone: form.phone.trim() || undefined,
        position: form.position.trim() || undefined,
        normHoursMonth: Number(form.norm) || 0,
        onlineBookingEnabled: online,
        isActive: active,
      })
      const all = activeServices.every((s) => serviceIds.has(s.id))
      await adminApi.setMasterServices(master!.id, all ? [] : [...serviceIds])
      if (isAdmin) await adminApi.setEmployeeShops(master!.id, [...shopIds])
      pushToast('Карточка мастера сохранена', 'success')
      refresh()
      reloadSummary()
    } catch {
      pushToast('Не удалось сохранить', 'error')
    } finally {
      setSaving(false)
    }
  }

  const label = 'mb-1 block text-xs font-medium text-[var(--a-text-secondary)]'
  const section = 'border-t border-[var(--a-border-light)] pt-4'

  return (
    <AModal open onClose={onClose} width={960}>
      {/* Header */}
      <div className="-mt-1 flex items-start gap-3">
        <AAvatar label={master.fullName ?? master.username} size={48} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-[var(--a-text)]">{master.fullName ?? master.username}</h2>
          <p className="text-sm text-[var(--a-text-secondary)]">
            {master.position || 'Мастер'} · 🏢 {master.shopIds.map(shopName).join(', ')}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--a-text-secondary)]">
            <span className={master.onlineBookingEnabled ? 'text-[#1E7A45]' : 'text-[#B42328]'}>● Онлайн-запись {master.onlineBookingEnabled ? 'включена' : 'выключена'}</span>
            <span>
              🕐 Сегодня:{' '}
              {todayState.start
                ? `${todayState.start}–${todayState.end}${todayState.shopId && todayState.shopId !== master.shopId ? ` (${shopName(todayState.shopId)})` : ''}`
                : todayState.type
                  ? TYPE_SHORT[todayState.type]
                  : 'нет смены'}
            </span>
            <span>📅 {mine.length} записей сегодня · {Math.round(bookedHours * 10) / 10} ч</span>
            <span>🔧 {serviceIds.size === activeServices.length ? 'все услуги' : `${serviceIds.size} услуг`}</span>
          </div>
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-[var(--a-text-muted)] hover:bg-[#F5F6F8]" aria-label="Закрыть">
          <Icon name="close" size={18} />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_400px]">
        {/* Left: today + week + stats */}
        <div className="space-y-4">
          <div>
            <p className="mb-1.5 text-sm font-semibold text-[var(--a-text)]">Записи сегодня</p>
            {mine.length === 0 ? (
              <p className="text-sm text-[var(--a-text-muted)]">Нет записей</p>
            ) : (
              <ul className="divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)]">
                {mine.map((b) => (
                  <li key={b.id}>
                    <button
                      onClick={() => {
                        onClose()
                        openBooking(b)
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-[#FAFAFB]"
                    >
                      <b className="w-11 shrink-0 tabular-nums">{b.time.slice(0, 5)}</b>
                      <span className="min-w-0 flex-1 truncate">
                        {clientOf(b)} <span className="text-[var(--a-text-muted)]">· {[vehicleOf(b), b.serviceTitle].filter(Boolean).join(' · ')}</span>
                      </span>
                      <StatusChip status={b.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-sm font-semibold text-[var(--a-text)]">График на неделю</p>
              <button
                onClick={() => {
                  onClose()
                  navigate(`${BASE}/schedule?master=${master.id}`)
                }}
                className="text-[13px] text-[var(--a-link)] hover:underline"
              >
                Настроить график →
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => {
                const s = resolveDay(masterRules, master, d)
                const elsewhere = s.shopId && s.shopId !== master.shopId
                return (
                  <div
                    key={d}
                    className={cn(
                      'rounded-md px-0.5 py-1 text-center text-[11px] leading-tight',
                      d === today && 'ring-1 ring-[var(--a-accent)]',
                      s.start ? (elsewhere ? 'bg-[#E8F0FC] text-[#1D4F9E]' : 'bg-[#E8F7ED] text-[#1E7A45]') : 'bg-[#F2F3F5] text-[var(--a-text-muted)]',
                    )}
                    title={elsewhere ? `В филиале «${shopName(s.shopId)}»` : undefined}
                  >
                    <div className="font-semibold">{WD[fromIso(d).getDay()]}</div>
                    <div>{s.start ? `${Number(s.start.slice(0, 2))}–${Number(s.end!.slice(0, 2))}` : s.type ? TYPE_SHORT[s.type].slice(0, 4) : '—'}</div>
                    {s.start && <div className="opacity-70">{dayHours(s)} ч</div>}
                  </div>
                )
              })}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-semibold text-[var(--a-text)]">За 30 дней</p>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              {[
                ['Записей', summary?.last30.total],
                ['Выполнено', summary?.last30.completed],
                ['Неявки', summary?.last30.noShow],
                ['Отмены', summary?.last30.cancelled],
              ].map(([l, v]) => (
                <div key={l as string} className="rounded-lg bg-[#F5F6F8] py-1.5">
                  <div className="text-base font-semibold tabular-nums">{v ?? '–'}</div>
                  <div className="text-[11px] text-[var(--a-text-muted)]">{l}</div>
                </div>
              ))}
            </div>
            {summary && <p className="mt-1.5 text-xs text-[var(--a-text-muted)]">Впереди записей: {summary.futureBookings}</p>}
          </div>

          <details className="group">
            <summary className="cursor-pointer list-none text-sm font-semibold text-[var(--a-text)]">
              История изменений {history?.length ? <span className="font-normal text-[var(--a-text-muted)]">· {history.length}</span> : null}
              <span className="ml-1 text-[var(--a-text-muted)] group-open:hidden">▸</span>
            </summary>
            {!history?.length ? (
              <p className="mt-1 text-sm text-[var(--a-text-muted)]">Изменений пока не было.</p>
            ) : (
              <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto text-[13px]">
                {history.map((h, i) => (
                  <li key={i}>
                    <span className="text-[var(--a-text-muted)]">
                      {new Date(h.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </span>{' '}
                    <b>{h.actor ?? 'Система'}</b> · {h.kind === 'schedule' ? `график: ${h.message}` : h.message}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>

        {/* Right: editable profile */}
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="col-span-2">
              <label className={label}>Имя</label>
              <AInput value={form.fullName} disabled={!canEdit} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div>
              <label className={label}>Телефон</label>
              <AInput value={form.phone} disabled={!canEdit} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+7…" />
            </div>
            <div>
              <label className={label}>Должность</label>
              <AInput value={form.position} disabled={!canEdit} onChange={(e) => setForm({ ...form, position: e.target.value })} />
            </div>
            <div>
              <label className={label}>Норма, ч/мес</label>
              <AInput type="number" min={0} value={form.norm} disabled={!canEdit} onChange={(e) => setForm({ ...form, norm: Number(e.target.value) || 0 })} />
            </div>
          </div>

          <div className={section}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-[var(--a-text)]">
                Онлайн-запись
                <span className="block text-xs text-[var(--a-text-muted)]">{online ? 'Клиенты видят мастера на сайте' : 'Клиенты не могут записаться к мастеру онлайн'}</span>
              </span>
              <ASwitch
                checked={online}
                disabled={!canEdit}
                onChange={(v) => {
                  if (!v && (summary?.futureBookings ?? 0) > 0) setConfirmOff(true)
                  else setOnline(v)
                }}
              />
            </div>
            {confirmOff && (
              <div className="mt-2 rounded-lg border border-[#F5A524]/50 bg-[#FFF8EB] p-3 text-sm">
                <p className="font-semibold text-[#A15C00]">⚠️ У мастера есть {summary?.futureBookings} будущих записей.</p>
                <p className="mt-0.5 text-[var(--a-text-secondary)]">Отключение онлайн-записи не отменит существующие записи — новые клиенты просто не смогут выбрать мастера на сайте.</p>
                <div className="mt-2 flex justify-end gap-2">
                  <AButton variant="ghost" className="h-8" onClick={() => setConfirmOff(false)}>Отмена</AButton>
                  <AButton
                    className="h-8"
                    onClick={() => {
                      setOnline(false)
                      setConfirmOff(false)
                    }}
                  >
                    Отключить
                  </AButton>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-[var(--a-text)]">
              Активен
              <span className="block text-xs text-[var(--a-text-muted)]">{active ? 'Работает в филиале' : 'Скрыт из календаря, графика и записи — история сохраняется'}</span>
            </span>
            <ASwitch checked={active} disabled={!canEdit} onChange={setActive} />
          </div>

          <div className={section}>
            <p className={label}>Филиалы</p>
            <div className="flex flex-wrap gap-1.5">
              {(shops ?? []).map((s) => {
                const home = s.id === master.shopId
                return (
                  <label key={s.id} className={cn('flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px]', shopIds.has(s.id) ? 'border-[var(--a-accent)] bg-[var(--a-accent-light)]/50' : 'border-[var(--a-border)]')}>
                    <input type="checkbox" checked={shopIds.has(s.id)} disabled={!isAdmin || home} onChange={() => setShopIds((x) => toggle(x, s.id))} className="h-3.5 w-3.5 accent-[var(--a-accent)]" />
                    {shortShop(s.name)}
                    {home && <span className="text-[10px] text-[var(--a-text-muted)]">основной</span>}
                  </label>
                )
              })}
            </div>
          </div>

          <div className={section}>
            <div className="mb-1 flex items-center justify-between">
              <p className="text-xs font-medium text-[var(--a-text-secondary)]">Услуги · {serviceIds.size} из {activeServices.length}</p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setServiceIds(serviceIds.size === activeServices.length ? new Set() : new Set(activeServices.map((s) => s.id)))}
                  className="text-xs text-[var(--a-link)] hover:underline"
                >
                  {serviceIds.size === activeServices.length ? 'Снять все' : 'Все'}
                </button>
              )}
            </div>
            <div className="grid max-h-40 grid-cols-2 gap-0.5 overflow-y-auto rounded-lg border border-[var(--a-border)] p-1.5">
              {activeServices.map((s) => (
                <label key={s.id} className="flex items-center gap-1.5 rounded px-1 py-0.5 text-[13px] hover:bg-[#F5F6F8]">
                  <input type="checkbox" checked={serviceIds.has(s.id)} disabled={!canEdit} onChange={() => setServiceIds((x) => toggle(x, s.id))} className="h-3.5 w-3.5 accent-[var(--a-accent)]" />
                  <span className="truncate">{s.title}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            {!canEdit && <span className="mr-auto text-xs text-[var(--a-text-muted)]">Изменять может администратор основного филиала мастера</span>}
            <AButton variant="ghost" onClick={onClose}>Закрыть</AButton>
            <AButton variant="primary" disabled={!canEdit || serviceIds.size === 0} loading={saving} onClick={save}>Сохранить</AButton>
          </div>
        </div>
      </div>
    </AModal>
  )
}
