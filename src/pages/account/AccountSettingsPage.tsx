import { useEffect, useState } from 'react'
import { AccountLayout } from '../../components/layout/AccountLayout'
import { Button } from '../../components/ui/Button'
import * as authApi from '../../api/auth'
import { AuthError } from '../../api/auth'
import * as pushApi from '../../api/push'
import { useAuthStore } from '../../store/useAuthStore'
import { normalizeRuPhone } from '../../utils/format'

export default function AccountSettingsPage() {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [manualCardNumber, setManualCardNumber] = useState(user?.manualCardNumber ?? '')
  const [marketingConsent, setMarketingConsent] = useState(user?.marketingConsent ?? false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [pushSubscribed, setPushSubscribed] = useState(false)
  const [pushSupported, setPushSupported] = useState(true)
  const [pushBusy, setPushBusy] = useState(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushSupported(false)
      return
    }
    pushApi.getPushSubscriptionStatus().then(setPushSubscribed)
  }, [])

  async function togglePush() {
    setPushBusy(true)
    try {
      if (pushSubscribed) {
        await pushApi.unsubscribeFromPush()
        setPushSubscribed(false)
      } else {
        const ok = await pushApi.subscribeToPush()
        setPushSubscribed(ok)
        if (!ok) setMessage({ kind: 'error', text: 'Не удалось включить уведомления — проверьте разрешения браузера' })
      }
    } finally {
      setPushBusy(false)
    }
  }

  async function save() {
    if (phone.trim() && !normalizeRuPhone(phone)) {
      setMessage({ kind: 'error', text: 'Проверьте номер телефона — похоже, не хватает цифры (нужно 10 цифр после +7)' })
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      const updated = await authApi.updateProfile({ name, phone, marketingConsent, manualCardNumber })
      setUser(updated)
      setPhone(updated.phone ?? '')
      setMessage({ kind: 'ok', text: 'Сохранено' })
    } catch (err) {
      const text = err instanceof AuthError && err.code === 'invalid_phone' ? 'Проверьте номер телефона' : 'Не удалось сохранить'
      setMessage({ kind: 'error', text })
    } finally {
      setSaving(false)
    }
  }

  return (
    <AccountLayout>
      <h2 className="text-xl font-bold text-graphite-950">Настройки</h2>

      <div className="mt-6 max-w-sm space-y-4">
        <div>
          <label className="text-xs font-medium text-graphite-500">Email</label>
          <p className="mt-1 text-[15px] text-graphite-950">{user?.email}</p>
        </div>
        <div>
          <label className="text-xs font-medium text-graphite-500">Имя</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-graphite-500">Телефон</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+7 900 000-00-00"
            className="mt-1 h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-graphite-500">Номер карты магазина (если есть)</label>
          <input
            value={manualCardNumber}
            onChange={(e) => setManualCardNumber(e.target.value)}
            placeholder="Например, 010074376"
            className="mt-1 h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
          />
          <p className="mt-1 text-xs text-graphite-400">
            Обычно определяется по телефону автоматически. Укажите вручную, если баланс на странице «Бонусы» не совпадает с реальным.
          </p>
        </div>
        <label className="flex items-start gap-2.5 text-sm text-graphite-700">
          <input
            type="checkbox"
            checked={marketingConsent}
            onChange={(e) => setMarketingConsent(e.target.checked)}
            className="mt-0.5"
          />
          Согласен(-на) получать новости и акции по email
        </label>

        {pushSupported && (
          <div className="flex items-center justify-between rounded-xl border border-graphite-200 p-3.5">
            <div>
              <p className="text-sm font-medium text-graphite-950">Push-уведомления</p>
              <p className="text-xs text-graphite-500">Акции и новости прямо на телефон/компьютер</p>
            </div>
            <Button size="sm" variant={pushSubscribed ? 'outline' : 'primary'} loading={pushBusy} onClick={togglePush}>
              {pushSubscribed ? 'Отключить' : 'Включить'}
            </Button>
          </div>
        )}

        {message && <p className={message.kind === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}>{message.text}</p>}
        <Button loading={saving} onClick={save}>Сохранить</Button>
      </div>
    </AccountLayout>
  )
}
