import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { searchAll } from '../../api/products'
import type { Product, Category } from '../../types'
import { formatPrice } from '../../utils/format'
import { ImagePlaceholder } from '../ui/Placeholder'
import { cn } from '../../utils/cn'

export function UniversalSearch({ variant = 'header', placeholder }: { variant?: 'header' | 'hero'; placeholder?: string }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<{ products: Product[]; categories: Category[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!query.trim()) {
      setResults(null)
      return
    }
    setLoading(true)
    const t = setTimeout(() => {
      searchAll(query).then((r) => {
        setResults(r)
        setLoading(false)
      })
    }, 220)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  function submit() {
    if (!query.trim()) return
    navigate(`/search?q=${encodeURIComponent(query)}`)
    setOpen(false)
  }

  const showDropdown = open && query.trim().length > 0

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        className={cn(
          'flex items-center gap-2 rounded-full border bg-white transition-colors',
          variant === 'hero' ? 'h-14 border-graphite-200 px-5 shadow-[var(--shadow-card)]' : 'h-10 border-graphite-200 px-3.5',
          open && 'border-graphite-950',
        )}
      >
        <Icon name="search" size={variant === 'hero' ? 20 : 17} className="shrink-0 text-graphite-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder={placeholder ?? 'Найдите запчасть, артикул, VIN или товар'}
          className={cn(
            'w-full flex-1 bg-transparent text-graphite-950 placeholder:text-graphite-400 focus:outline-none',
            variant === 'hero' ? 'text-base' : 'text-sm',
          )}
        />
        {query && (
          <button onClick={() => setQuery('')} className="shrink-0 text-graphite-400 hover:text-graphite-700" aria-label="Очистить">
            <Icon name="close" size={16} />
          </button>
        )}
      </div>

      {showDropdown && (
        <div className="absolute inset-x-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-graphite-100 bg-white p-2 shadow-2xl">
          {loading && <div className="px-3 py-6 text-center text-sm text-graphite-400">Ищем…</div>}

          {!loading && results && results.products.length === 0 && results.categories.length === 0 && (
            <div className="px-3 py-6 text-center text-sm text-graphite-400">Ничего не найдено по запросу «{query}»</div>
          )}

          {!loading && results && results.categories.length > 0 && (
            <div className="mb-1 px-2 pt-1">
              <span className="text-xs font-medium uppercase tracking-wide text-graphite-400">Категории</span>
              {results.categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    navigate(`/catalog/${c.slug}`)
                    setOpen(false)
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-graphite-50"
                >
                  <Icon name="filter" size={16} className="text-graphite-400" />
                  <span className="text-sm text-graphite-800">{c.title}</span>
                </button>
              ))}
            </div>
          )}

          {!loading && results && results.products.length > 0 && (
            <div className="px-2 pb-1 pt-1">
              <span className="text-xs font-medium uppercase tracking-wide text-graphite-400">Товары</span>
              {results.products.slice(0, 6).map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    navigate(`/product/${p.id}`)
                    setOpen(false)
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-graphite-50"
                >
                  <ImagePlaceholder
                    seed={p.sku}
                    src={p.images[0]}
                    fallbackImage="/img/placeholders/product-no-photo.jpg"
                    className="h-10 w-10 shrink-0 rounded-lg"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-graphite-800">{p.title}</span>
                    <span className="block text-xs text-graphite-400">{p.brand} · {p.sku}</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-graphite-950">{formatPrice(p.price)}</span>
                </button>
              ))}
              <button
                onClick={submit}
                className="mt-1 w-full rounded-xl px-2 py-2.5 text-center text-sm font-medium text-accent hover:bg-accent/5"
              >
                Все результаты по запросу «{query}»
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
