import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { cn } from '../../utils/cn'

interface DrawerProps {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  side?: 'right' | 'left' | 'bottom'
  width?: string
}

export function Drawer({ open, onClose, title, children, side = 'right', width = 'max-w-md' }: DrawerProps) {
  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [open])

  if (!open) return null

  const positionClasses =
    side === 'right'
      ? `right-0 top-0 h-full w-full ${width} animate-[slideInRight_0.22s_cubic-bezier(0.32,0.72,0,1)]`
      : side === 'left'
        ? `left-0 top-0 h-full w-full ${width} animate-[slideInLeft_0.22s_cubic-bezier(0.32,0.72,0,1)]`
        : `left-0 bottom-0 w-full max-h-[85vh] rounded-t-2xl animate-[slideInUp_0.22s_cubic-bezier(0.32,0.72,0,1)]`

  return createPortal(
    <div className="fixed inset-0 z-[100]">
      <div className="absolute inset-0 bg-ink/50" onClick={onClose} />
      <div className={cn('absolute flex flex-col bg-white shadow-2xl', positionClasses)}>
        <div className="flex items-center justify-between border-b border-graphite-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-graphite-950">{title}</h2>
          <button onClick={onClose} className="rounded-full p-1.5 text-graphite-500 hover:bg-graphite-100" aria-label="Закрыть">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
      <style>{`
        @keyframes slideInRight { from { transform: translateX(100%) } to { transform: translateX(0) } }
        @keyframes slideInLeft { from { transform: translateX(-100%) } to { transform: translateX(0) } }
        @keyframes slideInUp { from { transform: translateY(100%) } to { transform: translateY(0) } }
      `}</style>
    </div>,
    document.body,
  )
}
