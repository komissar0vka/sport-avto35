import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { http } from '../../api/client'
import * as usersApi from '../../api/users'
import { AButton, AInput } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import type { AdminInfo } from '../../api/admin'
import { BASE } from './shared'

// sto.komissarovka.ru/invite/:token — the invited person creates their own password (nobody else
// ever knows it) and lands straight in the workspace. The same link type is used for password
// resets sent from «Пользователи».

const ROLE_LABEL: Record<string, string> = {
  admin: 'Руководитель',
  sto_admin: 'Администратор СТО',
  call_center: 'Колл-центр',
  manager: 'Менеджер',
}

export default function InvitePage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const setAdmin = useAdminAuthStore((s) => s.setAdmin)
  const { data: info, loading, error } = useAsync(() => usersApi.getInviteInfo(token), [token])
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const isReset = info?.kind === 'reset'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (password.length < 8) return setFormError('Пароль — не короче 8 символов')
    if (password !== repeat) return setFormError('Пароли не совпадают')
    if (!isReset && !agree) return setFormError('Нужно принять правила использования')
    setBusy(true)
    try {
      const res = await http<{ ok: boolean; admin: AdminInfo }>(`/api/admin/invite/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      })
      setAdmin(res.admin)
      navigate(BASE, { replace: true })
    } catch {
      setFormError('Ссылка недействительна или устарела. Попросите администратора отправить приглашение повторно.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin-scope flex min-h-screen items-center justify-center bg-[var(--a-bg)] px-4 py-10">
      <div className="w-full max-w-[420px] rounded-2xl border border-[var(--a-border)] bg-[var(--a-surface)] p-7 shadow-sm">
        <div className="mb-5 flex items-center gap-2.5">
          <img src="/img/brand/logo-mark.png" alt="" className="h-9 w-9 rounded-lg object-contain" />
          <span className="text-[13px] font-semibold leading-tight text-[var(--a-text)]">
            Спорт-авто
            <br />
            <span className="font-medium text-[var(--a-text-muted)]">Рабочая система</span>
          </span>
        </div>

        {loading ? (
          <p className="text-sm text-[var(--a-text-muted)]">Проверяем ссылку…</p>
        ) : error || !info ? (
          <>
            <h1 className="text-xl font-semibold text-[var(--a-text)]">Ссылка недействительна</h1>
            <p className="mt-2 text-sm text-[var(--a-text-secondary)]">
              Приглашение устарело (оно действует 24 часа) или уже было использовано. Попросите администратора отправить его повторно.
            </p>
            <AButton className="mt-5 w-full" onClick={() => navigate('/login')}>Перейти ко входу</AButton>
          </>
        ) : (
          <form onSubmit={submit}>
            <h1 className="text-xl font-semibold text-[var(--a-text)]">{isReset ? 'Новый пароль' : 'Создание аккаунта'}</h1>
            <p className="mt-1.5 text-sm text-[var(--a-text-secondary)]">
              {isReset ? (
                <>Задайте новый пароль для {info.fullName ?? info.email}.</>
              ) : (
                <>
                  {info.fullName ? `${info.fullName.split(' ')[0]}, вам` : 'Вам'} предоставлен доступ к рабочей системе Спорт-авто.
                </>
              )}
            </p>
            {!isReset && (
              <div className="mt-3 rounded-lg bg-[#F5F6F8] px-3 py-2 text-sm leading-relaxed">
                <div>
                  Роль: <b>{ROLE_LABEL[info.role] ?? info.role}</b>
                </div>
                <div>
                  Филиал: <b>{info.shopName ?? 'все филиалы'}</b>
                </div>
                <div className="text-[var(--a-text-secondary)]">Вход: {info.email ?? info.username}</div>
              </div>
            )}
            <div className="mt-4 space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--a-text-secondary)]">Новый пароль</label>
                <AInput type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Не короче 8 символов" autoFocus />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--a-text-secondary)]">Повторите пароль</label>
                <AInput type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
              </div>
              {!isReset && (
                <label className="flex items-start gap-2 pt-1 text-sm text-[var(--a-text)]">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--a-accent)]" />
                  <span>
                    Я принимаю правила использования: не передаю свой пароль другим, работаю с данными клиентов только для выполнения своих обязанностей.
                  </span>
                </label>
              )}
            </div>
            {formError && <p className="mt-3 text-sm text-[var(--a-danger)]">{formError}</p>}
            <AButton type="submit" variant="primary" className="mt-5 w-full" loading={busy}>
              {isReset ? 'Сохранить пароль и войти' : 'Создать аккаунт'}
            </AButton>
          </form>
        )}
      </div>
    </div>
  )
}
