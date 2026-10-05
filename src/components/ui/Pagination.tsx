import { Icon } from './Icon'
import { cn } from '../../utils/cn'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
}

export function Pagination({ page, pageSize, total, onChange }: PaginationProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  if (pageCount <= 1) return null

  const pages = Array.from({ length: pageCount }, (_, i) => i + 1).filter(
    (p) => p === 1 || p === pageCount || Math.abs(p - page) <= 1,
  )

  return (
    <div className="flex items-center justify-center gap-1.5">
      <button
        onClick={() => onChange(Math.max(1, page - 1))}
        disabled={page === 1}
        className="flex h-9 w-9 items-center justify-center rounded-full text-graphite-600 hover:bg-graphite-100 disabled:opacity-30"
        aria-label="Предыдущая страница"
      >
        <Icon name="chevronLeft" size={18} />
      </button>
      {pages.map((p, i) => (
        <span key={p} className="flex items-center">
          {i > 0 && pages[i - 1] !== p - 1 && <span className="px-1 text-graphite-300">…</span>}
          <button
            onClick={() => onChange(p)}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-full text-sm font-medium',
              p === page ? 'bg-graphite-950 text-white' : 'text-graphite-700 hover:bg-graphite-100',
            )}
          >
            {p}
          </button>
        </span>
      ))}
      <button
        onClick={() => onChange(Math.min(pageCount, page + 1))}
        disabled={page === pageCount}
        className="flex h-9 w-9 items-center justify-center rounded-full text-graphite-600 hover:bg-graphite-100 disabled:opacity-30"
        aria-label="Следующая страница"
      >
        <Icon name="chevronRight" size={18} />
      </button>
    </div>
  )
}
