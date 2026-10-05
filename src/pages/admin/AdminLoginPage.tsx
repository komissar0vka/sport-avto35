import { ApiError } from '../../api/client'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'

type AdminLoginPageProps = {
  redirectTo?: string
  title?: string
}

export default function AdminLoginPage({ redirectTo = '/admin/bookings', title = 'Админка Спорт-авто' }: AdminLoginPageProps) {
  const login = useAdminAuthStore((s) => s.login)
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await login(username.trim(), password)
      navigate(redirectTo, { replace: true })
    } catch (err) {
      const blocked = err instanceof ApiError && err.status === 403 && (err.body as { error?: string } | undefined)?.error === 'blocked'
      setError(blocked ? 'Доступ заблокирован. Обратитесь к администратору.' : 'Неверный логин или пароль')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-graphite-950 px-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm rounded-2xl bg-white p-8">
        <h1 className="text-xl font-bold text-graphite-950">{title}</h1>
        <div className="mt-6 space-y-3">
          <input
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="E-mail или логин"
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль"
            className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
        </div>
        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        <Button type="submit" fullWidth className="mt-5" loading={loading}>
          Войти
        </Button>
      </form>
    </div>
  )
}
