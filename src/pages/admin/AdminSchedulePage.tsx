import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { useAsync } from '../../hooks/useAsync'
import * as adminApi from '../../api/admin'
import { useToastStore } from '../../store/useToastStore'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { cn } from '../../utils/cn'

const IS_STO_HOST = typeof window !== 'undefined' && window.location.hostname.startsWith('sto.')

const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
// JS getUTCDay(): 0=Sunday..6=Saturday; we display Monday-first, so map display index -> weekday value.
const WEEKDAY_VALUES = [1, 2, 3, 4, 5, 6, 0]

interface DayRow {
  weekday: number
  isDayOff: boolean
  startTime: string
  endTime: string
}

export default function AdminSchedulePage() {
  const { masterId = '' } = useParams()
  const admin = useAdminAuthStore((s) => s.admin)
  const isSelf = admin?.role === 'master'
  const pushToast = useToastStore((s) => s.push)
  const { data: rules, loading, reload } = useAsync(() => adminApi.getSchedule(masterId), [masterId])
  const { data: employees } = useAsync(() => adminApi.getEmployees(), [])
  const master = employees?.find((e) => e.id === masterId)

  const [days, setDays] = useState<DayRow[]>(
    WEEKDAY_VALUES.map((weekday) => ({ weekday, isDayOff: true, startTime: '09:00', endTime: '18:00' })),
  )
  const [saving, setSaving] = useState(false)
  const [overrideDate, setOverrideDate] = useState('')
  const [overrideDayOff, setOverrideDayOff] = useState(true)
  const [overrideStart, setOverrideStart] = useState('09:00')
  const [overrideEnd, setOverrideEnd] = useState('18:00')

  // Self-service: request a day off or propose swapping a shift with a colleague — see the
  // redesign brief §27/§28. Only meaningful for the master viewing their own schedule; an admin
  // resolves these from the overview page's "Заявки" panel.
  const { data: dayOffRequests, reload: reloadDayOffRequests } = useAsync(() => (isSelf ? adminApi.getDayOffRequests() : Promise.resolve([])), [isSelf])
  const { data: swapRequests, reload: reloadSwapRequests } = useAsync(() => (isSelf ? adminApi.getSwapRequests() : Promise.resolve([])), [isSelf])
  const colleagues = (employees ?? []).filter((e) => e.role === 'master' && e.shopId === admin?.shopId && e.id !== admin?.id)
  const [requestDate, setRequestDate] = useState('')
  const [requestReason, setRequestReason] = useState('')
  const [swapDate, setSwapDate] = useState('')
  const [swapWithId, setSwapWithId] = useState('')

  async function submitDayOffRequest() {
    if (!requestDate) return
    await adminApi.createDayOffRequest(requestDate, requestReason || undefined)
    setRequestDate('')
    setRequestReason('')
    reloadDayOffRequests()
    pushToast('Запрос отправлен')
  }

  async function submitSwapRequest() {
    if (!swapDate || !swapWithId) return
    await adminApi.createSwapRequest(swapWithId, swapDate)
    setSwapDate('')
    setSwapWithId('')
    reloadSwapRequests()
    pushToast('Предложение отправлено')
  }

  async function respondToSwap(id: string, action: 'accept' | 'decline') {
    await adminApi.resolveSwapRequest(id, action)
    reloadSwapRequests()
  }

  const nameOf = (id: string) => employees?.find((e) => e.id === id)?.fullName ?? employees?.find((e) => e.id === id)?.username ?? id
  const requestStatusLabel: Record<string, string> = { pending: 'на рассмотрении', approved: 'одобрено', rejected: 'отклонено', accepted: 'принято коллегой', declined: 'отклонено коллегой' }

  useEffect(() => {
    if (!rules) return
    setDays(
      WEEKDAY_VALUES.map((weekday) => {
        const rule = rules.find((r) => r.weekday === weekday)
        if (!rule) return { weekday, isDayOff: true, startTime: '09:00', endTime: '18:00' }
        return {
          weekday,
          isDayOff: rule.isDayOff,
          startTime: rule.startTime?.slice(0, 5) ?? '09:00',
          endTime: rule.endTime?.slice(0, 5) ?? '18:00',
        }
      }),
    )
  }, [rules])

  const overrides = (rules ?? []).filter((r) => r.date)

  function copyFirstWorkdayToAll() {
    const first = days.find((d) => !d.isDayOff)
    if (!first) return
    setDays((rows) => rows.map((r) => (r.isDayOff ? r : { ...r, startTime: first.startTime, endTime: first.endTime })))
  }

  async function saveWeekly() {
    setSaving(true)
    try {
      await adminApi.setWeeklySchedule(masterId, days)
      pushToast('График сохранён')
      reload()
    } finally {
      setSaving(false)
    }
  }

  async function addOverride() {
    if (!overrideDate) return
    await adminApi.setScheduleOverride(masterId, {
      date: overrideDate,
      isDayOff: overrideDayOff,
      startTime: overrideDayOff ? undefined : overrideStart,
      endTime: overrideDayOff ? undefined : overrideEnd,
    })
    setOverrideDate('')
    reload()
  }

  async function removeOverride(date: string) {
    await adminApi.deleteScheduleOverride(masterId, date)
    reload()
  }

  return (
    <div>
      {!isSelf && (
        <Link to={IS_STO_HOST ? '/employees' : '/admin/employees'} className="text-sm text-graphite-500 hover:text-graphite-950">← Сотрудники</Link>
      )}
      <h1 className="mt-2 text-2xl font-bold text-graphite-950">
        {isSelf ? 'Моё расписание' : `График работы${master ? ` — ${master.fullName ?? master.username}` : ''}`}
      </h1>

      {loading ? (
        <p className="mt-6 text-graphite-400">Загрузка…</p>
      ) : (
        <>
          <div className="mt-6 max-w-xl rounded-2xl border border-graphite-100">
            {days.map((d, i) => (
              <div key={d.weekday} className="flex items-center gap-4 border-b border-graphite-100 px-4 py-3 last:border-b-0">
                <span className="w-32 shrink-0 text-sm font-medium text-graphite-950">{WEEKDAYS[i]}</span>
                <label className="flex shrink-0 items-center gap-1.5 text-sm text-graphite-600">
                  <input
                    type="checkbox"
                    checked={d.isDayOff}
                    onChange={(e) =>
                      setDays((rows) => rows.map((r) => (r.weekday === d.weekday ? { ...r, isDayOff: e.target.checked } : r)))
                    }
                  />
                  Выходной
                </label>
                {!d.isDayOff && (
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      value={d.startTime}
                      onChange={(e) =>
                        setDays((rows) => rows.map((r) => (r.weekday === d.weekday ? { ...r, startTime: e.target.value } : r)))
                      }
                      className="h-9 rounded-lg border border-graphite-200 px-2 text-sm outline-none focus:border-graphite-950"
                    />
                    <span className="text-graphite-400">—</span>
                    <input
                      type="time"
                      value={d.endTime}
                      onChange={(e) =>
                        setDays((rows) => rows.map((r) => (r.weekday === d.weekday ? { ...r, endTime: e.target.value } : r)))
                      }
                      className="h-9 rounded-lg border border-graphite-200 px-2 text-sm outline-none focus:border-graphite-950"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button loading={saving} onClick={saveWeekly}>Сохранить график</Button>
            <button
              onClick={copyFirstWorkdayToAll}
              className="text-sm font-medium text-graphite-500 hover:text-graphite-950"
            >
              Применить время первого рабочего дня ко всем
            </button>
          </div>

          <h2 className="mt-10 text-lg font-semibold text-graphite-950">Исключения на конкретные даты</h2>
          <p className="mt-1 text-sm text-graphite-500">Выходной или другие часы на праздник, отпуск и т.п.</p>

          <div className="mt-4 max-w-xl space-y-2">
            {overrides.map((o) => (
              <div key={o.date} className="flex items-center justify-between rounded-xl border border-graphite-200 px-4 py-2.5 text-sm">
                <span className="text-graphite-950">
                  {o.date} — {o.isDayOff ? 'выходной' : `${o.startTime?.slice(0, 5)}–${o.endTime?.slice(0, 5)}`}
                </span>
                <button onClick={() => removeOverride(o.date!)} className="rounded-lg p-1.5 text-graphite-400 hover:bg-danger/10 hover:text-danger">
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-4 flex max-w-xl flex-wrap items-center gap-2">
            <input
              type="date"
              value={overrideDate}
              onChange={(e) => setOverrideDate(e.target.value)}
              className="h-10 rounded-lg border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
            />
            <label className="flex items-center gap-1.5 text-sm text-graphite-600">
              <input type="checkbox" checked={overrideDayOff} onChange={(e) => setOverrideDayOff(e.target.checked)} />
              Выходной
            </label>
            {!overrideDayOff && (
              <>
                <input
                  type="time"
                  value={overrideStart}
                  onChange={(e) => setOverrideStart(e.target.value)}
                  className="h-10 rounded-lg border border-graphite-200 px-2 text-sm outline-none focus:border-graphite-950"
                />
                <input
                  type="time"
                  value={overrideEnd}
                  onChange={(e) => setOverrideEnd(e.target.value)}
                  className="h-10 rounded-lg border border-graphite-200 px-2 text-sm outline-none focus:border-graphite-950"
                />
              </>
            )}
            <Button variant="outline" onClick={addOverride} disabled={!overrideDate}>Добавить</Button>
          </div>

          {isSelf && (
            <>
              <h2 className="mt-10 text-lg font-semibold text-graphite-950">Запросить выходной</h2>
              <div className="mt-4 flex max-w-xl flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={requestDate}
                  onChange={(e) => setRequestDate(e.target.value)}
                  className="h-10 rounded-lg border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
                />
                <input
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder="Причина (необязательно)"
                  className="h-10 flex-1 rounded-lg border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
                />
                <Button variant="outline" onClick={submitDayOffRequest} disabled={!requestDate}>Отправить</Button>
              </div>
              {(dayOffRequests ?? []).length > 0 && (
                <div className="mt-3 max-w-xl space-y-1.5">
                  {dayOffRequests!.map((r) => (
                    <div key={r.id} className="flex items-center justify-between rounded-xl border border-graphite-100 px-3 py-2 text-sm">
                      <span>{r.date}{r.reason ? ` — ${r.reason}` : ''}</span>
                      <span className={cn('text-xs font-medium', r.status === 'approved' ? 'text-success' : r.status === 'rejected' ? 'text-danger' : 'text-graphite-400')}>
                        {requestStatusLabel[r.status]}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <h2 className="mt-10 text-lg font-semibold text-graphite-950">Предложить обмен сменой</h2>
              <p className="mt-1 text-sm text-graphite-500">Коллега должен принять, затем администратор подтверждает обмен.</p>
              <div className="mt-4 flex max-w-xl flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={swapDate}
                  onChange={(e) => setSwapDate(e.target.value)}
                  className="h-10 rounded-lg border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
                />
                <select
                  value={swapWithId}
                  onChange={(e) => setSwapWithId(e.target.value)}
                  className="h-10 rounded-lg border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
                >
                  <option value="">— с кем —</option>
                  {colleagues.map((c) => (
                    <option key={c.id} value={c.id}>{c.fullName ?? c.username}</option>
                  ))}
                </select>
                <Button variant="outline" onClick={submitSwapRequest} disabled={!swapDate || !swapWithId}>Отправить</Button>
              </div>
              {(swapRequests ?? []).length > 0 && (
                <div className="mt-3 max-w-xl space-y-1.5">
                  {swapRequests!.map((r) => (
                    <div key={r.id} className="flex items-center justify-between rounded-xl border border-graphite-100 px-3 py-2 text-sm">
                      <span>
                        {r.date} — {nameOf(r.fromMasterId)} ↔ {nameOf(r.toMasterId)}
                      </span>
                      {r.status === 'pending' && r.toMasterId === admin?.id ? (
                        <span className="flex gap-2">
                          <button onClick={() => respondToSwap(r.id, 'accept')} className="text-xs font-medium text-success hover:underline">Принять</button>
                          <button onClick={() => respondToSwap(r.id, 'decline')} className="text-xs font-medium text-danger hover:underline">Отклонить</button>
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-graphite-400">{requestStatusLabel[r.status] ?? r.status}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
