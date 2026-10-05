import { useEffect, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import { cn } from '../../utils/cn'

export interface ChatAttachment {
  url: string
  type: 'image' | 'video' | 'file'
  name: string
}

export interface ChatMessage {
  kind: 'message'
  id: string
  senderType: 'customer' | 'staff'
  body: string
  createdAt: string
  authorName?: string
  attachmentUrl?: string
  attachmentType?: 'image' | 'video' | 'file'
  attachmentName?: string
}

export interface ChatEvent {
  kind: 'event'
  id: string
  type: string
  body: string
  createdAt: string
  authorName?: string
}

export type ChatItem = ChatMessage | ChatEvent

const POLL_INTERVAL_MS = 8000
const MAX_ATTACHMENT_MB = 30

function Attachment({ url, type, name }: { url: string; type: 'image' | 'video' | 'file'; name?: string }) {
  if (type === 'image') {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block">
        <img src={url} alt={name ?? ''} className="max-h-64 w-full rounded-lg object-cover" />
      </a>
    )
  }
  if (type === 'video') {
    return <video src={url} controls className="max-h-64 w-full rounded-lg" />
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2 text-sm hover:bg-black/10"
    >
      <Icon name="file" size={16} className="shrink-0" />
      <span className="truncate">{name ?? 'Файл'}</span>
    </a>
  )
}

export function ChatThread({
  selfType,
  fetchMessages,
  sendMessage,
  uploadFile,
  emptyLabel = 'Сообщений пока нет',
  placeholder = 'Напишите сообщение…',
}: {
  selfType: 'customer' | 'staff'
  fetchMessages: () => Promise<ChatItem[]>
  sendMessage: (body: string, attachment?: ChatAttachment) => Promise<ChatMessage>
  uploadFile?: (file: File) => Promise<ChatAttachment>
  emptyLabel?: string
  placeholder?: string
}) {
  const [messages, setMessages] = useState<ChatItem[] | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const data = await fetchMessages()
      if (!cancelled) setMessages(data)
    }
    load()
    const interval = setInterval(load, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [messages])

  async function submit() {
    const body = draft.trim()
    if (!body) return
    setSending(true)
    try {
      const created = await sendMessage(body)
      setMessages((prev) => [...(prev ?? []), created])
      setDraft('')
    } finally {
      setSending(false)
    }
  }

  async function handleFilePicked(file: File) {
    if (!uploadFile) return
    setError(null)
    if (file.size > MAX_ATTACHMENT_MB * 1024 * 1024) {
      setError(`Файл слишком большой (максимум ${MAX_ATTACHMENT_MB} МБ)`)
      return
    }
    setUploading(true)
    try {
      const attachment = await uploadFile(file)
      const created = await sendMessage(draft.trim(), attachment)
      setMessages((prev) => [...(prev ?? []), created])
      setDraft('')
    } catch {
      setError('Не удалось отправить файл — попробуйте другой формат (фото, видео, PDF)')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto px-1 py-2">
        {messages === null ? (
          <p className="px-2 text-sm text-graphite-400">Загрузка…</p>
        ) : messages.length === 0 ? (
          <p className="px-2 text-sm text-graphite-400">{emptyLabel}</p>
        ) : (
          messages.map((m) => {
            if (m.kind === 'event') {
              return (
                <div key={m.id} className="px-2 py-1 text-center">
                  <span className="text-[12px] text-graphite-400">{m.body}</span>
                  <span className="ml-1.5 text-[11px] text-graphite-300">
                    {new Date(m.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              )
            }
            const own = m.senderType === selfType
            // Color follows who sent it (customer vs. staff/master), not "is this mine" — matches
            // real chat UIs where a message's color is a property of the sender, not the viewer.
            const bubbleColor = m.senderType === 'customer' ? 'bg-graphite-100 text-graphite-950' : 'bg-[#FFF4CC] text-graphite-950'
            return (
              <div key={m.id} className={cn('flex', own ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[80%] rounded-2xl px-3 py-2', bubbleColor)}>
                  {m.attachmentUrl && m.attachmentType && (
                    <div className={cn(m.body && 'mb-1.5')}>
                      <Attachment url={m.attachmentUrl} type={m.attachmentType} name={m.attachmentName} />
                    </div>
                  )}
                  {m.body && <p className="whitespace-pre-wrap text-sm">{m.body}</p>}
                  <p className="mt-1 text-[11px] text-graphite-500">
                    {m.senderType === 'staff' && !own ? `${m.authorName ?? 'Сотрудник'} · ` : ''}
                    {new Date(m.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            )
          })
        )}
      </div>
      {error && <p className="px-1 pb-1 text-xs text-danger">{error}</p>}
      <div className="mt-2 flex gap-2 border-t border-graphite-100 pt-3">
        {uploadFile && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) handleFilePicked(file)
              }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || sending}
              title="Прикрепить фото, видео или PDF"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-graphite-200 text-graphite-500 hover:border-graphite-400 hover:text-graphite-700 disabled:opacity-40"
            >
              {uploading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <Icon name="file" size={16} />
              )}
            </button>
          </>
        )}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={placeholder}
          className="h-10 flex-1 rounded-xl border border-graphite-200 px-3 text-sm outline-none focus:border-graphite-950"
        />
        <button
          onClick={submit}
          disabled={sending || uploading || !draft.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-graphite-950 text-white disabled:opacity-40"
          aria-label="Отправить"
        >
          <Icon name="send" size={16} />
        </button>
      </div>
    </div>
  )
}
