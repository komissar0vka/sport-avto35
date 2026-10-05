import { useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import type { PushAudience } from '../../api/admin'
import { useToastStore } from '../../store/useToastStore'
import { formatDate } from '../../utils/format'

const AUDIENCE_LABEL: Record<PushAudience, string> = {
  all: 'Все подписчики',
  has_card: 'Только с картой магазина',
  consented: 'Только согласившиеся на рассылку',
}

const WEEKDAYS = [
  { value: 1, label: 'Понедельник' },
  { value: 2, label: 'Вторник' },
  { value: 3, label: 'Среда' },
  { value: 4, label: 'Четверг' },
  { value: 5, label: 'Пятница' },
  { value: 6, label: 'Суббота' },
  { value: 0, label: 'Воскресенье' },
]

// Mimics an OS/browser push notification card (app icon + name, title, body, optional big
// image) so the admin can see roughly what recipients will see before sending — the user
// explicitly asked for this ("важно показать предпросмотр").
function NotificationPreview({ title, body, imageUrl }: { title: string; body: string; imageUrl: string }) {
  return (
    <div className="w-full max-w-xs overflow-hidden rounded-2xl border border-graphite-200 bg-white shadow-sm">
      <div className="flex items-start gap-2.5 p-3">
        <img src="/icons/icon-192.png" alt="" className="h-8 w-8 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-graphite-400">Спорт-авто · сейчас</p>
          <p className="mt-0.5 truncate text-sm font-semibold text-graphite-950">{title || 'Заголовок уведомления'}</p>
          <p className="mt-0.5 line-clamp-2 text-sm text-graphite-600">{body || 'Текст уведомления появится здесь'}</p>
        </div>
      </div>
      {imageUrl && (
        <img src={imageUrl} alt="" className="h-32 w-full object-cover" />
      )}
    </div>
  )
}

function CampaignModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const pushToast = useToastStore((s) => s.push)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [uploading, setUploading] = useState(false)
  const [clickUrl, setClickUrl] = useState('')
  const [audience, setAudience] = useState<PushAudience>('all')
  const [scheduleType, setScheduleType] = useState<'now' | 'weekly'>('now')
  const [weekday, setWeekday] = useState(1)
  const [sendTime, setSendTime] = useState('10:00')
  const [saving, setSaving] = useState(false)

  const canSubmit = title.trim() && body.trim()

  async function pickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const url = await adminApi.uploadImage(file)
      setImageUrl(url)
    } catch {
      pushToast('Не удалось загрузить картинку')
    } finally {
      setUploading(false)
    }
  }

  async function submit() {
    setSaving(true)
    try {
      await adminApi.createPushCampaign({
        title: title.trim(),
        body: body.trim(),
        imageUrl: imageUrl || undefined,
        clickUrl: clickUrl.trim() || undefined,
        audience,
        scheduleType,
        weekday: scheduleType === 'weekly' ? weekday : undefined,
        sendTime: scheduleType === 'weekly' ? sendTime : undefined,
      })
      pushToast(scheduleType === 'now' ? 'Отправлено' : 'Запланировано')
      onCreated()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="grid w-full max-w-3xl gap-6 rounded-2xl bg-white p-6 lg:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-graphite-950">Новое уведомление</h3>
            <button onClick={onClose} className="rounded-full p-1.5 text-graphite-400 hover:bg-graphite-100">
              <Icon name="close" size={18} />
            </button>
          </div>

          <div className="mt-5 max-h-[65vh] space-y-3 overflow-y-auto pr-1">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Заголовок"
              className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-[15px] outline-none focus:border-graphite-950"
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Текст уведомления"
              rows={3}
              className="w-full rounded-xl border border-graphite-200 px-4 py-2.5 text-[15px] outline-none focus:border-graphite-950"
            />

            <div>
              <label className="text-xs font-medium text-graphite-500">Картинка (необязательно)</label>
              <div className="mt-1 flex items-center gap-3">
                <input ref={fileInputRef} type="file" accept="image/*" onChange={pickImage} className="hidden" />
                <Button type="button" variant="outline" size="sm" loading={uploading} onClick={() => fileInputRef.current?.click()}>
                  {imageUrl ? 'Заменить' : 'Загрузить'}
                </Button>
                {imageUrl && (
                  <button type="button" onClick={() => setImageUrl('')} className="text-xs text-graphite-400 hover:text-danger">
                    Убрать
                  </button>
                )}
              </div>
            </div>

            <input
              value={clickUrl}
              onChange={(e) => setClickUrl(e.target.value)}
              placeholder="Куда вести по клику, напр. /offers"
              className="h-11 w-full rounded-xl border border-graphite-200 px-4 text-sm outline-none focus:border-graphite-950"
            />

            <div>
              <label className="text-xs font-medium text-graphite-500">Кому отправлять</label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as PushAudience)}
                className="mt-1 h-11 w-full rounded-xl border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
              >
                {(Object.keys(AUDIENCE_LABEL) as PushAudience[]).map((a) => (
                  <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-graphite-500">Когда</label>
              <div className="mt-1 flex gap-2">
                <button
                  type="button"
                  onClick={() => setScheduleType('now')}
                  className={`h-10 flex-1 rounded-xl border text-sm font-medium ${scheduleType === 'now' ? 'border-graphite-950 bg-graphite-950 text-white' : 'border-graphite-200 text-graphite-600'}`}
                >
                  Отправить сейчас
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleType('weekly')}
                  className={`h-10 flex-1 rounded-xl border text-sm font-medium ${scheduleType === 'weekly' ? 'border-graphite-950 bg-graphite-950 text-white' : 'border-graphite-200 text-graphite-600'}`}
                >
                  Каждую неделю
                </button>
              </div>
            </div>

            {scheduleType === 'weekly' && (
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={weekday}
                  onChange={(e) => setWeekday(Number(e.target.value))}
                  className="h-11 rounded-xl border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
                >
                  {WEEKDAYS.map((w) => (
                    <option key={w.value} value={w.value}>{w.label}</option>
                  ))}
                </select>
                <input
                  type="time"
                  value={sendTime}
                  onChange={(e) => setSendTime(e.target.value)}
                  className="h-11 rounded-xl border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
                />
              </div>
            )}
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Отмена</Button>
            <Button disabled={!canSubmit} loading={saving} onClick={submit}>
              {scheduleType === 'now' ? 'Отправить' : 'Запланировать'}
            </Button>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 lg:w-72">
          <p className="self-start text-xs font-medium text-graphite-500">Предпросмотр</p>
          <NotificationPreview title={title} body={body} imageUrl={imageUrl} />
        </div>
      </div>
    </div>
  )
}

export default function AdminPushPage() {
  const { data: counts } = useAsync(() => adminApi.getPushSubscriberCounts(), [])
  const { data: campaigns, reload } = useAsync(() => adminApi.getPushCampaigns(), [])
  const pushToast = useToastStore((s) => s.push)
  const [showModal, setShowModal] = useState(false)

  async function toggleActive(id: string, active: boolean) {
    await adminApi.setPushCampaignActive(id, active)
    reload()
  }

  async function remove(id: string) {
    if (!confirm('Удалить уведомление?')) return
    await adminApi.deletePushCampaign(id)
    pushToast('Удалено')
    reload()
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-graphite-950">Push-уведомления</h1>
        <Button icon={<Icon name="plus" size={15} />} onClick={() => setShowModal(true)}>
          Добавить
        </Button>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 sm:max-w-lg">
        <div className="rounded-xl border border-graphite-100 p-3 text-center">
          <p className="text-xl font-bold text-graphite-950">{counts?.all ?? '—'}</p>
          <p className="text-xs text-graphite-500">Все подписчики</p>
        </div>
        <div className="rounded-xl border border-graphite-100 p-3 text-center">
          <p className="text-xl font-bold text-graphite-950">{counts?.hasCard ?? '—'}</p>
          <p className="text-xs text-graphite-500">С картой</p>
        </div>
        <div className="rounded-xl border border-graphite-100 p-3 text-center">
          <p className="text-xl font-bold text-graphite-950">{counts?.consented ?? '—'}</p>
          <p className="text-xs text-graphite-500">Согласились на рассылку</p>
        </div>
      </div>

      <div className="mt-6 space-y-2">
        {campaigns?.length === 0 && <p className="text-graphite-400">Пока ничего не отправлено.</p>}
        {campaigns?.map((c) => (
          <div key={c.id} className="flex items-start gap-3 rounded-xl border border-graphite-100 p-4">
            {c.imageUrl && <img src={c.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-graphite-950">{c.title}</p>
              <p className="mt-0.5 line-clamp-2 text-sm text-graphite-500">{c.body}</p>
              <p className="mt-1.5 text-xs text-graphite-400">
                {AUDIENCE_LABEL[c.audience]}
                {c.scheduleType === 'weekly' ? ` · каждую ${c.weekdayLabel?.toLowerCase()} в ${c.sendTime}` : ' · разово'}
                {c.lastSentAt && ` · отправлено ${formatDate(c.lastSentAt)}, получателей: ${c.lastSentCount ?? 0}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {c.scheduleType === 'weekly' && (
                <button
                  onClick={() => toggleActive(c.id, !c.active)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${c.active ? 'bg-success/10 text-success' : 'bg-graphite-100 text-graphite-500'}`}
                >
                  {c.active ? 'Активно' : 'Выключено'}
                </button>
              )}
              <button onClick={() => remove(c.id)} className="rounded-lg p-1.5 text-graphite-400 hover:bg-danger/10 hover:text-danger">
                <Icon name="trash" size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {showModal && (
        <CampaignModal
          onClose={() => setShowModal(false)}
          onCreated={() => {
            setShowModal(false)
            reload()
          }}
        />
      )}
    </div>
  )
}
