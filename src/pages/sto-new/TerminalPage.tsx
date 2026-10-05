import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AdminBooking, BookingMessage, BookingStatus, Employee } from '../../api/admin'
import { Icon } from '../../components/ui/Icon'
import { AAvatar, AButton, AInput, AModal } from '../../components/admin-ui'
import { terminalApi, verifyPassword } from '../../api/users'
import { ApiError } from '../../api/client'
import { ChatThread } from '../../components/features/ChatThread'
import { useAsync } from '../../hooks/useAsync'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'
import { useShopSchedule } from './useShopSchedule'
import { BASE, STATUS_META, StatusChip, addDaysIso, clientOf, durationOf, hhmm, toMin, todayIso, useDesk, useShopBookings, vehicleOf } from './shared'

// «Режим мастера» — a shop-floor terminal on the СТО computer. Masters have no accounts: the
// terminal runs inside the branch administrator's session, a master taps their name and the
// server issues a master-scoped terminal session — every call then only ever returns that
// master's own bookings (enforced server-side, /api/admin/terminal/*): client, car, service,
// comments, files, the chat with *their* clients and the three work statuses. Leaving the mode
// needs the administrator's password; until then the rest of the workspace is locked on this
// computer (see TERMINAL_LOCK in StoNewLayout).

export const TERMINAL_LOCK = 'sto-terminal-lock'

const IDLE_MS = 5 * 60 * 1000
const WORK_STATUSES: { status: BookingStatus; label: string; icon: 'check' | 'wrench' | 'checkCircle' }[] = [
  { status: 'arrived', label: 'Клиент пришёл', icon: 'check' },
  { status: 'in_progress', label: 'В работе', icon: 'wrench' },
  { status: 'completed', label: 'Завершена', icon: 'checkCircle' },
]

export default function TerminalPage() {
  const navigate = useNavigate()
  const { shops, shopId } = useAdminShopStore()
  const shop = shops.find((s) => s.id === shopId)
  const today = todayIso()
  const [session, setSession] = useState<{ masterId: string; token: string } | null>(null)
  const [endedNote, setEndedNote] = useState<string | null>(null)
  const [exitOpen, setExitOpen] = useState(false)
  const [now, setNow] = useState(new Date())
  const { data: bookings } = useShopBookings(shopId, today, addDaysIso(today, 1))
  const schedule = useShopSchedule(shopId, today, today, bookings)
  const master = schedule.masters.find((m) => m.id === session?.masterId) ?? null

  // Lock this computer into the terminal until an administrator leaves it with their password.
  useEffect(() => {
    try {
      localStorage.setItem(TERMINAL_LOCK, '1')
    } catch {
      // storage unavailable — the lock just won't survive a reload
    }
  }, [])

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])

  async function pick(masterId: string) {
    try {
      const token = await terminalApi.start(masterId)
      setEndedNote(null)
      setSession({ masterId, token })
    } catch {
      setEndedNote('Не удалось открыть сессию мастера')
    }
  }
  function endSession(note?: string) {
    if (session) terminalApi.end(session.token)
    setSession(null)
    setEndedNote(note ?? null)
  }

  // Shared screen: after a while without touches, the master's session ends.
  useEffect(() => {
    if (!session) return
    let timer = setTimeout(() => endSession('Сессия мастера завершена — прошло 5 минут без действий'), IDLE_MS)
    const reset = () => {
      clearTimeout(timer)
      timer = setTimeout(() => endSession('Сессия мастера завершена — прошло 5 минут без действий'), IDLE_MS)
    }
    window.addEventListener('pointerdown', reset)
    window.addEventListener('keydown', reset)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', reset)
      window.removeEventListener('keydown', reset)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token])

  return (
    <div className="admin-scope flex min-h-screen flex-col bg-[#F0F2F5]">
      <header className="flex items-center gap-3 bg-[#1C1C1C] px-5 py-3 text-white">
        <img src="/img/brand/logo-mark.png" alt="" className="h-8 w-8 rounded-lg bg-white object-contain" />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">Режим мастера</div>
          <div className="truncate text-xs text-white/60">{shop?.name}</div>
        </div>
        <div className="text-right">
          <div className="text-xl font-semibold tabular-nums">{now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</div>
          <div className="text-xs capitalize text-white/60">{now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
        {master && (
          <button onClick={() => endSession()} className="ml-3 rounded-lg bg-white/10 px-4 py-2.5 text-sm font-medium hover:bg-white/20">
            Сменить мастера
          </button>
        )}
        <button onClick={() => setExitOpen(true)} className="rounded-lg px-3 py-2.5 text-sm text-white/70 hover:bg-white/10 hover:text-white" title="Нужен пароль администратора">
          Завершить режим мастера
        </button>
      </header>

      {endedNote && !session && (
        <div className="mx-auto mt-5 w-full max-w-[1100px] px-5">
          <p className="rounded-xl bg-[#FFF8EB] px-4 py-3 text-[15px] font-medium text-[#A15C00]">🔒 {endedNote}</p>
        </div>
      )}

      {!master || !session ? (
        <PickMaster masters={schedule.masters} working={schedule.workingOn(today).map((m) => m.id)} bookings={bookings ?? []} onPick={pick} />
      ) : (
        <MasterDesk key={session.token} master={master} token={session.token} onExpired={() => endSession('Сессия мастера завершена')} />
      )}

      {exitOpen && (
        <ExitModal
          onClose={() => setExitOpen(false)}
          onUnlocked={() => {
            endSession()
            try {
              localStorage.removeItem(TERMINAL_LOCK)
            } catch {
              // ignore
            }
            navigate(BASE)
          }}
        />
      )}
    </div>
  )
}

function ExitModal({ onClose, onUnlocked }: { onClose: () => void; onUnlocked: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return (
    <AModal open onClose={onClose} title="Завершить режим мастера" width={420}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          const ok = await verifyPassword(password)
          setBusy(false)
          if (ok) onUnlocked()
          else setError(true)
        }}
      >
        <p className="text-sm text-[var(--a-text-secondary)]">Введите пароль администратора, который открыл режим мастера на этом компьютере.</p>
        <AInput type="password" className="mt-3" value={password} onChange={(e) => (setPassword(e.target.value), setError(false))} autoFocus />
        {error && <p className="mt-2 text-sm text-[var(--a-danger)]">Неверный пароль</p>}
        <div className="mt-4 flex justify-end gap-2">
          <AButton variant="ghost" type="button" onClick={onClose}>Отмена</AButton>
          <AButton variant="primary" type="submit" loading={busy} disabled={!password}>Завершить</AButton>
        </div>
      </form>
    </AModal>
  )
}

function PickMaster({ masters, working, bookings, onPick }: { masters: Employee[]; working: string[]; bookings: AdminBooking[]; onPick: (id: string) => void }) {
  const today = todayIso()
  const onShift = masters.filter((m) => working.includes(m.id))
  const others = masters.filter((m) => !working.includes(m.id))
  const tile = (m: Employee, dim: boolean) => {
    const mine = bookings.filter((b) => b.masterId === m.id && b.date === today && b.status !== 'cancelled')
    const next = mine.find((b) => ['pending', 'confirmed', 'arrived'].includes(b.status))
    return (
      <button
        key={m.id}
        onClick={() => onPick(m.id)}
        className={cn('flex items-center gap-4 rounded-2xl border bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md', dim ? 'border-transparent opacity-60' : 'border-[var(--a-border)]')}
      >
        <AAvatar label={m.fullName ?? m.username} size={56} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-semibold text-[var(--a-text)]">{m.fullName ?? m.username}</span>
          <span className="block truncate text-sm text-[var(--a-text-secondary)]">{m.position || 'Мастер'}</span>
          <span className="mt-1 block text-sm text-[var(--a-text)]">
            {mine.length ? `Записей сегодня: ${mine.length}` : 'Записей сегодня нет'}
            {next && <span className="text-[var(--a-text-secondary)]"> · ближайшая {next.time.slice(0, 5)}</span>}
          </span>
        </span>
        <Icon name="chevronRight" size={22} className="text-[var(--a-text-muted)]" />
      </button>
    )
  }
  return (
    <main className="mx-auto w-full max-w-[1100px] flex-1 px-5 py-8">
      <h1 className="text-2xl font-semibold text-[var(--a-text)]">Кто вы?</h1>
      <p className="mt-1 text-[var(--a-text-secondary)]">Нажмите на своё имя, чтобы увидеть свои записи на сегодня.</p>
      <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">{onShift.map((m) => tile(m, false))}</div>
      {others.length > 0 && (
        <>
          <p className="mt-8 text-sm font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Сегодня не на смене</p>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">{others.map((m) => tile(m, true))}</div>
        </>
      )}
    </main>
  )
}

function MasterDesk({ master, token, onExpired }: { master: Employee; token: string; onExpired: () => void }) {
  const today = todayIso()
  const { version } = useDesk()
  // Only this master's bookings, straight from the terminal endpoint (server-scoped).
  const { data, error } = useAsync(() => terminalApi.bookings(token), [token, version])
  useEffect(() => {
    if (error) onExpired()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error])
  const bookings = useMemo(() => data ?? [], [data])
  const [day, setDay] = useState<'today' | 'tomorrow'>('today')
  const date = day === 'today' ? today : addDaysIso(today, 1)
  const list = useMemo(() => bookings.filter((b) => b.date === date).sort((a, b) => a.time.localeCompare(b.time)), [bookings, date])
  const [openId, setOpenId] = useState<string | null>(null)
  useEffect(() => {
    // Default to the booking that's happening now / next.
    if (openId && list.some((b) => b.id === openId)) return
    const next = list.find((b) => ['arrived', 'in_progress'].includes(b.status)) ?? list.find((b) => ['pending', 'confirmed'].includes(b.status)) ?? list[0]
    setOpenId(next?.id ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list])
  const open = list.find((b) => b.id === openId) ?? null

  return (
    <main className="grid flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-[380px_minmax(0,1fr)]">
      <section className="flex flex-col rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <AAvatar label={master.fullName ?? master.username} size={44} />
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold">{master.fullName}</div>
            <div className="text-sm text-[var(--a-text-secondary)]">{master.position || 'Мастер'}</div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 rounded-xl bg-[#F0F2F5] p-1">
          {(['today', 'tomorrow'] as const).map((d) => (
            <button key={d} onClick={() => setDay(d)} className={cn('rounded-lg py-2 text-sm font-semibold', day === d ? 'bg-white shadow-sm' : 'text-[var(--a-text-secondary)]')}>
              {d === 'today' ? 'Сегодня' : 'Завтра'} · {bookings.filter((b) => b.date === (d === 'today' ? today : addDaysIso(today, 1))).length}
            </button>
          ))}
        </div>
        <ul className="mt-3 flex-1 space-y-2 overflow-y-auto">
          {list.length === 0 && <li className="py-10 text-center text-[var(--a-text-muted)]">Записей нет</li>}
          {list.map((b) => (
            <li key={b.id}>
              <button
                onClick={() => setOpenId(b.id)}
                className={cn('w-full rounded-xl border p-3 text-left', b.id === openId ? 'border-[var(--a-accent)] bg-[var(--a-accent-light)]/40' : 'border-[var(--a-border)] hover:border-[var(--a-text-muted)]')}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg font-semibold tabular-nums">
                    {b.time.slice(0, 5)}–{hhmm(toMin(b.time) + durationOf(b))}
                  </span>
                  <StatusChip status={b.status} />
                </div>
                <div className="mt-0.5 truncate font-medium">{b.serviceTitle}</div>
                <div className="truncate text-sm text-[var(--a-text-secondary)]">
                  {vehicleOf(b) ?? 'Авто не указано'} · {clientOf(b)}
                </div>
                {b.unreadCount > 0 && <div className="mt-1 text-sm font-semibold text-[var(--a-accent)]">💬 {b.unreadCount} новых сообщения</div>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {open ? <BookingPanel key={open.id} booking={open} token={token} /> : <section className="flex items-center justify-center rounded-2xl bg-white text-[var(--a-text-muted)] shadow-sm">Выберите запись слева</section>}
    </main>
  )
}

function BookingPanel({ booking: b, token }: { booking: AdminBooking; token: string }) {
  const { refresh, version } = useDesk()
  const pushToast = useToastStore((s) => s.push)
  const { data: notes } = useAsync(() => terminalApi.notes(token, b.id), [b.id, version])
  const { data: timeline } = useAsync(() => terminalApi.messages(token, b.id), [b.id, version])
  async function setStatus(status: 'arrived' | 'in_progress' | 'completed') {
    try {
      await terminalApi.setStatus(token, b.id, status)
      pushToast(`${STATUS_META[status].short}`, 'success')
      refresh()
    } catch (err) {
      pushToast(err instanceof ApiError && err.status === 401 ? 'Сессия мастера завершена' : 'Не удалось изменить статус', 'error')
    }
  }
  const files = (timeline ?? []).filter((m): m is BookingMessage => m.kind === 'message' && !!m.attachmentUrl)
  const v = b.vehicle
  const current = WORK_STATUSES.findIndex((s) => s.status === b.status)

  return (
    <section className="grid min-h-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-3xl font-semibold tabular-nums">
              {b.time.slice(0, 5)}–{hhmm(toMin(b.time) + durationOf(b))}
            </div>
            <div className="mt-1 text-xl font-medium">{b.serviceTitle}</div>
          </div>
          <span className={cn('rounded-full px-3 py-1 text-sm font-semibold', STATUS_META[b.status].chip)}>{STATUS_META[b.status].label}</span>
        </div>

        {/* Work statuses — big, for gloves and a quick tap */}
        <div className="grid grid-cols-3 gap-2">
          {WORK_STATUSES.map((s, i) => {
            const done = current >= i && current !== -1
            const isNow = b.status === s.status
            return (
              <button
                key={s.status}
                disabled={isNow || b.status === 'cancelled' || b.status === 'no_show'}
                onClick={() => setStatus(s.status as 'arrived' | 'in_progress' | 'completed')}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-4 text-base font-semibold transition',
                  isNow ? 'border-[var(--a-accent)] bg-[var(--a-accent)] text-white' : done ? 'border-[#35B86B]/40 bg-[#E8F7ED] text-[#1E7A45]' : 'border-[var(--a-border)] bg-white hover:border-[var(--a-text)]',
                )}
              >
                <Icon name={s.icon} size={26} />
                {s.label}
              </button>
            )
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-[#F5F6F8] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Автомобиль</p>
            {v ? (
              <>
                <p className="mt-1 text-lg font-semibold">{[v.make, v.model].filter(Boolean).join(' ')} {v.year && <span className="font-normal text-[var(--a-text-secondary)]">{v.year}</span>}</p>
                <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                  {v.plate && (<><dt className="text-[var(--a-text-muted)]">Госномер</dt><dd className="font-semibold tracking-wide">{v.plate}</dd></>)}
                  {v.mileage !== undefined && (<><dt className="text-[var(--a-text-muted)]">Пробег</dt><dd>{v.mileage.toLocaleString('ru-RU')} км</dd></>)}
                  {v.engine && (<><dt className="text-[var(--a-text-muted)]">Двигатель</dt><dd>{v.engine}</dd></>)}
                  {v.transmission && (<><dt className="text-[var(--a-text-muted)]">КПП</dt><dd>{v.transmission}</dd></>)}
                  {v.vin && (<><dt className="text-[var(--a-text-muted)]">VIN</dt><dd className="font-mono text-xs">{v.vin}</dd></>)}
                </dl>
              </>
            ) : (
              <p className="mt-1 text-sm text-[var(--a-text-muted)]">Не указан</p>
            )}
          </div>
          <div className="rounded-xl bg-[#F5F6F8] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Клиент</p>
            <p className="mt-1 text-lg font-semibold">{clientOf(b)}</p>
            <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Жалоба / комментарий клиента</p>
            <p className="mt-0.5 text-sm">{b.comment || <span className="text-[var(--a-text-muted)]">—</span>}</p>
          </div>
        </div>

        {(notes?.length ?? 0) > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Заметки администратора</p>
            <ul className="mt-1 space-y-1">
              {notes!.map((n) => (
                <li key={n.id} className="rounded-lg border-l-4 border-[#F5A524] bg-[#FFFBF2] px-3 py-1.5 text-sm">
                  {n.body}
                  {n.authorName && <span className="text-xs text-[var(--a-text-muted)]"> — {n.authorName}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--a-text-muted)]">Фото и файлы · {files.length}</p>
          {files.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--a-text-muted)]">Нет вложений. Фото можно отправить в чат справа.</p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-2">
              {files.map((f) =>
                f.attachmentType === 'image' ? (
                  <a key={f.id} href={f.attachmentUrl} target="_blank" rel="noreferrer">
                    <img src={f.attachmentUrl} alt={f.attachmentName ?? ''} className="h-24 w-24 rounded-lg object-cover" />
                  </a>
                ) : (
                  <a key={f.id} href={f.attachmentUrl} target="_blank" rel="noreferrer" className="flex h-24 w-32 flex-col items-center justify-center gap-1 rounded-lg bg-[#F5F6F8] px-2 text-center text-xs">
                    <Icon name="file" size={22} />
                    <span className="line-clamp-2">{f.attachmentName ?? 'Файл'}</span>
                  </a>
                ),
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex min-h-[420px] flex-col rounded-2xl bg-white p-4 shadow-sm">
        <p className="mb-2 text-sm font-semibold">Чат с клиентом</p>
        <div className="min-h-0 flex-1">
          <ChatThread
            key={b.id}
            selfType="staff"
            fetchMessages={() => terminalApi.messages(token, b.id)}
            sendMessage={(body, attachment) => terminalApi.send(token, b.id, body, attachment)}
            uploadFile={(file) => terminalApi.upload(token, b.id, file)}
            emptyLabel="Сообщений пока нет"
            placeholder="Написать клиенту…"
          />
        </div>
      </div>
    </section>
  )
}
