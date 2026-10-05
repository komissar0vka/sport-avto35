import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import * as adminApi from '../../api/admin'
import * as deskApi from '../../api/stoDesk'
import type { DeskBranch } from '../../api/stoDesk'
import { Icon } from '../../components/ui/Icon'
import { ACard, AAvatar, AButton, AInput, ASwitch } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'
import { BASE, PageTitle, nowMin, toMin, useDesk } from './shared'

// «Филиал» as the control centre: every branch's state right now (open?, bookings, masters on
// shift, problems) with a jump into its workspace, then the branch's own settings and people.

const shortShop = (name: string) => name.replace('Спорт-авто на ', '')

function isOpenNow(b: DeskBranch) {
  const now = nowMin()
  return now >= toMin(b.openTime) && now < toMin(b.closeTime)
}

export default function BranchPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const { shopId, setShopId } = useAdminShopStore()
  const { version, openMaster } = useDesk()
  const navigate = useNavigate()
  const { data: branches, reload } = useAsync(() => deskApi.getBranches(), [version])
  const { data: employees } = useAsync(() => adminApi.getEmployees(), [version])
  const branch = branches?.find((b) => b.id === shopId) ?? branches?.[0]
  const canEdit = admin?.role === 'admin' || (admin?.role === 'sto_admin' && admin.shopId === branch?.id)

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageTitle title="Филиалы" subtitle="Состояние филиалов сейчас, настройки и сотрудники" />

      <div className={cn('grid grid-cols-1 gap-3', (branches?.length ?? 0) > 1 && 'md:grid-cols-3')}>
        {(branches ?? []).map((b) => {
          const open = isOpenNow(b)
          const problems = b.problemsToday.late + b.problemsToday.noMaster + b.problemsToday.pending
          return (
            <ACard key={b.id} className={cn('p-4', b.id === branch?.id && 'border-[var(--a-accent)] ring-1 ring-[var(--a-accent)]/25')}>
              <button onClick={() => setShopId(b.id)} className="w-full text-left">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-semibold text-[var(--a-text)]">
                    <Icon name="building" size={17} className="text-[var(--a-text-muted)]" />
                    {shortShop(b.name)}
                  </span>
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', open ? 'bg-[#E8F7ED] text-[#1E7A45]' : 'bg-[#F2F3F5] text-[var(--a-text-muted)]')}>
                    {open ? '● Работает' : `Закрыт · с ${b.openTime}`}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--a-text-muted)]">
                  {b.address} · {b.openTime}–{b.closeTime}
                </p>
                <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Сегодня</p>
                <div className="mt-1 grid grid-cols-4 gap-1 text-center">
                  {[
                    ['записей', b.todayBookings],
                    ['мастеров', `${b.mastersToday}/${b.masters.length}`],
                    ['админов', b.admins.length],
                    ['услуг', b.servicesOffered],
                  ].map(([l, v]) => (
                    <div key={l as string}>
                      <div className="text-lg font-semibold tabular-nums text-[var(--a-text)]">{v}</div>
                      <div className="text-[11px] text-[var(--a-text-muted)]">{l}</div>
                    </div>
                  ))}
                </div>
              </button>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--a-border-light)] pt-3">
                <span className={cn('text-[13px]', problems ? 'font-medium text-[#B42328]' : 'text-[#1E7A45]')}>
                  {problems
                    ? [
                        b.problemsToday.late && `${b.problemsToday.late} опаздывает`,
                        b.problemsToday.noMaster && `${b.problemsToday.noMaster} без мастера`,
                        b.problemsToday.pending && `${b.problemsToday.pending} не подтв.`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Проблем нет'}
                </span>
                <AButton
                  className="h-8 shrink-0 px-3"
                  onClick={() => {
                    setShopId(b.id)
                    navigate(BASE)
                  }}
                >
                  Открыть рабочее место
                </AButton>
              </div>
            </ACard>
          )
        })}
      </div>

      {branch && (
        <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[420px_minmax(0,1fr)]">
          <BranchSettings key={branch.id} branch={branch} canEdit={canEdit} onSaved={reload} />

          <ACard className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--a-border-light)] px-4 py-3">
              <h2 className="text-[15px] font-semibold text-[var(--a-text)]">Сотрудники филиала</h2>
              <Link to={`${BASE}/staff`} className="text-[13px] text-[var(--a-link)] hover:underline">Все сотрудники →</Link>
            </div>
            <ul className="divide-y divide-[var(--a-border-light)]">
              {branch.admins.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                  <AAvatar label={a.fullName} size={30} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--a-text)]">{a.fullName}</span>
                    <span className="block truncate text-xs text-[var(--a-text-muted)]">Администратор{a.position ? ` · ${a.position}` : ''}</span>
                  </span>
                </li>
              ))}
              {branch.masters.map((m) => {
                const e = employees?.find((x) => x.id === m.id)
                return (
                  <li key={m.id}>
                    <button onClick={() => openMaster(m.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[#FAFAFB]">
                      <AAvatar label={m.fullName} size={30} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[var(--a-text)]">{m.fullName}</span>
                        <span className="block truncate text-xs text-[var(--a-text-muted)]">
                          Мастер{m.position ? ` · ${m.position}` : ''}
                          {!m.homeShop && ' · из другого филиала'}
                          {e?.phone ? ` · ${e.phone}` : ''}
                        </span>
                      </span>
                      <span className={cn('text-xs', m.onlineBookingEnabled ? 'text-[#1E7A45]' : 'text-[#B42328]')}>● {m.onlineBookingEnabled ? 'онлайн' : 'офлайн'}</span>
                      <Icon name="chevronRight" size={15} className="text-[var(--a-text-muted)]" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </ACard>
        </div>
      )}
    </div>
  )
}

function BranchSettings({ branch, canEdit, onSaved }: { branch: DeskBranch; canEdit: boolean; onSaved: () => void }) {
  const pushToast = useToastStore((s) => s.push)
  const [f, setF] = useState({
    name: branch.name,
    address: branch.address ?? '',
    phone: branch.phone ?? '',
    openTime: branch.openTime,
    closeTime: branch.closeTime,
    slotStepMinutes: branch.slotStepMinutes,
    onlineBookingEnabled: branch.onlineBookingEnabled,
    bookingHorizonDays: branch.bookingHorizonDays,
  })
  const [saving, setSaving] = useState(false)
  useEffect(() => setSaving(false), [branch.id])
  const label = 'mb-1 block text-xs font-medium text-[var(--a-text-secondary)]'
  const select = 'h-10 w-full rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-2.5 text-sm disabled:bg-[#FAFAFB]'

  async function save() {
    setSaving(true)
    try {
      await adminApi.updateShop(branch.id, { ...f, name: f.name.trim(), hours: `Ежедневно ${f.openTime}–${f.closeTime}` })
      pushToast('Настройки филиала сохранены', 'success')
      onSaved()
    } catch {
      pushToast('Не удалось сохранить', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ACard className="p-4">
      <h2 className="text-[15px] font-semibold text-[var(--a-text)]">Настройки филиала</h2>
      <div className="mt-3 space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Основное</p>
        <div>
          <label className={label}>Название</label>
          <AInput value={f.name} disabled={!canEdit} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={label}>Адрес</label>
            <AInput value={f.address} disabled={!canEdit} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </div>
          <div>
            <label className={label}>Телефон</label>
            <AInput value={f.phone} disabled={!canEdit} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </div>
        </div>

        <p className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Рабочее время · ежедневно</p>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={label}>Открытие</label>
            <AInput type="time" value={f.openTime} disabled={!canEdit} onChange={(e) => setF({ ...f, openTime: e.target.value })} />
          </div>
          <div>
            <label className={label}>Закрытие</label>
            <AInput type="time" value={f.closeTime} disabled={!canEdit} onChange={(e) => setF({ ...f, closeTime: e.target.value })} />
          </div>
        </div>

        <p className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Онлайн-запись</p>
        <label className="flex items-center justify-between gap-3 text-sm text-[var(--a-text)]">
          <span>
            {f.onlineBookingEnabled ? 'Включена' : 'Выключена'}
            <span className="block text-xs text-[var(--a-text-muted)]">
              {f.onlineBookingEnabled ? 'Филиал доступен для записи на сайте' : 'Филиал скрыт из онлайн-записи, записывает только администратор'}
            </span>
          </span>
          <ASwitch checked={f.onlineBookingEnabled} disabled={!canEdit} onChange={(v) => setF({ ...f, onlineBookingEnabled: v })} />
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={label}>Шаг записи</label>
            <select value={f.slotStepMinutes} disabled={!canEdit} onChange={(e) => setF({ ...f, slotStepMinutes: Number(e.target.value) })} className={select}>
              {[15, 30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>{m} мин</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>Запись вперёд</label>
            <select value={f.bookingHorizonDays} disabled={!canEdit} onChange={(e) => setF({ ...f, bookingHorizonDays: Number(e.target.value) })} className={select}>
              {[3, 7, 14, 21, 30].map((d) => (
                <option key={d} value={d}>на {d} дн.</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1 text-sm">
          <Link to={`${BASE}/services`} className="rounded-lg bg-[#F5F6F8] px-3 py-2 hover:bg-[#EEF0F3]">
            <span className="block text-xs text-[var(--a-text-muted)]">Услуги филиала</span>
            <b>{branch.servicesOffered} активных →</b>
          </Link>
          <Link to={`${BASE}/staff`} className="rounded-lg bg-[#F5F6F8] px-3 py-2 hover:bg-[#EEF0F3]">
            <span className="block text-xs text-[var(--a-text-muted)]">Сотрудники</span>
            <b>{branch.masters.length} мастеров →</b>
          </Link>
        </div>

        {canEdit && (
          <div className="flex justify-end pt-1">
            <AButton variant="primary" loading={saving} disabled={!f.name.trim() || f.openTime >= f.closeTime} onClick={save}>
              Сохранить
            </AButton>
          </div>
        )}
      </div>
    </ACard>
  )
}
