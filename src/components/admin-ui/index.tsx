// Admin/CRM-scoped design system — deliberately separate from src/components/ui/* (storefront:
// pill buttons, rounded-full, graphite tokens). This set implements the CRM spec's geometry
// (8px radius on controls, 12px on cards, #DDE2E8 borders, 40px control height) while reusing
// the site's real brand accent (--a-accent, mapped to --color-accent) rather than introducing a
// second brand color. Every admin page should compose these instead of one-off styled elements.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from '../ui/Icon'
import { cn } from '../../utils/cn'

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--a-accent)]/25'

// ---- Card ----

export function ACard({ className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)]', className)}
      {...rest}
    />
  )
}

export function ACardHeader({ icon, title }: { icon: IconName; title: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon name={icon} size={18} className="text-[var(--a-text-secondary)]" />
      <h2 className="text-[17px] font-medium text-[var(--a-text)]">{title}</h2>
    </div>
  )
}

// ---- Button ----

type AButtonVariant = 'primary' | 'outline' | 'ghost' | 'danger'

const aButtonVariants: Record<AButtonVariant, string> = {
  primary: 'bg-[var(--a-accent)] text-white hover:bg-[var(--a-accent-hover)] disabled:bg-[var(--a-border)]',
  outline: 'bg-[var(--a-surface)] text-[var(--a-text)] border border-[var(--a-border)] hover:border-[var(--a-text-muted)] disabled:text-[var(--a-text-muted)]',
  ghost: 'bg-transparent text-[var(--a-text-secondary)] hover:bg-[#F5F6F8] hover:text-[var(--a-text)]',
  danger: 'bg-transparent text-[var(--a-danger)] border border-[var(--a-border)] hover:bg-[var(--a-danger)]/5',
}

interface AButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AButtonVariant
  icon?: ReactNode
  loading?: boolean
}

export function AButton({ variant = 'outline', icon, loading, className, children, disabled, ...rest }: AButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-4 text-sm font-medium',
        'transition-colors duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:active:translate-y-0',
        focusRing,
        aButtonVariants[variant],
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : icon}
      {children}
    </button>
  )
}

// ---- Input / Select ----

export function AInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-10 w-full rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-3 text-sm text-[var(--a-text)]',
        'placeholder:text-[var(--a-text-muted)] outline-none transition-colors',
        'focus:border-[var(--a-text-muted)] focus:ring-2 focus:ring-[var(--a-accent)]/15',
        className,
      )}
      {...rest}
    />
  )
}

interface ASelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: { value: string; label: string }[]
}

export function ASelect({ options, className, ...rest }: ASelectProps) {
  return (
    <span className="relative block">
      <select
        className={cn(
          'h-10 w-full appearance-none rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] px-3 pr-8 text-sm text-[var(--a-text)]',
          'outline-none transition-colors focus:border-[var(--a-text-muted)] focus:ring-2 focus:ring-[var(--a-accent)]/15',
          className,
        )}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <Icon name="chevronDown" size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--a-text-muted)]" />
    </span>
  )
}

// ---- Badge ----

type ABadgeVariant = 'neutral' | 'success' | 'accent'

const aBadgeVariants: Record<ABadgeVariant, string> = {
  neutral: 'bg-[#F5F6F8] text-[var(--a-text-secondary)]',
  success: 'bg-[var(--a-success-light)] text-[var(--a-success)]',
  accent: 'bg-[var(--a-accent-light)] text-[var(--a-text)]',
}

export function ABadge({ variant = 'neutral', className, children }: { variant?: ABadgeVariant; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold', aBadgeVariants[variant], className)}>
      {children}
    </span>
  )
}

// ---- Switch ----

export function ASwitch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50',
        focusRing,
        checked ? 'bg-[var(--a-accent)]' : 'bg-[#D7DCE2]',
      )}
    >
      <span
        className={cn(
          'absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150',
          checked ? 'translate-x-[18px]' : 'translate-x-0.5',
        )}
      />
    </button>
  )
}

// ---- Dropdown (generic popover menu) ----

export function ADropdown({
  trigger,
  align = 'start',
  width = 220,
  open,
  onOpenChange,
  children,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode
  align?: 'start' | 'end'
  width?: number
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}) {
  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = open !== undefined
  const isOpen = isControlled ? open : internalOpen
  const setOpen = (v: boolean) => {
    if (!isControlled) setInternalOpen(v)
    onOpenChange?.(v)
  }
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return
    function onDocClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  return (
    <div ref={rootRef} className="relative inline-block">
      {trigger({ open: isOpen, toggle: () => setOpen(!isOpen) })}
      {isOpen && (
        <div
          style={{ width, [align === 'end' ? 'right' : 'left']: 0 }}
          // Deferred so the clicked item's own onClick (bubble phase, e.g. handleDelete's
          // confirm()) fully runs first — closing synchronously in the capture phase unmounted
          // the button before its bubble handler fired, silently swallowing the click.
          onClickCapture={() => setTimeout(() => setOpen(false), 0)}
          className={cn(
            'absolute top-[calc(100%+6px)] z-50 rounded-lg border border-[var(--a-border)] bg-[var(--a-surface)] py-1.5 shadow-[0_4px_16px_rgba(0,0,0,.08)]',
            'animate-[aDropdownIn_180ms_ease]',
          )}
        >
          {children}
        </div>
      )}
      <style>{`@keyframes aDropdownIn { from { opacity: 0; transform: translateY(-4px) } to { opacity: 1; transform: translateY(0) } }`}</style>
    </div>
  )
}

export function ADropdownItem({ onClick, danger, children, icon }: { onClick?: () => void; danger?: boolean; children: ReactNode; icon?: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm transition-colors',
        danger ? 'text-[var(--a-danger)] hover:bg-[var(--a-danger)]/5' : 'text-[var(--a-text)] hover:bg-[#F5F6F8]',
      )}
    >
      {icon}
      {children}
    </button>
  )
}

// ---- Modal (bare portal shell, geometry per spec — 12px radius, light overlay) ----

export function AModal({ open, onClose, title, children, width = 420 }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; width?: number }) {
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
    <div className="admin-scope fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/25" onClick={onClose} />
      <div
        style={{ maxWidth: width }}
        className="relative z-10 max-h-[90vh] w-full overflow-y-auto rounded-xl border border-[var(--a-border)] bg-[var(--a-surface)] p-6 shadow-[0_4px_16px_rgba(0,0,0,.08)]"
      >
        {title && (
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-medium text-[var(--a-text)]">{title}</h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-[var(--a-text-muted)] hover:bg-[#F5F6F8]" aria-label="Закрыть">
              <Icon name="close" size={18} />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body,
  )
}

// ---- Avatar (square, per spec — not the circular storefront style) ----

export function AAvatar({ label, size = 34 }: { label: string; size?: number }) {
  const initials = label
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || '?'
  return (
    <span
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-lg bg-[#EEF0FF] text-[13px] font-semibold text-[#7477E0]"
    >
      {initials}
    </span>
  )
}
