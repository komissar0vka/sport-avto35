import { useState } from 'react'
import * as usersApi from '../../api/users'
import type { SystemUser, UserStatus } from '../../api/users'
import type { AdminRole } from '../../api/admin'
import { getShops as getPublicShops } from '../../api/shops'
import { ApiError } from '../../api/client'
import { Icon } from '../../components/ui/Icon'
import { ACard, AAvatar, AButton, AInput, AModal, ADropdown, ADropdownItem } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'
import { BASE, EmptyState, PageTitle, dayLabel, isoOf } from './shared'
import { Link } from 'react-router-dom'
import * as deskApi from '../../api/stoDesk'

// «Пользователи системы» — people who log in to the system. They're invited by e-mail and set their own
// password; an administrator never types a password for someone else. Masters live under
// «Мастера» and have no login at all.

const STATUS: Record<UserStatus, { label: string; dot: string; text: string }> = {
  active: { label: 'Активен', dot: 'bg-[#35B86B]', text: 'text-[#1E7A45]' },
  invited: { label: 'Приглашён', dot: 'bg-[#F5A524]', text: 'text-[#A15C00]' },
  expired: { label: 'Приглашение истекло', dot: 'bg-[#C9CED6]', text: 'text-[var(--a-text-secondary)]' },
  blocked: { label: 'Заблокирован', dot: 'bg-[#E5484D]', text: 'text-[#B42328]' },
  revoked: { label: 'Приглашение отозвано', dot: 'bg-[#C9CED6]', text: 'text-[var(--a-text-muted)]' },
}

const shortShop = (name?: string) => (name ?? '').replace('Спорт-авто на ', '')

function lastLogin(iso?: string) {
  if (!iso) return '—'
  const d = new Date(iso)
  return `${dayLabel(isoOf(d))}, ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
}

export default function UsersPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const pushToast = useToastStore((s) => s.push)
  const { data, loading, reload } = useAsync(() => usersApi.getUsers(), [])
  const { data: shops } = useAsync(() => getPublicShops().catch(() => []), [])
  const [inviting, setInviting] = useState(false)
  const [editing, setEditing] = useState<SystemUser | null>(null)
  // After inviting / re-sending: what happened with the e-mail + a separate «copy link» button.
  const [inviteDone, setInviteDone] = useState<{ user: SystemUser; emailSent: boolean; again?: boolean } | null>(null)
  const [historyFor, setHistoryFor] = useState<SystemUser | null>(null)
  const [loginsFor, setLoginsFor] = useState<SystemUser | null>(null)
  const [permsFor, setPermsFor] = useState<SystemUser | null>(null)
  const users = data?.users ?? []
  const canInvite = (data?.invitableRoles.length ?? 0) > 0
  const canEditPermissions = admin?.permissions?.includes('users.permissions')

  async function resend(u: SystemUser) {
    try {
      const r = await usersApi.resendInvite(u.id)
      setInviteDone({ user: u, emailSent: r.emailSent, again: true })
      reload()
    } catch {
      pushToast('Не удалось отправить приглашение', 'error')
    }
  }
  async function copyLink(u: SystemUser) {
    try {
      const { inviteUrl } = await usersApi.getInviteLink(u.id)
      await navigator.clipboard.writeText(inviteUrl)
      pushToast('Ссылка приглашения скопирована — она одноразовая и действует до истечения срока', 'success')
    } catch {
      pushToast('Нет действующего приглашения — отправьте его повторно', 'error')
    }
  }
  async function revoke(u: SystemUser) {
    if (!confirm(`Приглашение для ${u.fullName} будет отменено. По этой ссылке больше нельзя будет создать аккаунт.`)) return
    try {
      await usersApi.revokeInvite(u.id)
      pushToast('Приглашение отозвано', 'success')
      reload()
    } catch {
      pushToast('Не удалось отозвать приглашение', 'error')
    }
  }
  async function reset(u: SystemUser) {
    if (!confirm(`Отправить ${u.fullName} письмо для восстановления пароля на ${u.email}?`)) return
    try {
      await usersApi.sendPasswordReset(u.id)
      pushToast('Письмо для сброса пароля отправлено', 'success')
    } catch {
      pushToast('Не удалось отправить письмо', 'error')
    }
  }
  async function setBlocked(u: SystemUser, blocked: boolean) {
    if (blocked && !confirm(`Заблокировать ${u.fullName}? Пользователь сразу потеряет доступ к системе.`)) return
    try {
      await usersApi.updateUser(u.id, { isActive: !blocked })
      pushToast(blocked ? 'Пользователь заблокирован' : 'Доступ восстановлен', 'success')
      reload()
    } catch {
      pushToast('Не удалось изменить доступ', 'error')
    }
  }

  const counts = (s: UserStatus) => users.filter((u) => u.status === s).length

  return (
    <div className="mx-auto max-w-[1200px]">
      <PageTitle title="Пользователи системы" subtitle="👥 Имеют вход по e-mail и паролю. Пароль каждый задаёт сам по ссылке из приглашения.">
        {canInvite && (
          <AButton variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => setInviting(true)}>
            Пригласить пользователя
          </AButton>
        )}
      </PageTitle>

      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {(['active', 'invited', 'expired', 'revoked', 'blocked'] as UserStatus[]).map((s) => (
          <span key={s} className="flex items-center gap-1.5 text-[var(--a-text-secondary)]">
            <span className={cn('h-2 w-2 rounded-full', STATUS[s].dot)} />
            {STATUS[s].label}: <b className="text-[var(--a-text)]">{counts(s)}</b>
          </span>
        ))}
      </div>

      {loading && !data ? (
        <ACard className="p-8 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</ACard>
      ) : users.length === 0 ? (
        <ACard>
          <EmptyState icon={<Icon name="users" size={30} />} title="Пользователей пока нет" />
        </ACard>
      ) : (
        <ACard className="overflow-x-auto lg:overflow-visible">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-[var(--a-border)] text-left text-xs font-medium uppercase tracking-wide text-[var(--a-text-muted)]">
                <th className="px-4 py-2.5">Пользователь</th>
                <th className="px-3 py-2.5">Роль</th>
                <th className="px-3 py-2.5">Филиал</th>
                <th className="px-3 py-2.5">Статус</th>
                <th className="px-3 py-2.5">Последний вход</th>
                <th className="w-12 px-2 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--a-border-light)]">
              {users.map((u) => (
                <tr key={u.id} className={cn(u.status === 'blocked' && 'opacity-60')}>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <AAvatar label={u.fullName} size={32} />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--a-text)]">
                          {u.fullName}
                          {u.id === admin?.id && <span className="ml-1.5 text-xs font-normal text-[var(--a-text-muted)]">(вы)</span>}
                        </div>
                        <div className="truncate text-xs text-[var(--a-text-muted)]">{u.email ?? '—'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-[var(--a-text)]">{u.roleLabel}</td>
                  <td className="px-3 py-2.5 text-[var(--a-text-secondary)]">{u.shopName ? shortShop(u.shopName) : 'Все'}</td>
                  <td className="px-3 py-2.5">
                    <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-medium', STATUS[u.status].text)}>
                      <span className={cn('h-2 w-2 rounded-full', STATUS[u.status].dot)} />
                      {STATUS[u.status].label}
                    </span>
                    {(u.status === 'invited' || u.status === 'expired') && u.invitedBy && (
                      <div className="text-[11px] text-[var(--a-text-muted)]">пригласил(а) {u.invitedBy}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-[var(--a-text-secondary)]">
                    {u.lastLoginAt && (u.canManage || u.id === admin?.id) ? (
                      <button onClick={() => setLoginsFor(u)} className="underline decoration-dotted underline-offset-2 hover:text-[var(--a-text)]" title="История входов">
                        {lastLogin(u.lastLoginAt)}
                      </button>
                    ) : (
                      lastLogin(u.lastLoginAt)
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    {u.canManage && (
                      <ADropdown
                        align="end"
                        width={270}
                        trigger={({ toggle }) => (
                          <button onClick={toggle} className="rounded-lg p-1.5 text-[var(--a-text-muted)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]" aria-label="Действия">
                            <Icon name="moreVertical" size={18} />
                          </button>
                        )}
                      >
                        {u.status === 'invited' && (
                          <ADropdownItem icon={<Icon name="copy" size={15} />} onClick={() => copyLink(u)}>Скопировать ссылку приглашения</ADropdownItem>
                        )}
                        {(u.status === 'invited' || u.status === 'expired' || u.status === 'revoked') && (
                          <ADropdownItem icon={<Icon name="send" size={15} />} onClick={() => resend(u)}>
                            {u.status === 'revoked' ? 'Пригласить снова' : 'Отправить приглашение повторно'}
                          </ADropdownItem>
                        )}
                        {(u.status === 'invited' || u.status === 'expired') && (
                          <ADropdownItem danger icon={<Icon name="close" size={15} />} onClick={() => revoke(u)}>Отозвать приглашение</ADropdownItem>
                        )}
                        {u.status === 'active' && (
                          <ADropdownItem icon={<Icon name="undo" size={15} />} onClick={() => reset(u)}>Сбросить пароль</ADropdownItem>
                        )}
                        <ADropdownItem icon={<Icon name="edit" size={15} />} onClick={() => setEditing(u)}>Изменить роль и филиал</ADropdownItem>
                        {canEditPermissions && (
                          <ADropdownItem icon={<Icon name="settings" size={15} />} onClick={() => setPermsFor(u)}>Права доступа</ADropdownItem>
                        )}
                        <ADropdownItem icon={<Icon name="list" size={15} />} onClick={() => setHistoryFor(u)}>История пользователя</ADropdownItem>
                        {u.lastLoginAt && <ADropdownItem icon={<Icon name="clock" size={15} />} onClick={() => setLoginsFor(u)}>История входов</ADropdownItem>}
                        {u.status === 'blocked' ? (
                          <ADropdownItem icon={<Icon name="check" size={15} />} onClick={() => setBlocked(u, false)}>Разблокировать</ADropdownItem>
                        ) : (
                          <ADropdownItem danger icon={<Icon name="close" size={15} />} onClick={() => setBlocked(u, true)}>Заблокировать</ADropdownItem>
                        )}
                      </ADropdown>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ACard>
      )}

      <p className="mt-3 text-xs text-[var(--a-text-muted)]">
        👨‍🔧 Мастера и слесари не входят в систему — они добавляются в разделе <Link to={`${BASE}/staff`} className="text-[var(--a-link)] hover:underline">«Мастера»</Link> без e-mail и пароля. Пользователей не удаляют — их блокируют, история сохраняется.
      </p>

      {inviting && data && (
        <InviteModal
          roles={data.invitableRoles}
          roleLabels={data.roleLabels}
          shops={(shops ?? []).map((s) => ({ id: s.id, name: s.name }))}
          fixedShopId={admin?.role === 'sto_admin' ? admin.shopId : undefined}
          onClose={() => setInviting(false)}
          onDone={(r) => {
            setInviting(false)
            reload()
            if (r.user) setInviteDone({ user: r.user, emailSent: r.emailSent })
          }}
        />
      )}
      {editing && data && (
        <EditModal
          user={editing}
          roles={Array.from(new Set([editing.role, ...data.invitableRoles]))}
          roleLabels={data.roleLabels}
          shops={(shops ?? []).map((s) => ({ id: s.id, name: s.name }))}
          canChangeShop={admin?.role !== 'sto_admin'}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      {inviteDone && (
        <AModal open onClose={() => setInviteDone(null)} title={inviteDone.again ? 'Приглашение отправлено повторно' : 'Приглашение создано'} width={500}>
          {inviteDone.emailSent ? (
            <p className="flex items-start gap-2 text-sm text-[var(--a-text)]">
              <Icon name="checkCircle" size={18} className="mt-0.5 shrink-0 text-[var(--a-success)]" />
              <span>
                Письмо отправлено на <b>{inviteDone.user.email}</b>. {inviteDone.user.fullName.split(' ')[0]} создаст пароль сам по ссылке из письма.
              </span>
            </p>
          ) : (
            <p className="flex items-start gap-2 text-sm text-[var(--a-text)]">
              <Icon name="warning" size={18} className="mt-0.5 shrink-0 text-[#D98E04]" />
              <span>
                Письмо на <b>{inviteDone.user.email}</b> отправить не удалось. Скопируйте ссылку и передайте её лично.
              </span>
            </p>
          )}
          <ul className="mt-3 space-y-0.5 text-xs text-[var(--a-text-muted)]">
            <li>• Ссылка действует 24 часа и работает один раз.</li>
            <li>• После создания аккаунта ссылка становится недействительной.</li>
            {inviteDone.again && <li>• Предыдущая ссылка больше не работает.</li>}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <AButton icon={<Icon name="copy" size={15} />} onClick={() => copyLink(inviteDone.user)}>Скопировать ссылку приглашения</AButton>
            <AButton variant="primary" onClick={() => setInviteDone(null)}>Готово</AButton>
          </div>
        </AModal>
      )}
      {historyFor && <UserHistoryModal user={historyFor} onClose={() => setHistoryFor(null)} />}
      {loginsFor && <LoginsModal user={loginsFor} onClose={() => setLoginsFor(null)} />}
      {permsFor && data && (
        <PermissionsModal
          user={permsFor}
          catalog={data.permissionsCatalog}
          defaults={data.roleDefaults[permsFor.logicalRole ?? ''] ?? []}
          onClose={() => setPermsFor(null)}
          onSaved={() => {
            setPermsFor(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

function InviteModal({
  roles,
  roleLabels,
  shops,
  fixedShopId,
  onClose,
  onDone,
}: {
  roles: AdminRole[]
  roleLabels: Record<string, string>
  shops: { id: string; name: string }[]
  fixedShopId?: string
  onClose: () => void
  onDone: (r: usersApi.InviteResult) => void
}) {
  const pushToast = useToastStore((s) => s.push)
  const [f, setF] = useState({ firstName: '', lastName: '', email: '', phone: '', role: roles.includes('sto_admin') ? ('sto_admin' as AdminRole) : roles[0], shopId: fixedShopId ?? shops[0]?.id ?? '' })
  const [busy, setBusy] = useState(false)
  const needsShop = f.role === 'sto_admin'
  const valid = f.firstName.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) && (!needsShop || f.shopId)
  const label = 'mb-1 block text-xs font-medium text-[var(--a-text-secondary)]'

  async function submit() {
    setBusy(true)
    try {
      const r = await usersApi.inviteUser({ ...f, email: f.email.trim(), shopId: needsShop ? f.shopId : undefined })
      onDone(r)
    } catch (err) {
      const code = err instanceof ApiError ? (err.body as { error?: string } | undefined)?.error : undefined
      pushToast(code === 'email_taken' ? 'Пользователь с таким e-mail уже есть' : code === 'role_not_allowed' ? 'Вы не можете приглашать пользователей с этой ролью' : 'Не удалось отправить приглашение', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AModal open onClose={onClose} title="Пригласить пользователя" width={520}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={label}>Имя *</label>
            <AInput value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} autoFocus />
          </div>
          <div>
            <label className={label}>Фамилия</label>
            <AInput value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={label}>E-mail *</label>
            <AInput type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="ivan@company.ru" />
          </div>
          <div>
            <label className={label}>Телефон</label>
            <AInput value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+7…" />
          </div>
        </div>
        <div>
          <label className={label}>Роль *</label>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setF({ ...f, role: r })}
                className={cn('rounded-lg border px-3 py-1.5 text-[13px] font-medium', f.role === r ? 'border-[var(--a-text)] bg-[var(--a-text)] text-white' : 'border-[var(--a-border)] text-[var(--a-text)]')}
              >
                {roleLabels[r] ?? r}
              </button>
            ))}
          </div>
        </div>
        {needsShop ? (
          <div>
            <label className={label}>Филиал *</label>
            <select
              value={f.shopId}
              disabled={!!fixedShopId}
              onChange={(e) => setF({ ...f, shopId: e.target.value })}
              className="h-10 w-full rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-3 text-sm disabled:bg-[#FAFAFB]"
            >
              {shops.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        ) : (
          <p className="text-xs text-[var(--a-text-muted)]">Доступ ко всем филиалам.</p>
        )}
        <div className="rounded-lg bg-[#F5F6F8] px-3 py-2 text-[13px] text-[var(--a-text-secondary)]">
          На e-mail придёт письмо «Вас пригласили в систему Спорт-авто». По ссылке пользователь сам создаст пароль — ссылка действует 24 часа.
        </div>
        <div className="flex justify-end gap-2">
          <AButton variant="ghost" onClick={onClose}>Отмена</AButton>
          <AButton variant="primary" icon={<Icon name="send" size={15} />} disabled={!valid} loading={busy} onClick={submit}>
            Отправить приглашение
          </AButton>
        </div>
      </div>
    </AModal>
  )
}

function EditModal({
  user,
  roles,
  roleLabels,
  shops,
  canChangeShop,
  onClose,
  onSaved,
}: {
  user: SystemUser
  roles: AdminRole[]
  roleLabels: Record<string, string>
  shops: { id: string; name: string }[]
  canChangeShop: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const pushToast = useToastStore((s) => s.push)
  const [role, setRole] = useState<AdminRole>(user.role)
  const [shopId, setShopId] = useState(user.shopId ?? shops[0]?.id ?? '')
  const [fullName, setFullName] = useState(user.fullName)
  const [phone, setPhone] = useState(user.phone ?? '')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      await usersApi.updateUser(user.id, { role, shopId: role === 'sto_admin' ? shopId : null, fullName, phone })
      pushToast('Сохранено', 'success')
      onSaved()
    } catch {
      pushToast('Не удалось сохранить', 'error')
    } finally {
      setBusy(false)
    }
  }
  const label = 'mb-1 block text-xs font-medium text-[var(--a-text-secondary)]'
  return (
    <AModal open onClose={onClose} title={user.fullName} width={480}>
      <div className="space-y-3">
        <p className="-mt-2 text-sm text-[var(--a-text-muted)]">{user.email}</p>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={label}>Имя</label>
            <AInput value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <label className={label}>Телефон</label>
            <AInput value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>
        <div>
          <label className={label}>Роль</label>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                className={cn('rounded-lg border px-3 py-1.5 text-[13px] font-medium', role === r ? 'border-[var(--a-text)] bg-[var(--a-text)] text-white' : 'border-[var(--a-border)] text-[var(--a-text)]')}
              >
                {roleLabels[r] ?? r}
              </button>
            ))}
          </div>
        </div>
        {role === 'sto_admin' && (
          <div>
            <label className={label}>Филиал</label>
            <select value={shopId} disabled={!canChangeShop} onChange={(e) => setShopId(e.target.value)} className="h-10 w-full rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-3 text-sm disabled:bg-[#FAFAFB]">
              {shops.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        )}
        <p className="text-xs text-[var(--a-text-muted)]">Пароль здесь не задаётся — для этого есть «Сбросить пароль»: пользователь получит письмо и задаст новый сам.</p>
        <div className="flex justify-end gap-2">
          <AButton variant="ghost" onClick={onClose}>Отмена</AButton>
          <AButton variant="primary" loading={busy} onClick={save}>Сохранить</AButton>
        </div>
      </div>
    </AModal>
  )
}

function UserHistoryModal({ user, onClose }: { user: SystemUser; onClose: () => void }) {
  const { data, loading } = useAsync(() => deskApi.getHistory(null, 100, user.id), [user.id])
  return (
    <AModal open onClose={onClose} title={`История: ${user.fullName}`} width={560}>
      {loading ? (
        <p className="text-sm text-[var(--a-text-muted)]">Загрузка…</p>
      ) : !data?.length ? (
        <p className="text-sm text-[var(--a-text-muted)]">Изменений пока не было.</p>
      ) : (
        <ul className="divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)]">
          {data.map((e, i) => (
            <li key={i} className="px-3 py-2 text-sm">
              <div className="text-xs text-[var(--a-text-muted)]">
                {new Date(e.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </div>
              <b>{e.actor ?? 'Система'}</b> · {e.message}
            </li>
          ))}
        </ul>
      )}
    </AModal>
  )
}

function deviceOf(ua?: string) {
  if (!ua) return 'неизвестно'
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'другое'
  const br = /YaBrowser/.test(ua) ? 'Яндекс Браузер' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl/.test(ua) ? 'curl' : 'браузер'
  return `${br}, ${os}`
}
const METHOD: Record<string, string> = { password: 'пароль', invite: 'по приглашению', reset: 'после сброса пароля' }

function LoginsModal({ user, onClose }: { user: SystemUser; onClose: () => void }) {
  const { data, loading } = useAsync(() => usersApi.getLogins(user.id), [user.id])
  return (
    <AModal open onClose={onClose} title={`Входы: ${user.fullName}`} width={560}>
      {loading ? (
        <p className="text-sm text-[var(--a-text-muted)]">Загрузка…</p>
      ) : !data?.length ? (
        <p className="text-sm text-[var(--a-text-muted)]">Входов ещё не было (журнал ведётся с 23.09.2026).</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-[var(--a-text-muted)]">
              <th className="py-1.5">Когда</th>
              <th className="py-1.5">Как</th>
              <th className="py-1.5">IP</th>
              <th className="py-1.5">Устройство</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--a-border-light)]">
            {data.map((l, i) => (
              <tr key={i}>
                <td className="py-1.5 whitespace-nowrap">{new Date(l.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                <td className="py-1.5 text-[var(--a-text-secondary)]">{METHOD[l.method] ?? l.method}</td>
                <td className="py-1.5 font-mono text-xs">{l.ip ?? '—'}</td>
                <td className="py-1.5 text-[var(--a-text-secondary)]" title={l.userAgent}>{deviceOf(l.userAgent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AModal>
  )
}

// Permissions on top of the role: ticked = allowed. Differences from the role are stored as
// grant/revoke, so the role's defaults can evolve without touching everyone's settings.
function PermissionsModal({
  user,
  catalog,
  defaults,
  onClose,
  onSaved,
}: {
  user: SystemUser
  catalog: Record<string, string>
  defaults: string[]
  onClose: () => void
  onSaved: () => void
}) {
  const pushToast = useToastStore((s) => s.push)
  const [effective, setEffective] = useState<Set<string>>(new Set(user.permissions))
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      const grant = [...effective].filter((p) => !defaults.includes(p))
      const revoke = defaults.filter((p) => !effective.has(p))
      await usersApi.setPermissions(user.id, { grant, revoke })
      pushToast('Права сохранены', 'success')
      onSaved()
    } catch {
      pushToast('Не удалось сохранить права', 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <AModal open onClose={onClose} title={`Права: ${user.fullName}`} width={560}>
      <p className="-mt-2 mb-3 text-sm text-[var(--a-text-secondary)]">
        Роль «{user.roleLabel}» задаёт права по умолчанию. Отличия от роли помечены.
      </p>
      <div className="divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)]">
        {Object.entries(catalog).map(([key, label]) => {
          const on = effective.has(key)
          const differs = on !== defaults.includes(key)
          return (
            <label key={key} className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-[#FAFAFB]">
              <input
                type="checkbox"
                checked={on}
                onChange={() =>
                  setEffective((s) => {
                    const n = new Set(s)
                    if (n.has(key)) n.delete(key)
                    else n.add(key)
                    return n
                  })
                }
                className="h-4 w-4 accent-[var(--a-accent)]"
              />
              <span className="flex-1">{label}</span>
              {differs && <span className={cn('rounded px-1.5 text-[11px] font-semibold', on ? 'bg-[#E8F7ED] text-[#1E7A45]' : 'bg-[#FDECEC] text-[#B42328]')}>{on ? 'добавлено' : 'запрещено'}</span>}
            </label>
          )
        })}
      </div>
      <div className="mt-4 flex justify-between gap-2">
        <AButton variant="ghost" onClick={() => setEffective(new Set(defaults))}>Как у роли</AButton>
        <div className="flex gap-2">
          <AButton variant="ghost" onClick={onClose}>Отмена</AButton>
          <AButton variant="primary" loading={busy} onClick={save}>Сохранить</AButton>
        </div>
      </div>
    </AModal>
  )
}
