import type { ReactNode } from 'react'
import { cn } from '../../utils/cn'

type Variant = 'neutral' | 'success' | 'warning' | 'danger' | 'accent' | 'dark'

const variantClasses: Record<Variant, string> = {
  neutral: 'bg-graphite-100 text-graphite-700',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
  accent: 'bg-accent/10 text-accent',
  dark: 'bg-graphite-950 text-white',
}

export function Badge({ children, variant = 'neutral', className }: { children: ReactNode; variant?: Variant; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium', variantClasses[variant], className)}>
      {children}
    </span>
  )
}
