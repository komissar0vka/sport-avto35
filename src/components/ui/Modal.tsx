import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full'
  /** Skip the built-in padding/title bar so children can render full-bleed columns; children are responsible for their own close affordance. */
  bare?: boolean
}

const sizeClasses = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-[1180px]',
  // Near-fullscreen but never edge-to-edge on large monitors — used by dense CRM-style cards
  // (e.g. the booking detail modal) that manage their own internal scroll/footer layout.
  full: 'max-w-[min(1200px,calc(100vw-40px))]',
}
const heightClasses = { sm: 'max-h-[90vh]', md: 'max-h-[90vh]', lg: 'max-h-[90vh]', xl: 'max-h-[90vh]', full: 'max-h-[min(880px,calc(100vh-40px))]' }

export function Modal({ open, onClose, title, children, size = 'md', bare = false }: ModalProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 animate-[fadeIn_0.15s_ease] bg-ink/50" onClick={onClose} />
      <div
        className={`relative z-10 flex w-full ${sizeClasses[size]} ${heightClasses[size]} flex-col rounded-2xl bg-white shadow-2xl animate-[modalIn_0.18s_ease] ${bare ? 'overflow-hidden' : 'overflow-y-auto p-6'}`}
      >
        {!bare && title && (
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-graphite-950">{title}</h2>
            <button onClick={onClose} className="rounded-full p-1.5 text-graphite-500 hover:bg-graphite-100" aria-label="Закрыть">
              <Icon name="close" size={20} />
            </button>
          </div>
        )}
        {children}
      </div>
      {bare && (
        <button
          onClick={onClose}
          aria-label="Закрыть"
          className="absolute right-4 top-4 z-20 rounded-full bg-white/90 p-2 text-graphite-500 shadow-md hover:bg-white hover:text-graphite-950"
        >
          <Icon name="close" size={20} />
        </button>
      )}
      <style>{`
        @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes modalIn { from { opacity: 0; transform: translateY(8px) scale(0.98) } to { opacity: 1; transform: none } }
      `}</style>
    </div>,
    document.body,
  )
}
