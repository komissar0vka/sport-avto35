import { useState } from 'react'
import * as deskApi from '../../api/stoDesk'
import type { HistoryEntry } from '../../api/stoDesk'
import { Icon, type IconName } from '../../components/ui/Icon'
import { ACard, AInput } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { cn } from '../../utils/cn'
import { TYPE_SHORT } from './scheduleLogic'
import { EmptyState, PageTitle, dayLabel, isoOf, useDesk } from './shared'
import type { ShiftType } from '../../api/admin'

// «История»: who did what — booking changes, schedule edits, services, staff and branch settings —
// one feed, newest first, for sorting out disputed situations later.

type Kind = 'all' | 'booking' | 'schedule' | 'service' | 'employee' | 'user' | 'shop'
const KINDS: { v: Kind; label: string; icon: IconName }[] = [
  { v: 'all', label: 'Всё', icon: 'list' },
  { v: 'booking', label: 'Записи', icon: 'calendar' },
  { v: 'schedule', label: 'График', icon: 'clock' },
  { v: 'service', label: 'Услуги', icon: 'wrench' },
  { v: 'employee', label: 'Мастера', icon: 'user' },
  { v: 'user', label: 'Пользователи', icon: 'users' },
  { v: 'shop', label: 'Филиал', icon: 'building' },
]

const SCHEDULE_ACTIONS: Record<string, string> = {
  shift_created: 'Добавлена смена',
  shift_updated: 'Изменена смена',
  shift_deleted: 'Смена удалена (день по шаблону недели)',
  shift_moved: 'Смена перенесена',
  shift_copied: 'Смена скопирована',
  bulk_assign: 'Массовое назначение смен',
  bulk_delete: 'Массовое удаление смен',
  published: 'График опубликован',
  weekly_template_saved: 'Изменён шаблон недели',
}

interface ShiftJson {
  date?: string
  from?: string
  startTime?: string
  endTime?: string
  isDayOff?: boolean
  shiftType?: ShiftType
  status?: string
  dates?: string[]
  count?: number
}

function shiftText(v?: ShiftJson) {
  if (!v) return null
  if (v.isDayOff) return v.shiftType ? TYPE_SHORT[v.shiftType] : 'нерабочий день'
  if (v.startTime) return `${v.startTime.slice(0, 5)}–${v.endTime?.slice(0, 5)}${v.status === 'draft' ? ' (черновик)' : ''}`
  return null
}

function describe(e: HistoryEntry) {
  if (e.kind !== 'schedule') return e.message
  const base = SCHEDULE_ACTIONS[e.message] ?? e.message
  const before = shiftText(e.before as ShiftJson)
  const after = shiftText(e.after as ShiftJson)
  if (before && after) return `${base}: ${before} → ${after}`
  if (after) return `${base}: ${after}`
  if (before) return `${base} (было ${before})`
  const a = e.after as ShiftJson | undefined
  if (a?.dates) return `${base}: ${a.dates.length} дн.${a.shiftType ? `, ${TYPE_SHORT[a.shiftType].toLowerCase()}` : ''}`
  if (a?.count) return `${base}: ${a.count} смен`
  return base
}

const KIND_ICON: Record<string, IconName> = { booking: 'calendar', schedule: 'clock', service: 'wrench', employee: 'user', user: 'users', shop: 'building' }

export default function HistoryPage() {
  const { shopId } = useAdminShopStore()
  const { version } = useDesk()
  const [kind, setKind] = useState<Kind>('all')
  const [q, setQ] = useState('')
  const { data, loading } = useAsync(() => deskApi.getHistory(shopId, 400), [shopId, version])
  const rows = (data ?? []).filter(
    (e) => (kind === 'all' || e.kind === kind) && (!q || `${e.actor} ${e.subject} ${describe(e)}`.toLowerCase().includes(q.toLowerCase())),
  )
  const byDay = new Map<string, HistoryEntry[]>()
  for (const e of rows) {
    const d = isoOf(new Date(e.at))
    byDay.set(d, [...(byDay.get(d) ?? []), e])
  }

  return (
    <div className="mx-auto max-w-[980px]">
      <PageTitle title="История действий" subtitle="Кто и что менял: записи, график, услуги, сотрудники и настройки филиала" />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] p-0.5">
          {KINDS.map((k) => (
            <button
              key={k.v}
              onClick={() => setKind(k.v)}
              className={cn('flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium', kind === k.v ? 'bg-[var(--a-text)] text-white' : 'text-[var(--a-text-secondary)] hover:text-[var(--a-text)]')}
            >
              <Icon name={k.icon} size={14} />
              {k.label}
            </button>
          ))}
        </div>
        <div className="relative w-64">
          <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
          <AInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Сотрудник, клиент, действие" className="h-9 pl-9" />
        </div>
      </div>

      {loading && !data ? (
        <ACard className="p-8 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</ACard>
      ) : rows.length === 0 ? (
        <ACard>
          <EmptyState icon={<Icon name="list" size={30} />} title="Пока пусто" hint="Здесь появятся подтверждения записей, смены мастеров, изменения услуг и настроек." />
        </ACard>
      ) : (
        <div className="space-y-5">
          {[...byDay.entries()].map(([day, list]) => (
            <section key={day}>
              <h2 className="mb-2 text-sm font-semibold capitalize text-[var(--a-text-secondary)]">{dayLabel(day)}</h2>
              <ACard className="divide-y divide-[var(--a-border-light)]">
                {list.map((e, i) => (
                  <div key={i} className="flex gap-3 px-4 py-2.5">
                    <span className="w-12 shrink-0 pt-0.5 text-[13px] tabular-nums text-[var(--a-text-muted)]">
                      {new Date(e.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="mt-0.5 shrink-0 text-[var(--a-text-muted)]">
                      <Icon name={KIND_ICON[e.kind] ?? 'info'} size={15} />
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="text-[var(--a-text)]">
                        <b className="font-semibold">{e.actor ?? 'Система / клиент'}</b> · {describe(e)}
                      </p>
                      {e.subject && <p className="truncate text-xs text-[var(--a-text-muted)]">{e.subject}</p>}
                    </div>
                  </div>
                ))}
              </ACard>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
