import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { ImagePlaceholder } from '../ui/Placeholder'
import { askAssistant } from '../../api/ai'
import type { AiMessage, Product, ServiceType, Order } from '../../types'
import { formatPrice } from '../../utils/format'
import { useCartStore } from '../../store/useCartStore'
import { useToastStore } from '../../store/useToastStore'
import { cn } from '../../utils/cn'

const SUGGESTIONS = [
  'Нужны тормозные колодки на Kia Rio 2018',
  'Машина вибрирует при торможении',
  'Какое масло залить?',
  'Где мой заказ 10234?',
]

function AttachmentBlock({ attachment }: { attachment: NonNullable<AiMessage['attachments']>[number] }) {
  const addItem = useCartStore((s) => s.addItem)
  const pushToast = useToastStore((s) => s.push)

  if (attachment.kind === 'products') {
    const products = attachment.payload as Product[]
    return (
      <div className="mt-2 space-y-2">
        {products.map((p) => (
          <div key={p.id} className="flex items-center gap-2.5 rounded-xl border border-graphite-100 p-2">
            <ImagePlaceholder
              seed={p.sku}
              src={p.images[0]}
              fallbackImage="/img/placeholders/product-no-photo.jpg"
              className="h-11 w-11 shrink-0 rounded-lg"
            />
            <div className="min-w-0 flex-1">
              <Link to={`/product/${p.id}`} className="line-clamp-1 text-xs font-medium text-graphite-950 hover:text-accent">
                {p.title}
              </Link>
              <span className="text-xs text-graphite-400">{p.brand} · {formatPrice(p.price)}</span>
            </div>
            <button
              onClick={() => {
                addItem(p.id)
                pushToast(`${p.title} добавлен в корзину`)
              }}
              className="shrink-0 rounded-full bg-graphite-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-graphite-800"
            >
              В корзину
            </button>
          </div>
        ))}
      </div>
    )
  }

  if (attachment.kind === 'services') {
    const services = attachment.payload as ServiceType[]
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        {services.map((s) => (
          <Link
            key={s.id}
            to={`/service/${s.slug}`}
            className="rounded-full border border-graphite-200 px-3 py-1.5 text-xs font-medium text-graphite-700 hover:border-graphite-950"
          >
            {s.title}
          </Link>
        ))}
      </div>
    )
  }

  if (attachment.kind === 'order-status') {
    const order = attachment.payload as Order
    return (
      <Link to={`/account/orders/${order.id}`} className="mt-2 block rounded-xl border border-graphite-100 p-2.5 text-xs hover:border-graphite-950">
        Открыть заказ №{order.number} →
      </Link>
    )
  }

  return null
}

export function AiAssistant() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      timestamp: Date.now(),
      text: 'Здравствуйте! Я ассистент Спорт-авто. Помогу подобрать запчасти по вашему автомобилю, посоветую масло, запишу на сервис или проверю статус заказа.',
    },
  ])
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, thinking])

  async function send(text: string) {
    if (!text.trim() || thinking) return
    const userMsg: AiMessage = { id: `u${Date.now()}`, role: 'user', text, timestamp: Date.now() }
    setMessages((m) => [...m, userMsg])
    setInput('')
    setThinking(true)
    const reply = await askAssistant(text)
    setThinking(false)
    setMessages((m) => [
      ...m,
      { id: `a${Date.now()}`, role: 'assistant', text: reply.text, timestamp: Date.now(), attachments: reply.attachments },
    ])
  }

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'fixed bottom-20 right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-graphite-950 px-5 text-sm font-semibold text-white shadow-2xl transition-transform hover:scale-105 lg:bottom-6 lg:right-6',
        )}
      >
        <Icon name="ai" size={20} className="text-accent" />
        Ассистент Спорт-авто
      </button>

      {open && (
        <div className="fixed inset-x-4 bottom-36 top-auto z-50 flex h-[70vh] max-h-[560px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-graphite-100 sm:inset-x-auto sm:right-6 sm:w-[380px] lg:bottom-24">
          <div className="flex items-center justify-between border-b border-graphite-100 bg-graphite-950 px-4 py-3.5 text-white">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Icon name="ai" size={18} className="text-accent" /> Ассистент Спорт-авто
            </span>
            <button onClick={() => setOpen(false)} aria-label="Закрыть" className="rounded-full p-1 hover:bg-white/10">
              <Icon name="close" size={18} />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((m) => (
              <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div
                  className={cn(
                    'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-snug',
                    m.role === 'user' ? 'bg-graphite-950 text-white' : 'bg-graphite-50 text-graphite-800',
                  )}
                >
                  {m.text}
                  {m.attachments?.map((a, i) => <AttachmentBlock key={i} attachment={a} />)}
                </div>
              </div>
            ))}
            {thinking && (
              <div className="flex justify-start">
                <div className="flex items-center gap-1 rounded-2xl bg-graphite-50 px-3.5 py-3">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-graphite-400" style={{ animationDelay: `${i * 0.12}s` }} />
                  ))}
                </div>
              </div>
            )}
          </div>

          {messages.length <= 1 && (
            <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 pb-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="shrink-0 whitespace-nowrap rounded-full border border-graphite-200 px-3 py-1.5 text-xs text-graphite-600 hover:border-graphite-950"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              send(input)
            }}
            className="flex items-center gap-2 border-t border-graphite-100 p-3"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Спросите что угодно про автомобиль…"
              className="h-10 flex-1 rounded-full border border-graphite-200 px-4 text-sm focus:border-graphite-950 focus:outline-none"
            />
            <button type="submit" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white hover:bg-accent-dark" aria-label="Отправить">
              <Icon name="arrowRight" size={18} />
            </button>
          </form>
        </div>
      )}
    </>
  )
}
