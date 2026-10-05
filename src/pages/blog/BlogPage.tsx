import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { ImagePlaceholder } from '../../components/ui/Placeholder'
import { useAsync } from '../../hooks/useAsync'
import { contentApi } from '../../api'
import { formatDate } from '../../utils/format'
import { cn } from '../../utils/cn'

const CATEGORIES = [
  { key: 'all', label: 'Все' },
  { key: 'oils', label: 'Масла' },
  { key: 'parts', label: 'Запчасти' },
  { key: 'to', label: 'ТО' },
  { key: 'service', label: 'Сервис' },
]

export default function BlogPage() {
  const [category, setCategory] = useState('all')
  const { data: articles, loading } = useAsync(() => contentApi.getArticles(), [])
  const all = articles ?? []
  const filtered = category === 'all' ? all : all.filter((a) => a.category === category)

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Блог' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Блог</h1>

      <div className="mt-6 flex gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            onClick={() => setCategory(c.key)}
            className={cn('rounded-full px-4 py-2 text-sm font-medium', category === c.key ? 'bg-graphite-950 text-white' : 'bg-graphite-100 text-graphite-600 hover:bg-graphite-200')}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading
          ? Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-72 animate-pulse rounded-2xl bg-graphite-100" />)
          : filtered.map((a) => (
          <Link key={a.id} to={`/blog/${a.slug}`} className="group flex flex-col overflow-hidden rounded-2xl border border-graphite-100 bg-white transition-shadow hover:shadow-[var(--shadow-card-hover)]">
            <ImagePlaceholder seed={a.slug} icon="file" className="h-44 w-full" />
            <div className="flex flex-1 flex-col p-4">
              <span className="text-xs font-medium uppercase tracking-wide text-accent">{a.category}</span>
              <h3 className="mt-1.5 line-clamp-2 text-[15px] font-semibold text-graphite-950">{a.title}</h3>
              <p className="mt-1.5 line-clamp-2 flex-1 text-sm text-graphite-500">{a.excerpt}</p>
              <span className="mt-3 text-xs text-graphite-400">{formatDate(a.date)}</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
