import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import * as adminApi from '../../api/admin'
import type { AdminBooking, Employee, ScheduleRule, ShiftType } from '../../api/admin'
import { Icon } from '../../components/ui/Icon'
import { AButton, AInput, AModal } from '../../components/admin-ui'
import { useAsync } from '../../hooks/useAsync'
import { useAdminAuthStore } from '../../store/useAdminAuthStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'
import { clientOf, telHref, useDesk } from './shared'
import {
  TYPE_SHORT,
  WORKING,
  addDays,
  affectedByShift,
  cycleDates,
  fromIso,
  resolveDay,
  type BookingConflict,
  type NormSummary,
} from './scheduleLogic'

const dayTitle = (iso: string) => fromIso(iso).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
const shortDay = (iso: string) => fromIso(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
const isGuest = (b: AdminBooking) => b.userEmail.endsWith('@guest.sportavto35.local')

// ---- after a change: which bookings now need the administrator ----

export interface AffectedResult {
  bookings: AdminBooking[]
  proposed: string[] // booking ids a reschedule offer was sent to
}

export function AffectedDialog({ result, onClose }: { result: AffectedResult | null; onClose: () => void }) {
  const { openBooking } = useDesk()
  if (!result) return null
  return (
    <AModal open onClose={onClose} title={`Записи требуют внимания · ${result.bookings.length}`} width={560}>
      <p className="mb-3 text-sm text-[var(--a-text-secondary)]">
        После изменения графика эти записи оказались вне смены мастера. Откройте запись, чтобы назначить другого мастера, перенести время или связаться с клиентом.
      </p>
      <ul className="divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)]">
        {result.bookings.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
            <span className="w-28 shrink-0 font-semibold text-[var(--a-text)]">
              {shortDay(b.date)} {b.time.slice(0, 5)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[var(--a-text)]">{clientOf(b)}</span>
              <span className="block truncate text-xs text-[var(--a-text-muted)]">
                {b.serviceTitle}
                {result.proposed.includes(b.id) ? ' · клиенту предложен перенос в чате' : isGuest(b) ? ' · нет аккаунта — позвоните' : ''}
              </span>
            </span>
            {b.contactPhone && (
              <a href={telHref(b.contactPhone)} className="rounded-lg border border-[var(--a-border)] p-1.5 text-[var(--a-text-secondary)] hover:text-[var(--a-text)]" title="Позвонить">
                <Icon name="phone" size={15} />
              </a>
            )}
            <AButton className="h-8 px-3" onClick={() => openBooking(b)}>Открыть</AButton>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end">
        <AButton onClick={onClose}>Готово</AButton>
      </div>
    </AModal>
  )
}

// «Записи вне смены»: each stranded booking with what can be done about it right here.
export function ConflictsDialog({
  conflicts,
  mastersFor,
  onAcknowledge,
  onClose,
}: {
  conflicts: BookingConflict[]
  mastersFor: (b: AdminBooking) => Employee[]
  onAcknowledge: (bookingId: string) => void
  onClose: () => void
}) {
  const { openBooking, assignMaster, openMaster } = useDesk()
  return (
    <AModal open onClose={onClose} title={`Записи вне смены мастера · ${conflicts.length}`} width={720}>
      {conflicts.length === 0 ? (
        <p className="text-sm text-[var(--a-text-secondary)]">Все записи попадают в смены мастеров.</p>
      ) : (
        <ul className="divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)]">
          {conflicts.map(({ booking: b, reason }) => (
            <li key={b.id} className="px-3 py-2.5 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <b className="tabular-nums">{shortDay(b.date)} {b.time.slice(0, 5)}</b>
                <span>— {clientOf(b)}</span>
                <span className="text-[var(--a-text-muted)]">· {b.serviceTitle}</span>
              </div>
              <p className="text-[13px] text-[#A15C00]">
                <button onClick={() => b.masterId && openMaster(b.masterId)} className="underline decoration-dotted underline-offset-2">{b.masterName}</button>: {reason}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <AButton className="h-8 px-3" onClick={() => openBooking(b)}>Перенести</AButton>
                <select
                  value=""
                  onChange={async (e) => {
                    if (e.target.value && (await assignMaster(b, e.target.value))) onAcknowledge(b.id)
                  }}
                  className="h-8 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-2 text-[13px]"
                >
                  <option value="">Назначить другого мастера…</option>
                  {mastersFor(b).map((m) => (
                    <option key={m.id} value={m.id}>{m.fullName ?? m.username}</option>
                  ))}
                </select>
                <AButton variant="ghost" className="h-8 px-3" onClick={() => onAcknowledge(b.id)}>Оставить как есть</AButton>
                {b.contactPhone && (
                  <a href={telHref(b.contactPhone)} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] text-[var(--a-text-secondary)] hover:text-[var(--a-text)]">
                    <Icon name="phone" size={14} /> {b.contactPhone}
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-end">
        <AButton onClick={onClose}>Готово</AButton>
      </div>
    </AModal>
  )
}

async function proposeReschedule(bookings: AdminBooking[], masterName: string, shopPhone?: string) {
  const proposed: string[] = []
  for (const b of bookings) {
    if (isGuest(b)) continue
    const when = `${fromIso(b.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} в ${b.time.slice(0, 5)}`
    const body =
      `Здравствуйте${b.contactName ? `, ${b.contactName}` : ''}! К сожалению, ${when} мастер ${masterName} не сможет вас принять. ` +
      `Ответьте, пожалуйста, в этом чате, какое время вам удобно${shopPhone ? `, или позвоните нам: ${shopPhone}` : ''} — мы подберём замену.`
    try {
      await adminApi.sendBookingMessage(b.id, body)
      proposed.push(b.id)
    } catch {
      // left for the administrator to call
    }
  }
  return proposed
}

// ---- one shift ----

const TYPE_ORDER: ShiftType[] = ['work', 'remote', 'day_off', 'vacation', 'sick', 'business_trip', 'training', 'absence']
const PRESETS: [string, string][] = [
  ['09:00', '18:00'],
  ['09:00', '21:00'],
  ['10:00', '19:00'],
  ['10:00', '22:00'],
]

export function ShiftDialog({
  master,
  dateIso,
  rules,
  bookings,
  shops,
  shopId,
  onClose,
  onSaved,
}: {
  master: Employee
  dateIso: string
  rules: ScheduleRule[]
  bookings: AdminBooking[]
  shops: { id: string; name: string; phone?: string }[]
  shopId: string
  onClose: () => void
  onSaved: (affected?: AffectedResult) => void
}) {
  const admin = useAdminAuthStore((s) => s.admin)
  const pushToast = useToastStore((s) => s.push)
  const current = resolveDay(rules, master, dateIso)
  const isAdmin = admin?.role === 'admin'
  const [type, setType] = useState<ShiftType>(current.type ?? 'work')
  const [start, setStart] = useState(current.start ?? '09:00')
  const [end, setEnd] = useState(current.end ?? '21:00')
  const [breakMinutes, setBreakMinutes] = useState(current.rule?.breakMinutes ?? current.breakMinutes ?? 60)
  const [comment, setComment] = useState(current.rule?.comment ?? '')
  const [draft, setDraft] = useState(current.draft)
  const [shiftShop, setShiftShop] = useState(isAdmin ? current.shopId ?? master.shopId ?? shopId : shopId)
  const [busy, setBusy] = useState(false)
  const working = WORKING.has(type)
  const masterShops = shops.filter((s) => master.shopIds.includes(s.id))
  const masterName = master.fullName ?? master.username
  const valid = !working || (start < end && !!start && !!end)

  const affected = useMemo(
    () => affectedByShift(bookings, master.id, dateIso, { working, start, end, shopId: shiftShop }),
    [bookings, master.id, dateIso, working, start, end, shiftShop],
  )
  // Drafts don't touch live availability — their clashes are caught by the publish check.
  const mustDecide = affected.length > 0 && !draft

  async function save(mode: 'plain' | 'keep' | 'propose') {
    setBusy(true)
    try {
      await adminApi.setScheduleOverride(master.id, {
        date: dateIso,
        isDayOff: !working,
        shiftType: type,
        startTime: working ? start : undefined,
        endTime: working ? end : undefined,
        breakMinutes: working ? breakMinutes : 0,
        comment: comment || undefined,
        status: draft ? 'draft' : 'published',
        shopId: shiftShop,
        force: true,
      })
      let result: AffectedResult | undefined
      if (mustDecide) {
        const shopPhone = shops.find((s) => s.id === shopId)?.phone
        const proposed = mode === 'propose' ? await proposeReschedule(affected, masterName, shopPhone) : []
        result = { bookings: affected, proposed }
      }
      pushToast(draft ? 'Смена сохранена как черновик' : 'График изменён', 'success')
      onSaved(result)
    } catch (err) {
      // With force:true the only 409 left is "another branch already planned this day".
      pushToast(err instanceof adminApi.ScheduleConflictError ? 'Этот день уже запланирован другим филиалом' : 'Не удалось сохранить смену', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function resetToTemplate() {
    setBusy(true)
    try {
      await adminApi.deleteScheduleOverride(master.id, dateIso)
      pushToast('Смена сброшена к шаблону недели', 'success')
      onSaved()
    } catch {
      pushToast('Не удалось удалить смену', 'error')
    } finally {
      setBusy(false)
    }
  }

  const label = 'mb-1 block text-xs font-medium text-[var(--a-text-secondary)]'

  return (
    <AModal open onClose={onClose} title={masterName} width={560}>
      <p className="-mt-3 mb-4 text-sm capitalize text-[var(--a-text-secondary)]">
        {dayTitle(dateIso)}
        <span className="normal-case text-[var(--a-text-muted)]">
          {' · сейчас: '}
          {current.type ? (current.start ? `${current.start}–${current.end}` : TYPE_SHORT[current.type]) : 'нет смены'}
          {current.fromTemplate && current.type && ' (шаблон недели)'}
          {current.draft && ' (черновик)'}
        </span>
      </p>

      <div className="space-y-4">
        <div>
          <span className={label}>Тип дня</span>
          <div className="flex flex-wrap gap-1.5">
            {TYPE_ORDER.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[13px] font-medium',
                  type === t ? 'border-[var(--a-text)] bg-[var(--a-text)] text-white' : 'border-[var(--a-border)] text-[var(--a-text)] hover:border-[var(--a-text-muted)]',
                )}
              >
                {TYPE_SHORT[t]}
              </button>
            ))}
          </div>
        </div>

        {working && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={label}>Начало</label>
                <AInput type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div>
                <label className={label}>Окончание</label>
                <AInput type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
              </div>
              <div>
                <label className={label}>Перерыв, мин</label>
                <AInput type="number" min={0} step={15} value={breakMinutes} onChange={(e) => setBreakMinutes(Number(e.target.value) || 0)} />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map(([s, e]) => (
                <button
                  key={s + e}
                  type="button"
                  onClick={() => (setStart(s), setEnd(e))}
                  className="rounded-full border border-[var(--a-border)] px-2.5 py-0.5 text-xs text-[var(--a-text-secondary)] hover:border-[var(--a-text-muted)] hover:text-[var(--a-text)]"
                >
                  {s.replace(':00', '')}–{e.replace(':00', '')}
                </button>
              ))}
            </div>
            {masterShops.length > 1 && (
              <div>
                <label className={label}>Филиал в этот день</label>
                <select
                  value={shiftShop}
                  disabled={!isAdmin}
                  onChange={(e) => setShiftShop(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-3 text-sm disabled:bg-[#FAFAFB]"
                >
                  {masterShops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                {!isAdmin && <p className="mt-1 text-xs text-[var(--a-text-muted)]">Вы ставите смену в свой филиал.</p>}
              </div>
            )}
          </>
        )}

        <div>
          <label className={label}>Комментарий</label>
          <AInput value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Необязательно" />
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--a-text)]">
          <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} className="h-4 w-4 accent-[var(--a-accent)]" />
          Черновик — не показывать клиентам до публикации
        </label>

        {affected.length > 0 && (
          <div className={cn('rounded-lg border px-3 py-2.5', draft ? 'border-[var(--a-border)] bg-[#FAFAFB]' : 'border-[#F5A524]/50 bg-[#FFF8EB]')}>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-[#A15C00]">
              <Icon name="warning" size={15} />
              Изменение графика затронет {affected.length} {affected.length === 1 ? 'запись' : 'записи'} клиентов
            </p>
            <ul className="mt-1.5 space-y-0.5 text-sm text-[var(--a-text)]">
              {affected.map((b) => (
                <li key={b.id}>
                  <b className="tabular-nums">{b.time.slice(0, 5)}</b> — {clientOf(b)}
                  <span className="text-[var(--a-text-muted)]"> · {b.serviceTitle}</span>
                </li>
              ))}
            </ul>
            {draft && <p className="mt-1.5 text-xs text-[var(--a-text-muted)]">Пока это черновик, записи не пострадают — проверка повторится при публикации.</p>}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {current.rule && (
            <button type="button" onClick={resetToTemplate} disabled={busy} className="mr-auto text-sm text-[var(--a-text-secondary)] hover:text-[var(--a-danger)]">
              Сбросить к шаблону недели
            </button>
          )}
          {mustDecide ? (
            <>
              <AButton variant="ghost" onClick={onClose}>Отменить</AButton>
              <AButton disabled={!valid} loading={busy} onClick={() => save('keep')}>Изменить и оставить записи</AButton>
              <AButton variant="primary" disabled={!valid} loading={busy} onClick={() => save('propose')}>
                Изменить и предложить перенос
              </AButton>
            </>
          ) : (
            <>
              <AButton variant="ghost" onClick={onClose}>Отмена</AButton>
              <AButton variant="primary" disabled={!valid} loading={busy} onClick={() => save('plain')}>Сохранить</AButton>
            </>
          )}
        </div>
        {mustDecide && (
          <p className="text-right text-xs text-[var(--a-text-muted)]">«Предложить перенос» отправит клиентам сообщение в чат записи. Клиентам без аккаунта нужно позвонить.</p>
        )}
      </div>
    </AModal>
  )
}

// ---- controlled publish ----

export interface PublishCheck {
  // 'check' = «Проверить график» (read-only), 'publish' = the gate before «Опубликовать».
  mode: 'check' | 'publish'
  drafts: number
  conflicts: BookingConflict[]
  emptyMasters: string[]
  overtime: string[]
  restIssues: string[]
  streaks: string[]
  offline: string[]
}

export function PublishDialog({ check, busy, onClose, onPublish }: { check: PublishCheck | null; busy: boolean; onClose: () => void; onPublish: () => void }) {
  const { openBooking } = useDesk()
  if (!check) return null
  const rows: { ok: boolean; text: string; detail?: string }[] = [
    { ok: check.conflicts.length === 0, text: check.conflicts.length ? `${check.conflicts.length} записей клиентов окажутся вне смен` : 'Нет конфликтов с записями клиентов' },
    { ok: true, text: 'Нет пересечений смен между филиалами', detail: 'у мастера одна смена в день' },
    { ok: check.emptyMasters.length === 0, text: check.emptyMasters.length ? `Не заполнено рабочее время: ${check.emptyMasters.join(', ')}` : 'Рабочее время заполнено у всех' },
    { ok: check.overtime.length === 0, text: check.overtime.length ? `Переработка: ${check.overtime.join(', ')}` : 'Переработок нет' },
    { ok: check.restIssues.length === 0, text: check.restIssues.length ? `Меньше нормы отдыха между сменами: ${check.restIssues.join(', ')}` : 'Отдых между сменами в норме' },
    { ok: check.streaks.length === 0, text: check.streaks.length ? `Без выходного 7+ дней подряд: ${check.streaks.join(', ')}` : 'У всех есть выходные' },
    { ok: check.offline.length === 0, text: check.offline.length ? `Без онлайн-записи (клиенты их не видят): ${check.offline.join(', ')}` : 'Онлайн-запись включена у всех мастеров' },
  ]
  return (
    <AModal open onClose={onClose} title={check.mode === 'publish' ? 'Проверка графика перед публикацией' : 'Проверка графика'} width={560}>
      <p className="-mt-2 mb-3 text-sm text-[var(--a-text-secondary)]">
        {check.mode === 'publish'
          ? `Черновиков к публикации: ${check.drafts}. После публикации клиенты смогут записываться по этому графику.`
          : `Показанный период${check.drafts ? `, включая ${check.drafts} черновиков` : ''}.`}
      </p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.text} className="flex gap-2 text-sm">
            <span className={cn('mt-0.5 shrink-0', r.ok ? 'text-[var(--a-success)]' : 'text-[#D98E04]')}>
              <Icon name={r.ok ? 'checkCircle' : 'warning'} size={17} />
            </span>
            <span className="text-[var(--a-text)]">
              {r.text}
              {r.detail && <span className="text-[var(--a-text-muted)]"> ({r.detail})</span>}
            </span>
          </li>
        ))}
      </ul>
      {check.conflicts.length > 0 && (
        <ul className="mt-3 max-h-48 divide-y divide-[var(--a-border-light)] overflow-y-auto rounded-lg border border-[var(--a-border)]">
          {check.conflicts.map(({ booking: b, reason }) => (
            <li key={b.id} className="flex items-center gap-2 px-3 py-2 text-[13px]">
              <span className="w-24 shrink-0 font-semibold">{shortDay(b.date)} {b.time.slice(0, 5)}</span>
              <span className="min-w-0 flex-1 truncate">
                {clientOf(b)} · {b.masterName} <span className="text-[#A15C00]">— {reason}</span>
              </span>
              <button onClick={() => openBooking(b)} className="shrink-0 text-[var(--a-link)] hover:underline">Открыть</button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <AButton variant="ghost" onClick={onClose}>{check.mode === 'publish' ? 'Отмена' : 'Закрыть'}</AButton>
        {(check.mode === 'publish' || check.drafts > 0) && (
          <AButton variant="primary" loading={busy} onClick={onPublish}>
            {check.conflicts.length ? 'Опубликовать всё равно' : `Опубликовать (${check.drafts})`}
          </AButton>
        )}
      </div>
    </AModal>
  )
}

// ---- templates: 5/2, 2/2 … applied as drafts ----

interface Preset {
  id: string
  name: string
  workDays: number
  offDays: number
  startTime: string
  endTime: string
  breakMinutes: number
  builtIn?: boolean
}

const BUILT_IN: Preset[] = [
  { id: 'b-52-918', name: '5/2 — 09:00–18:00', workDays: 5, offDays: 2, startTime: '09:00', endTime: '18:00', breakMinutes: 60, builtIn: true },
  { id: 'b-22-921', name: '2/2 — 09:00–21:00', workDays: 2, offDays: 2, startTime: '09:00', endTime: '21:00', breakMinutes: 60, builtIn: true },
  { id: 'b-22-1022', name: '2/2 — 10:00–22:00', workDays: 2, offDays: 2, startTime: '10:00', endTime: '22:00', breakMinutes: 60, builtIn: true },
]

export function TemplatesDialog({
  masters,
  initialMasterIds,
  shopId,
  defaultFrom,
  onClose,
  onApplied,
}: {
  masters: Employee[]
  initialMasterIds: string[]
  shopId: string
  defaultFrom: string
  onClose: () => void
  onApplied: () => void
}) {
  const pushToast = useToastStore((s) => s.push)
  const { data: saved, reload } = useAsync(() => adminApi.getScheduleTemplates(shopId), [shopId])
  const presets: Preset[] = [...BUILT_IN, ...(saved ?? []).map((t) => ({ ...t, startTime: t.startTime.slice(0, 5), endTime: t.endTime.slice(0, 5) }))]
  const [presetId, setPresetId] = useState(BUILT_IN[0].id)
  const [selected, setSelected] = useState<Set<string>>(new Set(initialMasterIds.length ? initialMasterIds : masters.map((m) => m.id)))
  const [from, setFrom] = useState(defaultFrom)
  const [weeks, setWeeks] = useState(4)
  const [markOff, setMarkOff] = useState(true)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const [draftT, setDraftT] = useState({ name: '', workDays: 5, offDays: 2, startTime: '09:00', endTime: '18:00', breakMinutes: 60 })
  const preset = presets.find((p) => p.id === presetId) ?? presets[0]

  async function apply() {
    setBusy(true)
    try {
      const { work, off } = cycleDates(from, weeks * 7, preset.workDays, preset.offDays)
      const ids = [...selected]
      const res = await adminApi.bulkAssignShifts({
        masterIds: ids,
        dates: work,
        shiftType: 'work',
        startTime: preset.startTime,
        endTime: preset.endTime,
        breakMinutes: preset.breakMinutes,
        status: 'draft',
      })
      if (markOff && off.length) await adminApi.bulkAssignShifts({ masterIds: ids, dates: off, isDayOff: true, shiftType: 'day_off', status: 'draft' })
      pushToast(`Создано смен: ${res.count} (черновики). Проверьте и опубликуйте.`, 'success')
      onApplied()
    } catch {
      pushToast('Не удалось применить шаблон', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function createTemplate() {
    if (!draftT.name.trim()) return
    await adminApi.createScheduleTemplate({ ...draftT, name: draftT.name.trim(), shopId })
    setCreating(false)
    reload()
  }

  return (
    <AModal open onClose={onClose} title="Шаблоны графика" width={640}>
      <p className="-mt-2 mb-3 text-sm text-[var(--a-text-secondary)]">
        Шаблон — инструмент, чтобы быстро составить расписание. Смены создаются черновиками и начинают действовать только после публикации.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-1.5 text-xs font-medium text-[var(--a-text-secondary)]">1. Шаблон</p>
          <div className="space-y-1">
            {presets.map((p) => (
              <label key={p.id} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-sm', presetId === p.id ? 'border-[var(--a-accent)] bg-[var(--a-accent-light)]/50' : 'border-[var(--a-border)]')}>
                <input type="radio" checked={presetId === p.id} onChange={() => setPresetId(p.id)} className="accent-[var(--a-accent)]" />
                <span className="flex-1">{p.builtIn ? p.name : `${p.name} · ${p.workDays}/${p.offDays} ${p.startTime}–${p.endTime}`}</span>
                {!p.builtIn && (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.preventDefault()
                      await adminApi.deleteScheduleTemplate(p.id)
                      reload()
                    }}
                    className="text-[var(--a-text-muted)] hover:text-[var(--a-danger)]"
                    title="Удалить шаблон"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                )}
              </label>
            ))}
          </div>
          {creating ? (
            <div className="mt-2 space-y-2 rounded-lg border border-[var(--a-border)] p-2.5">
              <AInput placeholder="Название, напр. «Индивидуальный»" value={draftT.name} onChange={(e) => setDraftT({ ...draftT, name: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <AInput type="number" min={1} value={draftT.workDays} onChange={(e) => setDraftT({ ...draftT, workDays: Number(e.target.value) || 1 })} title="Рабочих дней" />
                <AInput type="number" min={0} value={draftT.offDays} onChange={(e) => setDraftT({ ...draftT, offDays: Number(e.target.value) || 0 })} title="Выходных дней" />
                <AInput type="time" value={draftT.startTime} onChange={(e) => setDraftT({ ...draftT, startTime: e.target.value })} />
                <AInput type="time" value={draftT.endTime} onChange={(e) => setDraftT({ ...draftT, endTime: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2">
                <AButton variant="ghost" className="h-8" onClick={() => setCreating(false)}>Отмена</AButton>
                <AButton className="h-8" onClick={createTemplate}>Сохранить шаблон</AButton>
              </div>
            </div>
          ) : (
            <button onClick={() => setCreating(true)} className="mt-2 text-sm text-[var(--a-link)] hover:underline">+ Свой шаблон</button>
          )}
        </div>
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-[var(--a-text-secondary)]">2. Сотрудники</p>
            <div className="max-h-44 space-y-0.5 overflow-y-auto rounded-lg border border-[var(--a-border)] p-1.5">
              {masters.map((m) => (
                <label key={m.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-[#F5F6F8]">
                  <input
                    type="checkbox"
                    checked={selected.has(m.id)}
                    onChange={() =>
                      setSelected((s) => {
                        const n = new Set(s)
                        if (n.has(m.id)) n.delete(m.id)
                        else n.add(m.id)
                        return n
                      })
                    }
                    className="h-4 w-4 accent-[var(--a-accent)]"
                  />
                  {m.fullName ?? m.username}
                </label>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="mb-1 text-xs font-medium text-[var(--a-text-secondary)]">3. С даты</p>
              <AInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-[var(--a-text-secondary)]">На срок</p>
              <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className="h-10 w-full rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-2 text-sm">
                {[1, 2, 4, 8].map((w) => (
                  <option key={w} value={w}>{w === 1 ? '1 неделя' : w === 4 ? '4 недели' : `${w} недели`.replace('8 недели', '8 недель')}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs text-[var(--a-text-muted)]">
            {fromIso(from).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} — {fromIso(addDays(from, weeks * 7 - 1)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={markOff} onChange={(e) => setMarkOff(e.target.checked)} className="h-4 w-4 accent-[var(--a-accent)]" />
            Дни отдыха отметить как «Выходной»
          </label>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <AButton variant="ghost" onClick={onClose}>Отмена</AButton>
        <AButton variant="primary" disabled={selected.size === 0} loading={busy} onClick={apply}>
          Применить к сотрудникам ({selected.size})
        </AButton>
      </div>
    </AModal>
  )
}

// ---- norm / overtime breakdown ----

const BREAKDOWN_LABELS: Partial<Record<ShiftType | 'none', string>> = {
  day_off: 'выходных',
  vacation: 'дней отпуска',
  sick: 'дней больничного',
  business_trip: 'дней командировки',
  training: 'дней обучения',
  absence: 'дней отсутствия',
  none: 'дней без графика',
}

export function NormDialog({
  master,
  monthLabel,
  norm,
  days,
  weeklyTemplateHref,
  onEditSchedule,
  onClose,
}: {
  master: Employee | null
  monthLabel: string
  norm: NormSummary | null
  // Per-day planned hours for the month, to explain where over/under-time comes from.
  days: { date: string; hours: number; type?: ShiftType }[]
  weeklyTemplateHref: string
  onEditSchedule: () => void
  onClose: () => void
}) {
  if (!master || !norm) return null
  const hasNorm = norm.norm > 0
  const reasons = (Object.keys(BREAKDOWN_LABELS) as (ShiftType | 'none')[]).filter((k) => (norm.byType[k] ?? 0) > 0)
  // A "standard" working day for this norm: norm spread over the month's Mon–Fri.
  const weekdays = days.filter((d) => ![0, 6].includes(fromIso(d.date).getDay())).length || 1
  const std = hasNorm ? norm.norm / weekdays : 8
  const worked = days.filter((d) => d.hours > 0)
  const contributions = worked
    .map((d) => ({ ...d, delta: Math.round((d.hours - ([0, 6].includes(fromIso(d.date).getDay()) ? 0 : std)) * 10) / 10 }))
    .filter((d) => Math.abs(d.delta) >= 0.5)
    .sort((a, b) => (norm.diff >= 0 ? b.delta - a.delta : a.delta - b.delta))
    .slice(0, 8)
  const fmt = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} ч`
  return (
    <AModal open onClose={onClose} title={hasNorm ? (norm.diff > 0 ? `Переработка ${fmt(norm.diff)}` : norm.diff < 0 ? `Недоработка ${fmt(norm.diff)}` : 'Ровно по норме') : master.fullName ?? master.username} width={500}>
      <p className="-mt-2 mb-3 text-sm text-[var(--a-text-secondary)]">
        {master.fullName ?? master.username} · <span className="capitalize">{monthLabel}</span>
      </p>
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg bg-[#F5F6F8] px-3 py-2">
          <div className="text-[11px] text-[var(--a-text-muted)]">План (норма)</div>
          <div className="text-lg font-semibold tabular-nums">{hasNorm ? `${norm.norm} ч` : '—'}</div>
        </div>
        <div className="rounded-lg bg-[#F5F6F8] px-3 py-2">
          <div className="text-[11px] text-[var(--a-text-muted)]">По графику</div>
          <div className="text-lg font-semibold tabular-nums">{norm.planned} ч</div>
        </div>
        <div className={cn('rounded-lg px-3 py-2', !hasNorm ? 'bg-[#F5F6F8]' : norm.diff > 0 ? 'bg-[#FDECEC]' : norm.diff < 0 ? 'bg-[#FFF4E0]' : 'bg-[#E8F7ED]')}>
          <div className="text-[11px] text-[var(--a-text-muted)]">Разница</div>
          <div className="text-lg font-semibold tabular-nums">{hasNorm ? fmt(norm.diff) : '—'}</div>
        </div>
      </div>
      {hasNorm && contributions.length > 0 && (
        <>
          <p className="mt-4 text-sm font-medium text-[var(--a-text)]">Причины</p>
          <p className="text-xs text-[var(--a-text-muted)]">Относительно обычного дня ≈ {Math.round(std * 10) / 10} ч (норма на рабочие дни месяца), выходные — 0 ч</p>
          <ul className="mt-1.5 divide-y divide-[var(--a-border-light)] rounded-lg border border-[var(--a-border)] text-sm">
            {contributions.map((d) => (
              <li key={d.date} className="flex justify-between px-3 py-1.5">
                <span>
                  {fromIso(d.date).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', weekday: 'short' })} — {d.hours} ч
                  {[0, 6].includes(fromIso(d.date).getDay()) && <span className="text-[var(--a-text-muted)]"> (выходной день)</span>}
                </span>
                <b className={cn('tabular-nums', d.delta > 0 ? 'text-[#B42328]' : 'text-[#A15C00]')}>{fmt(d.delta)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-4 text-sm font-medium text-[var(--a-text)]">За месяц</p>
      <ul className="mt-1 space-y-0.5 text-sm text-[var(--a-text-secondary)]">
        <li>{norm.shifts} рабочих смен</li>
        {reasons.map((k) => (
          <li key={k}>
            {norm.byType[k]} {BREAKDOWN_LABELS[k]}
          </li>
        ))}
      </ul>
      {!hasNorm && <p className="mt-3 text-xs text-[var(--a-text-muted)]">Норма часов не задана — её можно указать в карточке мастера.</p>}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <Link to={weeklyTemplateHref} className="text-sm text-[var(--a-link)] hover:underline">Шаблон недели →</Link>
        <div className="flex gap-2">
          <AButton variant="ghost" onClick={onClose}>Закрыть</AButton>
          <AButton variant="primary" onClick={onEditSchedule}>Изменить график</AButton>
        </div>
      </div>
    </AModal>
  )
}
