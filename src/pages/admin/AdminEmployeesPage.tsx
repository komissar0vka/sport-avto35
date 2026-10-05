import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { AAvatar, AButton, ADropdown, ADropdownItem, AInput, AModal, ASelect, ASwitch } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import { getServices } from '../../api/service'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import type { AdminRole, Employee } from '../../api/admin'
import { cn } from '../../utils/cn'

const IS_STO_HOST = typeof window !== 'undefined' && window.location.hostname.startsWith('sto.')
const scheduleUrl = (id: string) => (IS_STO_HOST ? `/schedule/${id}` : `/admin/schedule/${id}`)

const ROLE_LABELS: Record<AdminRole, string> = {
  admin: 'Администратор',
  call_center: 'Колцентр',
  sto_admin: 'Администратор СТО',
  master: 'Мастер',
  manager: 'Менеджер по подбору',
}

function EmployeeForm({
  initial,
  shops,
  canPickRole,
  onCancel,
  onSave,
}: {
  initial: Employee | null
  shops: { id: string; name: string }[]
  canPickRole: boolean
  onCancel: () => void
  onSave: (input: {
    username?: string
    password?: string
    fullName?: string
    email?: string
    position?: string
    role: AdminRole
    shopId?: string
  }) => Promise<void>
}) {
  const [username, setUsername] = useState(initial?.username ?? '')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState(initial?.fullName ?? '')
  const [email, setEmail] = useState(initial?.email ?? '')
  const [position, setPosition] = useState(initial?.position ?? '')
  const [role, setRole] = useState<AdminRole>(initial?.role ?? 'master')
  const [shopId, setShopId] = useState(initial?.shopId ?? shops[0]?.id ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Managers work the whole catalog, not one shop's bookings — not shop-scoped, same as admin/call_center.
  const needsShop = role !== 'admin' && role !== 'call_center' && role !== 'manager'
  // Masters are staffing-only records now — no panel login, so no credentials to collect at all
  // (see server/src/adminAuth.js's login handler, which rejects role='master' outright).
  const needsCredentials = role !== 'master'

  return (
    <AModal open onClose={onCancel} title={initial ? 'Редактировать сотрудника' : 'Новый сотрудник'} width={440}>
      <div className="space-y-3">
        {needsCredentials && <AInput value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Логин" disabled={!!initial} />}
        <AInput value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Имя" />
        <AInput value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email (для приглашения в сервис)" />
        <AInput value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Должность (напр. Автослесарь) — необязательно" />
        {needsCredentials && (
          <AInput
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={initial ? 'Новый пароль (оставьте пустым, если без изменений)' : 'Пароль (мин. 8 символов)'}
          />
        )}
        {!needsCredentials && (
          <p className="text-xs text-[var(--a-text-muted)]">У мастеров нет входа в панель — логин и пароль не нужны.</p>
        )}
        {canPickRole && (
          <ASelect
            value={role}
            onChange={(e) => setRole(e.target.value as AdminRole)}
            options={(Object.keys(ROLE_LABELS) as AdminRole[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          />
        )}
        {!canPickRole && <p className="text-sm text-[var(--a-text-secondary)]">Роль: {ROLE_LABELS.master} (в вашем СТО)</p>}
        {needsShop && canPickRole && (
          <ASelect value={shopId} onChange={(e) => setShopId(e.target.value)} options={shops.map((s) => ({ value: s.id, label: s.name }))} />
        )}
        {error && <p className="text-sm text-[var(--a-danger)]">{error}</p>}
      </div>
      <div className="mt-6 flex gap-3">
        <AButton className="flex-1" onClick={onCancel}>Отмена</AButton>
        <AButton
          variant="primary"
          className="flex-1"
          loading={saving}
          onClick={async () => {
            if (needsCredentials && (!username.trim() || (!initial && password.length < 8))) {
              setError('Укажите логин и пароль не короче 8 символов')
              return
            }
            setSaving(true)
            setError(null)
            try {
              await onSave({
                username: needsCredentials ? username.trim() : undefined,
                password: needsCredentials ? password || undefined : undefined,
                fullName: fullName || undefined,
                email: email || undefined,
                position: position || undefined,
                role,
                shopId: needsShop ? shopId : undefined,
              })
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Не удалось сохранить')
            } finally {
              setSaving(false)
            }
          }}
        >
          Сохранить
        </AButton>
      </div>
    </AModal>
  )
}

function ServicesModal({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const { data: services } = useAsync(() => getServices({ all: true }), [])
  const { data: assigned, reload } = useAsync(() => adminApi.getMasterServices(employee.id), [employee.id])
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [saving, setSaving] = useState(false)

  const current = selected ?? new Set(assigned ?? [])
  if (selected === null && assigned) setSelected(new Set(assigned))

  function toggle(id: string) {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  async function save() {
    setSaving(true)
    try {
      await adminApi.setMasterServices(employee.id, Array.from(current))
      await reload()
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <AModal open onClose={onClose} title={`Услуги: ${employee.fullName ?? employee.username}`} width={480}>
      <p className="text-[13px] text-[var(--a-text-secondary)]">
        Если не отмечена ни одна услуга — мастер считается доступным для всех услуг. Отметьте конкретные, чтобы ограничить онлайн-запись только ими.
      </p>
      <div className="mt-4 max-h-[50vh] space-y-1 overflow-y-auto">
        {(services ?? []).map((s) => (
          <label key={s.id} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm text-[var(--a-text)] hover:bg-[#F5F6F8]">
            <input
              type="checkbox"
              checked={current.has(s.id)}
              onChange={() => toggle(s.id)}
              className="h-4 w-4 rounded border-[var(--a-border)] text-[var(--a-accent)] focus:ring-[var(--a-accent)]/30"
            />
            {s.title}
          </label>
        ))}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <AButton onClick={onClose}>Отмена</AButton>
        <AButton variant="primary" loading={saving} onClick={save}>Сохранить</AButton>
      </div>
    </AModal>
  )
}

export default function AdminEmployeesPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const navigate = useNavigate()
  const canPickRole = admin?.role === 'admin'
  const { data: employees, loading, reload } = useAsync(() => adminApi.getEmployees(), [])
  const { shops } = useAdminShopStore()
  const [editing, setEditing] = useState<Employee | null | undefined>(undefined)
  const [servicesFor, setServicesFor] = useState<Employee | null>(null)
  const [inviteMessage, setInviteMessage] = useState<{ id: string; text: string } | null>(null)

  const [search, setSearch] = useState('')
  const [positionFilter, setPositionFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [applied, setApplied] = useState({ search: '', position: 'all', role: 'all' })

  const [order, setOrder] = useState<Employee[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const rows = order ?? employees ?? []
  const filtersActive = applied.search !== '' || applied.position !== 'all' || applied.role !== 'all'

  const positions = useMemo(() => {
    const set = new Set((employees ?? []).map((e) => e.position).filter(Boolean) as string[])
    return Array.from(set)
  }, [employees])

  const filtered = useMemo(() => {
    return rows.filter((e) => {
      if (applied.position !== 'all' && e.position !== applied.position) return false
      if (applied.role !== 'all' && e.role !== applied.role) return false
      if (applied.search) {
        const q = applied.search.toLowerCase()
        if (!(e.fullName ?? e.username).toLowerCase().includes(q) && !(e.position ?? '').toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [rows, applied])

  async function handleDelete(id: string) {
    if (!confirm('Удалить сотрудника?')) return
    await adminApi.deleteEmployee(id)
    reload()
  }

  async function handleInvite(e: Employee) {
    if (!e.email) {
      setInviteMessage({ id: e.id, text: 'Укажите email в карточке сотрудника' })
      return
    }
    try {
      await adminApi.inviteEmployee(e.id)
      setInviteMessage({ id: e.id, text: 'Приглашение отправлено' })
      reload()
    } catch {
      setInviteMessage({ id: e.id, text: 'Не удалось отправить' })
    }
  }

  function onDragStart(id: string) {
    if (filtersActive) return
    setDragId(id)
  }
  function onDragOverRow(overId: string) {
    if (!dragId || dragId === overId || filtersActive) return
    const list = order ?? employees ?? []
    const from = list.findIndex((e) => e.id === dragId)
    const to = list.findIndex((e) => e.id === overId)
    if (from === -1 || to === -1) return
    const next = [...list]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    setOrder(next)
  }
  async function onDragEnd() {
    if (dragId && order) {
      await adminApi.reorderEmployees(order.map((e) => e.id))
      reload()
    }
    setDragId(null)
  }

  return (
    <div className="admin-scope">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-[420px]">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
          <AInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setApplied({ search, position: positionFilter, role: roleFilter })}
            placeholder="Поиск сотрудника по имени или должности"
            className="pl-9"
          />
        </div>
        <AButton variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => setEditing(null)}>Добавить сотрудника</AButton>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="w-44">
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Должность</label>
          <ASelect value={positionFilter} onChange={(e) => setPositionFilter(e.target.value)} options={[{ value: 'all', label: 'Все' }, ...positions.map((p) => ({ value: p, label: p }))]} />
        </div>
        <div className="w-44">
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Доступ</label>
          <ASelect
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            options={[{ value: 'all', label: 'Все' }, ...(Object.keys(ROLE_LABELS) as AdminRole[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }))]}
          />
        </div>
        <AButton variant="primary" onClick={() => setApplied({ search, position: positionFilter, role: roleFilter })}>Найти</AButton>
        <AButton
          onClick={() => {
            setSearch('')
            setPositionFilter('all')
            setRoleFilter('all')
            setApplied({ search: '', position: 'all', role: 'all' })
          }}
        >
          Сбросить
        </AButton>
        <span className="ml-auto text-sm text-[var(--a-text-secondary)]">Найдено: {filtered.length}</span>
      </div>

      <div className="mt-4 flex items-start gap-2.5 rounded-[10px] bg-[#F7F9FC] px-5 py-4 text-sm text-[var(--a-text-secondary)]">
        <Icon name="info" size={18} className="mt-0.5 shrink-0 text-[var(--a-text-secondary)]" />
        <span>В таком порядке сотрудники отображаются в аналитике, онлайн-записи и журнале записи. Чтобы изменить порядок, перетащите сотрудника вверх или вниз.</span>
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--a-border)]">
        <table className="w-full text-left">
          <thead>
            <tr className="text-[13px] font-medium text-[var(--a-text-secondary)]">
              <th className="w-8" />
              <th className="px-4 py-3">Имя</th>
              <th className="px-4 py-3">График работы</th>
              <th className="px-4 py-3">Онлайн-запись</th>
              <th className="px-4 py-3">Оказывает услуг</th>
              <th className="px-4 py-3">Доступ</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[var(--a-text-muted)]">Загрузка…</td></tr>
            ) : filtered.length ? (
              filtered.map((e) => (
                <tr
                  key={e.id}
                  draggable={!filtersActive}
                  onDragStart={() => onDragStart(e.id)}
                  onDragOver={(ev) => {
                    ev.preventDefault()
                    onDragOverRow(e.id)
                  }}
                  onDragEnd={onDragEnd}
                  className={cn('border-t border-[var(--a-border-light)] text-sm', dragId === e.id && 'bg-[#FAFBFC]')}
                  style={{ height: 80 }}
                >
                  <td className="px-2">
                    <span className={cn('flex h-8 w-8 items-center justify-center text-[var(--a-text-muted)]', filtersActive ? 'cursor-not-allowed opacity-30' : 'cursor-grab active:cursor-grabbing')}>
                      <Icon name="grip" size={16} />
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <AAvatar label={e.fullName || e.username} />
                      <div className="min-w-0">
                        <button onClick={() => setEditing(e)} className="block truncate text-[14px] font-medium text-[var(--a-link)] hover:underline">
                          {e.fullName || e.username}
                        </button>
                        {e.position && <span className="block truncate text-xs text-[var(--a-text-muted)]">{e.position}</span>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {e.role === 'master' ? (
                      <Link to={scheduleUrl(e.id)} className="text-sm text-[var(--a-link)] hover:underline">Настроить</Link>
                    ) : (
                      <span className="text-[var(--a-text-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {e.role === 'master' ? (
                      <ASwitch
                        checked={e.onlineBookingEnabled}
                        onChange={async (v) => {
                          await adminApi.updateEmployee(e.id, { onlineBookingEnabled: v })
                          reload()
                        }}
                      />
                    ) : (
                      <span className="text-[var(--a-text-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {e.role === 'master' ? (
                      <button onClick={() => setServicesFor(e)} className="text-sm text-[var(--a-link)] hover:underline">
                        {e.servicesCount ?? 0}
                      </button>
                    ) : (
                      <span className="text-[var(--a-text-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[var(--a-link)]">{ROLE_LABELS[e.role]}</span>
                      {e.id !== admin?.id && e.role !== 'master' && (
                        <AButton onClick={() => handleInvite(e)} className="!h-8 px-2.5 text-xs">
                          {e.hasPendingInvite ? 'Пригласить снова' : 'Пригласить'}
                        </AButton>
                      )}
                    </div>
                    {inviteMessage?.id === e.id && <p className="mt-1 text-xs text-[var(--a-text-muted)]">{inviteMessage.text}</p>}
                  </td>
                  <td className="px-2 text-right">
                    <ADropdown
                      align="end"
                      width={190}
                      trigger={({ toggle }) => (
                        <button onClick={toggle} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--a-text-muted)] hover:bg-[#F5F6F8]">
                          <Icon name="moreVertical" size={16} />
                        </button>
                      )}
                    >
                      <ADropdownItem icon={<Icon name="edit" size={15} />} onClick={() => setEditing(e)}>Редактировать</ADropdownItem>
                      {e.role === 'master' && (
                        <ADropdownItem icon={<Icon name="calendar" size={15} />} onClick={() => navigate(scheduleUrl(e.id))}>
                          Изменить график
                        </ADropdownItem>
                      )}
                      <ADropdownItem icon={<Icon name="trash" size={15} />} danger onClick={() => handleDelete(e.id)}>Удалить</ADropdownItem>
                    </ADropdown>
                  </td>
                </tr>
              ))
            ) : (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[var(--a-text-muted)]">Сотрудников не найдено</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing !== undefined && (
        <EmployeeForm
          initial={editing}
          shops={shops}
          canPickRole={canPickRole}
          onCancel={() => setEditing(undefined)}
          onSave={async (input) => {
            if (editing) {
              await adminApi.updateEmployee(editing.id, {
                fullName: input.fullName,
                email: input.email,
                position: input.position,
                role: canPickRole ? input.role : undefined,
                shopId: canPickRole ? input.shopId ?? null : undefined,
                password: input.password,
              })
            } else {
              // Users with a login are only created by e-mail invitation now (they set their own
              // password) — the server rejects this path; masters can still be added here.
              if (input.role !== 'master') {
                window.alert('Новых пользователей системы теперь приглашают по e-mail — пароль они задают сами.\n\nОткройте sto.komissarovka.ru/testnewdesign/users → «Пригласить пользователя».')
                return
              }
              await adminApi.createEmployee({
                username: input.username,
                password: input.password,
                fullName: input.fullName,
                email: input.email,
                position: input.position,
                role: input.role,
                shopId: input.shopId,
              })
            }
            setEditing(undefined)
            setOrder(null)
            reload()
          }}
        />
      )}

      {servicesFor && <ServicesModal employee={servicesFor} onClose={() => setServicesFor(null)} />}
    </div>
  )
}
