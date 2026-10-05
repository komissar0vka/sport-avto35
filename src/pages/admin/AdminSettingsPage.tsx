import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../../components/ui/Icon'
import { ACard, ACardHeader, AButton, AInput, ASwitch } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import type { AdminShop, AdminSiteSettings } from '../../api/admin'
import * as adminPushApi from '../../api/adminPush'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useToastStore } from '../../store/useToastStore'

const IS_STO_HOST = typeof window !== 'undefined' && window.location.hostname.startsWith('sto.')

function HubCard({ icon, title, links }: { icon: IconName; title: string; links: { to: string; label: string }[] }) {
  return (
    <ACard className="p-6">
      <ACardHeader icon={icon} title={title} />
      <div className="mt-4 space-y-2.5">
        {links.map((l) => (
          <Link key={l.to} to={l.to} className="block text-sm text-[var(--a-text-secondary)] hover:text-[var(--a-text)]">
            {l.label}
          </Link>
        ))}
      </div>
    </ACard>
  )
}

function SettingsHub() {
  const admin = useAdminAuthStore((s) => s.admin)

  // The sto. vhost is a separate, minimal app (StoLayout) with its own route set (no /admin
  // prefix) — sto_admin gets a matching hub with relative links; other roles have nothing to link to there.
  if (IS_STO_HOST) {
    if (admin?.role !== 'admin' && admin?.role !== 'sto_admin') return null
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <HubCard
          icon="calendar"
          title="Настройки записи"
          links={[
            { to: '/', label: 'Календарь записей' },
            { to: '/employees', label: 'Сотрудники' },
          ]}
        />
      </div>
    )
  }

  if (admin?.role === 'admin') {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <HubCard
          icon="calendar"
          title="Настройки записи"
          links={[
            { to: '/admin/bookings', label: 'Календарь записей' },
            { to: '/admin/employees', label: 'Сотрудники' },
          ]}
        />
        <HubCard
          icon="bag"
          title="Каталог и контент"
          links={[
            { to: '/admin/products', label: 'Товары' },
            { to: '/admin/orders', label: 'Заказы' },
            { to: '/admin/content', label: 'Блог и акции' },
          ]}
        />
        <HubCard icon="bell" title="Продвижение" links={[{ to: '/admin/push', label: 'Push-уведомления' }]} />
      </div>
    )
  }

  if (admin?.role === 'sto_admin') {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <HubCard
          icon="calendar"
          title="Настройки записи"
          links={[
            { to: '/admin/bookings', label: 'Календарь записей' },
            { to: '/admin/employees', label: 'Сотрудники' },
          ]}
        />
      </div>
    )
  }

  return null
}

function ProfileSection() {
  const { admin, setAdmin } = useAdminAuthStore()
  const [fullName, setFullName] = useState(admin?.fullName ?? '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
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
    adminPushApi.getAdminPushSubscriptionStatus().then(setPushSubscribed)
  }, [])

  async function togglePush() {
    setPushBusy(true)
    try {
      if (pushSubscribed) {
        await adminPushApi.unsubscribeFromAdminPush()
        setPushSubscribed(false)
      } else {
        const ok = await adminPushApi.subscribeToAdminPush()
        setPushSubscribed(ok)
        if (!ok) setMessage({ kind: 'error', text: 'Не удалось включить уведомления — проверьте разрешения браузера' })
      }
    } finally {
      setPushBusy(false)
    }
  }

  async function save() {
    setSaving(true)
    setMessage(null)
    try {
      const patch: { fullName?: string; currentPassword?: string; newPassword?: string } = { fullName }
      if (newPassword) {
        patch.currentPassword = currentPassword
        patch.newPassword = newPassword
      }
      const updated = await adminApi.updateMe(patch)
      setAdmin(updated)
      setCurrentPassword('')
      setNewPassword('')
      setMessage({ kind: 'ok', text: 'Сохранено' })
    } catch {
      setMessage({ kind: 'error', text: 'Не удалось сохранить — проверьте текущий пароль' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <ACard className="p-7">
      <ACardHeader icon="user" title="Мой профиль" />
      <div className="mt-5 space-y-3.5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--a-text-secondary)]">Логин</label>
          <p className="text-sm text-[var(--a-text)]">{admin?.username}</p>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--a-text-secondary)]">Имя</label>
          <AInput value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        {pushSupported && (
          <div className="flex items-center justify-between rounded-xl border border-[var(--a-border)] p-3.5">
            <div>
              <p className="text-sm font-medium text-[var(--a-text)]">Push-уведомления о сообщениях</p>
              <p className="text-xs text-[var(--a-text-muted)]">Присылать уведомление, когда клиент пишет в чат по записи</p>
            </div>
            <ASwitch checked={pushSubscribed} onChange={togglePush} disabled={pushBusy} />
          </div>
        )}
        <div className="pt-1">
          <label className="mb-1.5 block text-xs font-medium text-[var(--a-text-secondary)]">Сменить пароль (необязательно)</label>
          <AInput
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Текущий пароль"
          />
          <AInput
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Новый пароль (мин. 8 символов)"
            className="mt-2"
          />
        </div>
        {message && <p className={message.kind === 'ok' ? 'text-sm text-[var(--a-success)]' : 'text-sm text-[var(--a-danger)]'}>{message.text}</p>}
        <AButton variant="primary" loading={saving} onClick={save}>Сохранить</AButton>
      </div>
    </ACard>
  )
}

function ShopRow({ shop, onSaved }: { shop: AdminShop; onSaved: (s: AdminShop) => void }) {
  const [form, setForm] = useState(shop)
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    try {
      const updated = await adminApi.updateShop(shop.id, {
        address: form.address,
        city: form.city,
        phone: form.phone,
        hours: form.hours,
        openTime: form.openTime,
        closeTime: form.closeTime,
        slotStepMinutes: form.slotStepMinutes,
      })
      onSaved(updated)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-lg border border-[var(--a-border-light)] p-4">
      <h3 className="text-sm font-semibold text-[var(--a-text)]">{shop.name}</h3>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Адрес</label>
          <AInput value={form.address ?? ''} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Город</label>
          <AInput value={form.city ?? ''} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Открытие</label>
          <AInput type="time" value={form.openTime} onChange={(e) => setForm((f) => ({ ...f, openTime: e.target.value }))} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Закрытие</label>
          <AInput type="time" value={form.closeTime} onChange={(e) => setForm((f) => ({ ...f, closeTime: e.target.value }))} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Шаг записи, мин</label>
          <AInput
            type="number"
            min={15}
            step={5}
            value={form.slotStepMinutes}
            onChange={(e) => setForm((f) => ({ ...f, slotStepMinutes: Number(e.target.value) }))}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Телефон</label>
          <AInput value={form.phone ?? ''} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
        </div>
      </div>
      <div className="mt-3">
        <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Часы работы (текст на сайте)</label>
        <AInput value={form.hours ?? ''} onChange={(e) => setForm((f) => ({ ...f, hours: e.target.value }))} />
      </div>
      <div className="mt-3 flex justify-end">
        <AButton variant="primary" loading={saving} onClick={save}>Сохранить</AButton>
      </div>
    </div>
  )
}

function ShopsSection() {
  const { data: shops, loading, reload } = useAsync(() => adminApi.getShops(), [])
  const [rows, setRows] = useState<AdminShop[] | null>(null)

  useEffect(() => {
    if (shops) setRows(shops)
  }, [shops])

  return (
    <ACard className="p-7">
      <ACardHeader icon="building" title="Мой филиал" />
      <p className="mt-1.5 text-[13px] text-[var(--a-text-secondary)]">Часы работы и шаг записи используются при расчёте доступных слотов для онлайн-записи.</p>
      <div className="mt-4 space-y-3">
        {loading ? (
          <p className="text-[var(--a-text-muted)]">Загрузка…</p>
        ) : (
          rows?.map((s) => (
            <ShopRow
              key={s.id}
              shop={s}
              onSaved={(updated) => {
                setRows((prev) => prev?.map((r) => (r.id === updated.id ? updated : r)) ?? null)
                reload()
              }}
            />
          ))
        )}
      </div>
    </ACard>
  )
}

const ONEC_STATUS_LABEL: Record<string, string> = { success: 'Успешно', error: 'Ошибка', running: 'Выполняется…' }

function formatDateTime(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function OnecSyncSection() {
  const pushToast = useToastStore((s) => s.push)
  const { data, loading, reload } = useAsync(() => adminApi.getOnecSyncStatus(), [])
  const [running, setRunning] = useState(false)
  const run = data?.lastRun

  async function trigger() {
    setRunning(true)
    try {
      await adminApi.runOnecSync()
      pushToast('Синхронизация запущена — обновится в течение нескольких минут')
      setTimeout(reload, 5000)
    } catch {
      pushToast('Не удалось запустить синхронизацию', 'error')
    } finally {
      setRunning(false)
    }
  }

  return (
    <ACard className="p-7">
      <ACardHeader icon="clock" title="Синхронизация с 1С" />
      <p className="mt-1.5 text-[13px] text-[var(--a-text-secondary)]">Цены и остатки обновляются автоматически каждые 15 минут.</p>
      {loading ? (
        <p className="mt-4 text-[var(--a-text-muted)]">Загрузка…</p>
      ) : !run ? (
        <p className="mt-4 text-[var(--a-text-muted)]">Синхронизаций ещё не было.</p>
      ) : (
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-[var(--a-text-secondary)]">Последняя синхронизация</dt>
            <dd className="font-medium text-[var(--a-text)]">{formatDateTime(run.startedAt)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[var(--a-text-secondary)]">Статус</dt>
            <dd className={run.status === 'error' ? 'font-medium text-red-600' : run.status === 'success' ? 'font-medium text-green-600' : 'font-medium text-[var(--a-text)]'}>
              {ONEC_STATUS_LABEL[run.status] ?? run.status}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[var(--a-text-secondary)]">Обработано</dt>
            <dd className="text-[var(--a-text)]">{run.productsProcessed ?? '—'} товаров</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[var(--a-text-secondary)]">Ошибок</dt>
            <dd className={run.errorsCount > 0 ? 'text-red-600' : 'text-[var(--a-text)]'}>{run.errorsCount}</dd>
          </div>
          {run.errorMessage && <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-700">{run.errorMessage}</p>}
        </dl>
      )}
      <AButton variant="outline" className="mt-4" loading={running} onClick={trigger}>
        Запустить сейчас
      </AButton>
    </ACard>
  )
}

function SiteSettingsSection() {
  const { data, loading } = useAsync(() => adminApi.getSiteSettings(), [])
  const [form, setForm] = useState<AdminSiteSettings | null>(null)
  const [yookassaSecretInput, setYookassaSecretInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (data) setForm(data)
  }, [data])

  async function save() {
    if (!form) return
    setSaving(true)
    setMessage(null)
    try {
      const { yookassaSecretConfigured: _yookassaSecretConfigured, ...patch } = form
      const updated = await adminApi.updateSiteSettings({
        ...patch,
        ...(yookassaSecretInput ? { yookassaSecretKey: yookassaSecretInput } : {}),
      })
      setForm(updated)
      setYookassaSecretInput('')
      setMessage('Сохранено')
    } finally {
      setSaving(false)
    }
  }

  if (loading || !form) return null

  return (
    <ACard className="p-7">
      <ACardHeader icon="settings" title="Системные настройки" />
      <p className="mt-1.5 text-[13px] text-[var(--a-text-secondary)]">Контакты и соцсети, которые видят посетители сайта (например, в подвале страницы).</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Название компании</label>
          <AInput value={form.companyName} onChange={(e) => setForm((f) => f && { ...f, companyName: e.target.value })} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Телефон</label>
          <AInput value={form.phone} onChange={(e) => setForm((f) => f && { ...f, phone: e.target.value })} />
        </div>
        <div className="col-span-2">
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Email</label>
          <AInput value={form.email ?? ''} onChange={(e) => setForm((f) => f && { ...f, email: e.target.value })} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">VK</label>
          <AInput value={form.vkUrl ?? ''} onChange={(e) => setForm((f) => f && { ...f, vkUrl: e.target.value })} placeholder="https://vk.com/..." />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Telegram</label>
          <AInput value={form.telegramUrl ?? ''} onChange={(e) => setForm((f) => f && { ...f, telegramUrl: e.target.value })} placeholder="https://t.me/..." />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">WhatsApp</label>
          <AInput value={form.whatsappUrl ?? ''} onChange={(e) => setForm((f) => f && { ...f, whatsappUrl: e.target.value })} placeholder="https://wa.me/..." />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">MAX</label>
          <AInput value={form.maxUrl ?? ''} onChange={(e) => setForm((f) => f && { ...f, maxUrl: e.target.value })} placeholder="https://max.ru/..." />
        </div>
      </div>

      <h3 className="mt-7 text-sm font-semibold text-[var(--a-text)]">Email-уведомления</h3>
      <p className="mt-1 text-[13px] text-[var(--a-text-secondary)]">Автоматические письма клиентам при оформлении заказа или записи на сервис.</p>
      <div className="mt-3 space-y-2.5">
        <label className="flex items-center gap-2.5 text-sm text-[var(--a-text)]">
          <ASwitch checked={form.notifyOrderEmail} onChange={(v) => setForm((f) => f && { ...f, notifyOrderEmail: v })} />
          Отправлять письмо при оформлении заказа
        </label>
        <label className="flex items-center gap-2.5 text-sm text-[var(--a-text)]">
          <ASwitch checked={form.notifyBookingEmail} onChange={(v) => setForm((f) => f && { ...f, notifyBookingEmail: v })} />
          Отправлять письмо при записи на сервис
        </label>
      </div>

      <h3 className="mt-7 text-sm font-semibold text-[var(--a-text)]">Онлайн-оплата (ЮKassa)</h3>
      <p className="mt-1 text-[13px] text-[var(--a-text-secondary)]">
        Пока не подключена — оформление заказа работает без онлайн-оплаты (оплата на месте/наличными). Поля ниже
        нужны, чтобы сохранить реквизиты заранее, когда появится магазин в ЮKassa; сам приём платежей включится
        отдельно после доработки оформления заказа.
      </p>
      <div className="mt-3 space-y-2.5">
        <label className="flex items-center gap-2.5 text-sm text-[var(--a-text)]">
          <ASwitch checked={form.yookassaEnabled} onChange={(v) => setForm((f) => f && { ...f, yookassaEnabled: v })} />
          Онлайн-оплата включена
        </label>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">shopId</label>
          <AInput
            value={form.yookassaShopId ?? ''}
            onChange={(e) => setForm((f) => f && { ...f, yookassaShopId: e.target.value })}
            placeholder="Идентификатор магазина из личного кабинета ЮKassa"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--a-text-muted)]">Секретный ключ</label>
          <AInput
            type="password"
            value={yookassaSecretInput}
            onChange={(e) => setYookassaSecretInput(e.target.value)}
            placeholder={form.yookassaSecretConfigured ? 'Сохранён — введите новый, чтобы заменить' : 'Не задан'}
          />
        </div>
      </div>

      {message && <p className="mt-3 text-sm text-[var(--a-success)]">{message}</p>}
      <AButton variant="primary" className="mt-4" loading={saving} onClick={save}>Сохранить</AButton>
    </ACard>
  )
}

export default function AdminSettingsPage() {
  const admin = useAdminAuthStore((s) => s.admin)
  const canManageShops = admin?.role === 'admin' || admin?.role === 'sto_admin'
  // Company-wide branding + ЮKassa payment credentials are about the main storefront/checkout —
  // meaningless (and, for a payment gateway secret, actively risky to expose) inside the sto.
  // scheduling app, which has no e-commerce concept at all. Keep it on the main admin panel only.
  const canManageSite = admin?.role === 'admin' && !IS_STO_HOST

  return (
    <div className="admin-scope">
      <div className="mb-6 flex items-center gap-2">
        <h1 className="text-2xl font-medium text-[var(--a-text)]">Настройки</h1>
        <Icon name="star" size={18} className="text-[var(--a-text-muted)]" />
      </div>

      <div className="mb-6">
        <SettingsHub />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.7fr)]">
        <div className="space-y-6">
          {canManageShops && <ShopsSection />}
          {canManageSite && <SiteSettingsSection />}
          {canManageSite && <OnecSyncSection />}
        </div>
        <div className="space-y-6">
          <ProfileSection />
        </div>
      </div>
    </div>
  )
}
