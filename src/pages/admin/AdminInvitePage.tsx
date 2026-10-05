import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AButton, AInput } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'

export default function AdminInvitePage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const { data: invite, loading, error: loadError } = useAsync(() => adminApi.getInvite(token), [token])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < 8) return setError('Пароль должен быть не короче 8 символов')
    if (password !== confirm) return setError('Пароли не совпадают')
    setSaving(true)
    try {
      await adminApi.acceptInvite(token, password)
      navigate('/admin/login', { replace: true })
    } catch {
      setError('Ссылка недействительна или устарела')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="admin-scope flex min-h-screen items-center justify-center bg-[var(--a-bg)] px-4">
      <div className="w-full max-w-sm rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-8">
        <h1 className="text-xl font-medium text-[var(--a-text)]">Доступ к панели сотрудника</h1>
        {loading ? (
          <p className="mt-4 text-sm text-[var(--a-text-muted)]">Проверяем ссылку…</p>
        ) : loadError || !invite ? (
          <p className="mt-4 text-sm text-[var(--a-danger)]">Ссылка недействительна или уже использована.</p>
        ) : (
          <form onSubmit={onSubmit}>
            <p className="mt-2 text-sm text-[var(--a-text-secondary)]">
              {invite.fullName ?? invite.username}, задайте пароль для входа (логин: {invite.username}).
            </p>
            <div className="mt-5 space-y-3">
              <AInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Новый пароль (мин. 8 символов)" autoFocus />
              <AInput type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Повторите пароль" />
            </div>
            {error && <p className="mt-3 text-sm text-[var(--a-danger)]">{error}</p>}
            <AButton type="submit" variant="primary" className="mt-5 w-full" loading={saving}>
              Сохранить и войти
            </AButton>
          </form>
        )}
      </div>
    </div>
  )
}
