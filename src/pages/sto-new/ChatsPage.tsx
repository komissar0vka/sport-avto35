import { useRef, useState } from 'react'
import * as adminApi from '../../api/admin'
import * as deskApi from '../../api/stoDesk'
import { Icon } from '../../components/ui/Icon'
import { ACard, AAvatar, AButton } from '../../components/admin-ui'
import { ChatThread } from '../../components/features/ChatThread'
import { useAsync } from '../../hooks/useAsync'
import { useAdminShopStore } from '../../store/useAdminShopStore'
import { cn } from '../../utils/cn'
import { EmptyState, PageTitle, StatusChip, dayLabel, telHref, useDesk } from './shared'

function ago(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

const ATTACHMENT_LABEL: Record<string, string> = { image: '📷 Фото', video: '🎬 Видео', pdf: '📄 Документ' }

// All booking conversations in one inbox, newest first — so a client's message never sits
// unread inside a booking card nobody opened.
export default function ChatsPage() {
  const { shopId } = useAdminShopStore()
  const { version, refresh, openBooking } = useDesk()
  const { data, loading } = useAsync(() => deskApi.getChats(shopId), [shopId, version])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const markedRead = useRef(new Set<string>())
  const chats = (data ?? []).filter((c) => !onlyUnread || c.unread > 0)
  const active = (data ?? []).find((c) => c.bookingId === activeId) ?? null

  async function openCard() {
    if (!active) return
    const day = await adminApi.getBookings({ date: active.date, shopId: shopId ?? undefined })
    const b = day.find((x) => x.id === active.bookingId)
    if (b) openBooking(b)
  }

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageTitle title="Чаты" subtitle="Переписка с клиентами по записям" />
      <ACard className="grid h-[calc(100vh-190px)] min-h-[480px] grid-cols-1 overflow-hidden md:grid-cols-[340px_1fr]">
        <div className={cn('flex min-h-0 flex-col border-r border-[var(--a-border-light)]', active && 'hidden md:flex')}>
          <div className="flex items-center gap-2 border-b border-[var(--a-border-light)] px-3 py-2.5">
            {(['all', 'unread'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setOnlyUnread(f === 'unread')}
                className={cn(
                  'rounded-full px-3 py-1 text-[13px] font-medium',
                  onlyUnread === (f === 'unread') ? 'bg-[var(--a-text)] text-white' : 'text-[var(--a-text-secondary)] hover:bg-[#F5F6F8]',
                )}
              >
                {f === 'all' ? 'Все' : 'Непрочитанные'}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading && !data ? (
              <p className="p-6 text-center text-sm text-[var(--a-text-muted)]">Загрузка…</p>
            ) : chats.length === 0 ? (
              <EmptyState icon={<Icon name="chat" size={28} />} title={onlyUnread ? 'Непрочитанных нет' : 'Переписок пока нет'} />
            ) : (
              chats.map((c) => (
                <button
                  key={c.bookingId}
                  onClick={() => setActiveId(c.bookingId)}
                  className={cn(
                    'flex w-full gap-2.5 border-b border-[var(--a-border-light)] px-3 py-2.5 text-left hover:bg-[#FAFAFB]',
                    c.bookingId === activeId && 'bg-[var(--a-accent-light)]/60',
                  )}
                >
                  <AAvatar label={c.contactName || '?'} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className={cn('min-w-0 flex-1 truncate text-sm text-[var(--a-text)]', c.unread > 0 ? 'font-semibold' : 'font-medium')}>{c.contactName || 'Клиент'}</span>
                      <span className="shrink-0 text-[11px] text-[var(--a-text-muted)]">{ago(c.lastAt)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={cn('min-w-0 flex-1 truncate text-[13px]', c.unread > 0 ? 'text-[var(--a-text)]' : 'text-[var(--a-text-muted)]')}>
                        {c.lastSender === 'staff' && 'Вы: '}
                        {c.lastBody || (c.lastAttachment ? ATTACHMENT_LABEL[c.lastAttachment] ?? 'Вложение' : '')}
                      </span>
                      {c.unread > 0 && <span className="shrink-0 rounded-full bg-[var(--a-accent)] px-1.5 text-[11px] font-semibold leading-5 text-white">{c.unread}</span>}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--a-text-muted)]">
                      {dayLabel(c.date)} {c.time.slice(0, 5)} · {c.serviceTitle}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className={cn('flex min-h-0 flex-col', !active && 'hidden md:flex')}>
          {!active ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={<Icon name="chat" size={32} />} title="Выберите диалог" hint="Слева — все переписки по записям этого филиала, новые сверху." />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--a-border-light)] px-4 py-2.5">
                <button onClick={() => setActiveId(null)} className="rounded-lg p-1.5 text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] md:hidden" aria-label="Назад">
                  <Icon name="chevronLeft" size={18} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-[var(--a-text)]">{active.contactName || 'Клиент'}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--a-text-secondary)]">
                    <span>
                      {dayLabel(active.date)} {active.time.slice(0, 5)} · {active.serviceTitle}
                    </span>
                    <StatusChip status={active.status} />
                  </div>
                </div>
                {active.contactPhone && (
                  <a href={telHref(active.contactPhone)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--a-border)] px-3 text-sm font-medium text-[var(--a-text)] hover:border-[var(--a-text-muted)]">
                    <Icon name="phone" size={15} /> Позвонить
                  </a>
                )}
                <AButton className="h-9" onClick={openCard}>Открыть запись</AButton>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden p-3">
                <ChatThread
                  key={active.bookingId}
                  selfType="staff"
                  fetchMessages={async () => {
                    const items = await adminApi.getBookingMessages(active.bookingId)
                    // Opening the thread marks it read server-side — let badges catch up once.
                    // (ChatThread keeps this first closure for its polling, so guard with a ref.)
                    if (!markedRead.current.has(active.bookingId)) {
                      markedRead.current.add(active.bookingId)
                      if (active.unread > 0) refresh()
                    }
                    return items
                  }}
                  sendMessage={async (body, attachment) => {
                    const msg = await adminApi.sendBookingMessage(active.bookingId, body, attachment)
                    refresh()
                    return msg
                  }}
                  uploadFile={(file) => adminApi.uploadBookingChatFile(active.bookingId, file)}
                  emptyLabel="Сообщений пока нет"
                  placeholder="Ответить клиенту…"
                />
              </div>
            </>
          )}
        </div>
      </ACard>
    </div>
  )
}
