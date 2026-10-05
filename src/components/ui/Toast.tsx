import { createPortal } from 'react-dom'
import { useToastStore } from '../../store/useToastStore'
import { Icon } from './Icon'
import { cn } from '../../utils/cn'

const variantClasses = {
  success: 'bg-graphite-950 text-white',
  error: 'bg-danger text-white',
  info: 'bg-white text-graphite-950 border border-graphite-200',
}

const variantIcon = {
  success: 'checkCircle',
  error: 'warning',
  info: 'bell',
} as const

export function ToastContainer() {
  const { toasts, dismiss } = useToastStore()

  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[200] flex flex-col items-center gap-2 px-4 sm:bottom-6">
      {toasts.map((t) => (
        <div
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={cn(
            'pointer-events-auto flex max-w-md animate-[toastIn_0.2s_ease] items-center gap-2 rounded-full px-4 py-3 text-sm font-medium shadow-xl cursor-pointer',
            variantClasses[t.variant],
          )}
        >
          <Icon name={variantIcon[t.variant]} size={16} />
          {t.message}
          {t.action && (
            <button
              onClick={(e) => {
                e.stopPropagation()
                t.action!.onClick()
                dismiss(t.id)
              }}
              className="ml-1 shrink-0 underline decoration-white/50 underline-offset-2 hover:decoration-white"
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
      <style>{`@keyframes toastIn { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }`}</style>
    </div>,
    document.body,
  )
}
