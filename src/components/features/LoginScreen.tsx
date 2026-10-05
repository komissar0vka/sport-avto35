import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Icon } from '../ui/Icon'
import { requestCode, verifyCode, AuthError } from '../../api/auth'
import { useAuthStore } from '../../store/useAuthStore'

const ERROR_MESSAGES: Record<string, string> = {
  invalid_email: 'Введите корректный email',
  consent_required: 'Нужно согласие на обработку персональных данных',
  too_many_requests: 'Слишком много попыток. Подождите немного и повторите',
  resend_cooldown: 'Код уже отправлен — подождите немного перед повторной отправкой',
  code_expired: 'Код истёк. Запросите новый',
  too_many_attempts: 'Слишком много неверных попыток. Запросите новый код',
  invalid_code: 'Неверный код',
  email_send_failed: 'Не удалось отправить письмо. Попробуйте позже',
  network_error: 'Проблема с сетью. Попробуйте ещё раз',
}

export function LoginScreen({ title = 'Войти в личный кабинет' }: { title?: string }) {
  const setUser = useAuthStore((s) => s.setUser)
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState('')
  const [consent, setConsent] = useState(false)
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const codeInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => clearInterval(t)
  }, [cooldown])

  useEffect(() => {
    if (step === 'code') codeInputRef.current?.focus()
  }, [step])

  async function handleRequestCode() {
    setError(null)
    if (!consent) {
      setError(ERROR_MESSAGES.consent_required)
      return
    }
    setLoading(true)
    try {
      await requestCode(email.trim(), consent)
      setStep('code')
      setCooldown(45)
    } catch (err) {
      setError(err instanceof AuthError ? (ERROR_MESSAGES[err.code] ?? err.code) : 'Ошибка')
    } finally {
      setLoading(false)
    }
  }

  async function handleVerifyCode() {
    setError(null)
    setLoading(true)
    try {
      const user = await verifyCode(email.trim(), code.trim())
      setUser(user)
    } catch (err) {
      setError(err instanceof AuthError ? (ERROR_MESSAGES[err.code] ?? err.code) : 'Ошибка')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm py-16">
      <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-full bg-graphite-950 text-white">
        <Icon name="user" size={22} />
      </div>
      <h1 className="text-2xl font-bold text-graphite-950">{title}</h1>
      <p className="mt-2 text-sm text-graphite-500">
        {step === 'email' ? 'Введите email — мы пришлём код для входа.' : `Код отправлен на ${email}`}
      </p>

      <div className="mt-6 space-y-4">
        {step === 'email' ? (
          <>
            <Input
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              onKeyDown={(e) => e.key === 'Enter' && handleRequestCode()}
            />
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-graphite-600">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-graphite-300 accent-accent"
              />
              <span>
                Я согласен на обработку персональных данных в соответствии с{' '}
                <Link to="/privacy" target="_blank" className="underline hover:text-accent">
                  политикой конфиденциальности
                </Link>
              </span>
            </label>
            {error && <p className="text-sm text-danger">{error}</p>}
            <Button fullWidth size="lg" loading={loading} disabled={!email.trim()} onClick={handleRequestCode}>
              Получить код
            </Button>
          </>
        ) : (
          <>
            <Input
              ref={codeInputRef}
              label="Код из письма"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="text-center text-2xl font-bold tracking-[0.5em]"
              onKeyDown={(e) => e.key === 'Enter' && handleVerifyCode()}
            />
            {error && <p className="text-sm text-danger">{error}</p>}
            <Button fullWidth size="lg" loading={loading} disabled={code.length !== 6} onClick={handleVerifyCode}>
              Подтвердить
            </Button>
            <div className="flex items-center justify-between text-sm">
              <button
                onClick={() => {
                  setStep('email')
                  setCode('')
                  setError(null)
                }}
                className="text-graphite-500 hover:text-graphite-950"
              >
                ← Изменить email
              </button>
              <button
                onClick={handleRequestCode}
                disabled={cooldown > 0 || loading}
                className="font-medium text-accent hover:text-accent-dark disabled:text-graphite-300"
              >
                {cooldown > 0 ? `Повторить через ${cooldown}с` : 'Отправить код ещё раз'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
