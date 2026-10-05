import { Link } from 'react-router-dom'
import { Icon } from './Icon'

export interface Crumb {
  label: string
  to?: string
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="scrollbar-none flex items-center gap-1.5 overflow-x-auto whitespace-nowrap text-sm text-graphite-500">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <Icon name="chevronRight" size={14} className="shrink-0 text-graphite-300" />}
          {item.to ? (
            <Link to={item.to} className="shrink-0 hover:text-graphite-950">
              {item.label}
            </Link>
          ) : (
            <span className="shrink-0 text-graphite-950">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  )
}
