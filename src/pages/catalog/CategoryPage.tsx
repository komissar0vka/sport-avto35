import { useEffect, useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Pagination } from '../../components/ui/Pagination'
import { ProductCard } from '../../components/features/ProductCard'
import { ProductCardSkeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'
import { SortSelect, FilterPanel, emptyFilterState, type FilterState } from '../../components/features/ProductFilters'
import type { SpecSelection } from '../../api/products'
import { Select } from '../../components/ui/Select'
import { Icon } from '../../components/ui/Icon'
import { Drawer } from '../../components/ui/Drawer'
import { useAsync } from '../../hooks/useAsync'
import { productsApi } from '../../api'
import { useActiveVehicle } from '../../hooks/useActiveVehicle'

const PAGE_SIZE = 8

export default function CategoryPage() {
  const { category } = useParams()
  const [page, setPage] = useState(1)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [filters, setFilters] = useState<FilterState>(emptyFilterState())
  const { activeVehicleId, vehicles } = useActiveVehicle()
  // '' = "Все товары" (no vehicle filter). Starts on whatever's globally "active" (garage/header)
  // but is otherwise page-local — picking a different car here doesn't change that global one,
  // it's just "which of my cars am I shopping for right now".
  const [selectedVehicleId, setSelectedVehicleId] = useState(() => activeVehicleId ?? '')
  const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId)

  const { data: categoryInfo } = useAsync(() => (category ? productsApi.getCategory(category) : Promise.resolve(null)), [category])

  useEffect(() => {
    setPage(1)
  }, [category, filters])

  const specFilter = useMemo(() => {
    const out: Record<string, SpecSelection> = {}
    for (const [k, vals] of Object.entries(filters.specs)) if (vals.length) out[k] = vals
    for (const [k, range] of Object.entries(filters.specRanges)) {
      if (range && (range.min != null || range.max != null)) out[k] = range
    }
    return out
  }, [filters.specs, filters.specRanges])

  const { data, loading } = useAsync(
    () =>
      productsApi.getProducts({
        categorySlug: category,
        brands: filters.brands.length ? filters.brands : undefined,
        priceMin: filters.priceMin,
        priceMax: filters.priceMax,
        inStockOnly: filters.inStockOnly || undefined,
        specs: Object.keys(specFilter).length ? specFilter : undefined,
        sort: filters.sort,
        page,
        pageSize: PAGE_SIZE,
        // vehicleId was passed here before but the backend only ever reads vehicleMake/
        // vehicleModel (server/src/catalog.js) — it was silently inert; fixed 2026-09-01.
        vehicleMake: selectedVehicle?.make,
        vehicleModel: selectedVehicle?.model,
      }),
    [category, filters, specFilter, page, selectedVehicle],
  )

  const filterProps = useMemo(
    () => ({
      brands: filters.brands,
      availableBrands: data?.brands ?? [],
      onToggleBrand: (b: string) =>
        setFilters((f) => ({ ...f, brands: f.brands.includes(b) ? f.brands.filter((x) => x !== b) : [...f.brands, b] })),
      priceMin: filters.priceMin,
      priceMax: filters.priceMax,
      onPriceMin: (v?: number) => setFilters((f) => ({ ...f, priceMin: v })),
      onPriceMax: (v?: number) => setFilters((f) => ({ ...f, priceMax: v })),
      inStockOnly: filters.inStockOnly,
      onInStockOnly: (v: boolean) => setFilters((f) => ({ ...f, inStockOnly: v })),
      specFacets: data?.specFacets ?? [],
      specSelections: filters.specs,
      onToggleSpecValue: (key: string, value: string) =>
        setFilters((f) => {
          const cur = f.specs[key] ?? []
          const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value]
          const specs = { ...f.specs }
          if (next.length) specs[key] = next
          else delete specs[key]
          return { ...f, specs }
        }),
      specRanges: filters.specRanges,
      onSpecRange: (key: string, range: { min?: number; max?: number }) =>
        setFilters((f) => {
          const specRanges = { ...f.specRanges }
          if (range.min == null && range.max == null) delete specRanges[key]
          else specRanges[key] = range
          return { ...f, specRanges }
        }),
      onReset: () => setFilters(emptyFilterState(filters.sort)),
    }),
    [filters, data],
  )

  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Каталог', to: '/catalog' }, { label: categoryInfo?.title ?? category ?? '' }]} />
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-bold text-graphite-950 sm:text-4xl">{categoryInfo?.title ?? 'Категория'}</h1>
        {data && <span className="text-sm text-graphite-500">{data.total} товаров</span>}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setMobileFiltersOpen(true)}
            className="flex items-center gap-1.5 rounded-full border border-graphite-200 px-4 py-2 text-sm font-medium text-graphite-700 lg:hidden"
          >
            <Icon name="filter" size={15} /> Фильтры
          </button>
          {/* Up here (not buried in the filter sidebar/drawer) so it's reachable without opening
              filters or scrolling — and a plain select rather than a checkbox so it also covers
              "which of my several cars" in one control, not just one fixed "active" car. */}
          {vehicles.length > 0 && (
            <Select
              options={[{ value: '', label: 'Все товары' }, ...vehicles.map((v) => ({ value: v.id, label: `${v.make} ${v.model}` }))]}
              value={selectedVehicleId}
              onChange={(e) => setSelectedVehicleId(e.target.value)}
              className="!h-10 w-full sm:w-56"
            />
          )}
        </div>
        <div className="ml-auto">
          <SortSelect value={filters.sort} onChange={(sort) => setFilters((f) => ({ ...f, sort }))} />
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[240px_1fr]">
        <aside className="hidden lg:block">
          <FilterPanel {...filterProps} />
        </aside>

        <div>
          {loading || !data ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: PAGE_SIZE }).map((_, i) => (
                <ProductCardSkeleton key={i} />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <EmptyState icon="bag" title="Товары не найдены" description="Попробуйте изменить фильтры или сбросить их." action={
              <button onClick={filterProps.onReset} className="text-sm font-medium text-accent hover:text-accent-dark">Сбросить фильтры</button>
            } />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
                {data.items.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              <div className="mt-10">
                <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />
              </div>
            </>
          )}
        </div>
      </div>

      <Drawer open={mobileFiltersOpen} onClose={() => setMobileFiltersOpen(false)} title="Фильтры" side="bottom">
        <div className="p-5">
          <FilterPanel {...filterProps} />
        </div>
      </Drawer>

      <div className="mt-14">
        <Link to="/catalog" className="text-sm font-medium text-graphite-500 hover:text-graphite-950">
          ← Ко всем категориям
        </Link>
      </div>
    </div>
  )
}
