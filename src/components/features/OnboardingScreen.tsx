import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Icon } from '../ui/Icon'
import { updateProfile, AuthError } from '../../api/auth'
import { useAuthStore } from '../../store/useAuthStore'
import { normalizeRuPhone } from '../../utils/format'

const REFERRAL_OPTIONS = [
  { value: 'search', label: 'Поиск в интернете (Google, Яндекс)' },
  { value: 'social', label: 'Соцсети' },
  { value: 'friends', label: 'Рекомендация друзей, знакомых' },
  { value: 'ads', label: 'Реклама, вывеска' },
  { value: 'returning', label: 'Уже был клиентом магазина/сервиса' },
  { value: 'other', label: 'Другое' },
]

export function OnboardingScreen() {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [referralSource, setReferralSource] = useState('')
  const [marketingConsent, setMarketingConsent] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function finish(completeOnboarding: boolean, patch: { name?: string; phone?: string; referralSource?: string }) {
    setLoading(true)
    setError(null)
    try {
      const updated = await updateProfile({ ...patch, completeOnboarding, marketingConsent })
      setUser(updated)
      navigate('/auto/select')
    } catch (err) {
      setError(
        err instanceof AuthError && err.code === 'invalid_phone'
          ? 'Проверьте номер телефона — похоже, не хватает цифры'
          : 'Не удалось сохранить. Попробуйте ещё раз',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm py-16">
      <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-success">
        <Icon name="checkCircle" size={24} />
      </div>
      <h1 className="text-2xl font-bold text-graphite-950">Расскажите о себе</h1>
      <p className="mt-2 text-sm text-graphite-500">Это займёт полминуты — поможет нам быстрее подбирать нужное именно вам.</p>

      <div className="mt-6 space-y-4">
        <Input label="Email" value={user?.email ?? ''} disabled />
        <Input label="Имя" value={name} onChange={(e) => setName(e.target.value)} placeholder="Александр" />
        <Input label="Телефон" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 (900) 000-00-00" />
        <Select
          label="Откуда вы о нас узнали?"
          placeholder="Выберите вариант"
          options={REFERRAL_OPTIONS}
          value={referralSource}
          onChange={(e) => setReferralSource(e.target.value)}
        />

        <label className="flex items-start gap-2.5 text-sm text-graphite-700">
          <input
            type="checkbox"
            checked={marketingConsent}
            onChange={(e) => setMarketingConsent(e.target.checked)}
            className="mt-0.5"
          />
          Согласен(-на) получать новости, акции и уведомления от Спорт-авто — отключить можно в любой момент в настройках
        </label>

        {error && <p className="text-sm text-danger">{error}</p>}

        <Button
          fullWidth
          size="lg"
          loading={loading}
          disabled={!name.trim() || !normalizeRuPhone(phone) || !referralSource}
          onClick={() => finish(true, { name: name.trim(), phone: phone.trim(), referralSource })}
        >
          Продолжить — добавить автомобиль
        </Button>
      </div>
    </div>
  )
}
