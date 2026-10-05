import type { ReactNode } from 'react'
import { Icon } from './Icon'

export function EmptyState({
  icon = 'bag',
  title,
  description,
  action,
}: {
  icon?: Parameters<typeof Icon>[0]['name']
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-graphite-200 px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-graphite-100 text-graphite-400">
        <Icon name={icon} size={26} />
      </div>
      <h3 className="text-lg font-semibold text-graphite-950">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-graphite-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
