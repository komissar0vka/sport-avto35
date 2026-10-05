import { Select } from '../ui/Select'
import { Icon } from '../ui/Icon'
import type { SpecFacet } from '../../api/products'

export interface FilterState {
  brands: string[]
  priceMin?: number
  priceMax?: number
  inStockOnly: boolean
  sort: 'popular' | 'price_asc' | 'price_desc' | 'rating'
  /** enum attribute selections, keyed by spec name → chosen values */
  specs: Record<string, string[]>
  /** numeric attribute ranges, keyed by spec name */
  specRanges: Record<string, { min?: number; max?: number }>
}

export const emptyFilterState = (sort: FilterState['sort'] = 'popular'): FilterState => ({
  brands: [],
  inStockOnly: false,
  sort,
  specs: {},
  specRanges: {},
})

const SORT_OPTIONS = [
  { value: 'popular', label: 'По популярности' },
  { value: 'price_asc', label: 'Сначала дешевле' },
  { value: 'price_desc', label: 'Сначала дороже' },
  { value: 'rating', label: 'По рейтингу' },
]

// Facets we want near the top when a category has them; anything else keeps the
// server's order after these.
const SPEC_ORDER = [
  'Тип',
  'Ёмкость, А·ч',
  'Пусковой ток, А',
  'Полярность',
  'Длина, мм',
  'Длина, дюйм',
  'Габариты, мм',
  'Расположение',
  'Технология',
  'Типоразмер',
  'Сезон',
  'Клеммы',
  'Переходников в комплекте',
]

function orderFacets(facets: SpecFacet[]): SpecFacet[] {
  return [...facets].sort((a, b) => {
    const ia = SPEC_ORDER.indexOf(a.key)
    const ib = SPEC_ORDER.indexOf(b.key)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
}

export function SortSelect({ value, onChange }: { value: FilterState['sort']; onChange: (v: FilterState['sort']) => void }) {
  return (
    <Select
      options={SORT_OPTIONS}
      value={value}
      onChange={(e) => onChange(e.target.value as FilterState['sort'])}
      className="!h-10 w-full sm:w-52"
    />
  )
}

export function FilterPanel({
  brands,
  availableBrands,
  onToggleBrand,
  priceMin,
  priceMax,
  onPriceMin,
  onPriceMax,
  inStockOnly,
  onInStockOnly,
  specFacets,
  specSelections,
  onToggleSpecValue,
  specRanges,
  onSpecRange,
  onReset,
}: {
  brands: string[]
  availableBrands: string[]
  onToggleBrand: (b: string) => void
  priceMin?: number
  priceMax?: number
  onPriceMin: (v?: number) => void
  onPriceMax: (v?: number) => void
  inStockOnly: boolean
  onInStockOnly: (v: boolean) => void
  specFacets: SpecFacet[]
  specSelections: Record<string, string[]>
  onToggleSpecValue: (key: string, value: string) => void
  specRanges: Record<string, { min?: number; max?: number }>
  onSpecRange: (key: string, range: { min?: number; max?: number }) => void
  onReset: () => void
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-graphite-950">
          <Icon name="filter" size={16} /> Фильтры
        </span>
        <button onClick={onReset} className="text-xs font-medium text-graphite-400 hover:text-accent">
          Сбросить
        </button>
      </div>

      {availableBrands.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-medium text-graphite-700">Бренд</h4>
          <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
            {availableBrands.map((b) => (
              <label key={b} className="flex cursor-pointer items-center gap-2 text-sm text-graphite-700">
                <input type="checkbox" checked={brands.includes(b)} onChange={() => onToggleBrand(b)} className="h-4 w-4 rounded border-graphite-300 accent-accent" />
                {b}
              </label>
            ))}
          </div>
        </div>
      )}

      {orderFacets(specFacets).map((facet) =>
        facet.type === 'range' ? (
          <div key={facet.key}>
            <h4 className="mb-2 text-sm font-medium text-graphite-700">{facet.key}</h4>
            <div className="flex items-center gap-2">
              <input
                type="number"
                placeholder={String(facet.min)}
                value={specRanges[facet.key]?.min ?? ''}
                onChange={(e) =>
                  onSpecRange(facet.key, { ...specRanges[facet.key], min: e.target.value ? Number(e.target.value) : undefined })
                }
                className="h-9 w-full rounded-lg border border-graphite-200 px-2.5 text-sm focus:border-graphite-950 focus:outline-none"
              />
              <span className="text-graphite-300">—</span>
              <input
                type="number"
                placeholder={String(facet.max)}
                value={specRanges[facet.key]?.max ?? ''}
                onChange={(e) =>
                  onSpecRange(facet.key, { ...specRanges[facet.key], max: e.target.value ? Number(e.target.value) : undefined })
                }
                className="h-9 w-full rounded-lg border border-graphite-200 px-2.5 text-sm focus:border-graphite-950 focus:outline-none"
              />
            </div>
          </div>
        ) : (
          <div key={facet.key}>
            <h4 className="mb-2 text-sm font-medium text-graphite-700">{facet.key}</h4>
            <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {facet.values.map((v) => (
                <label key={v.value} className="flex cursor-pointer items-center gap-2 text-sm text-graphite-700">
                  <input
                    type="checkbox"
                    checked={(specSelections[facet.key] ?? []).includes(v.value)}
                    onChange={() => onToggleSpecValue(facet.key, v.value)}
                    className="h-4 w-4 rounded border-graphite-300 accent-accent"
                  />
                  <span className="flex-1">{v.value}</span>
                  <span className="text-xs text-graphite-400">{v.count}</span>
                </label>
              ))}
            </div>
          </div>
        ),
      )}

      <div>
        <h4 className="mb-2 text-sm font-medium text-graphite-700">Цена, ₽</h4>
        <div className="flex items-center gap-2">
          <input
            type="number"
            placeholder="От"
            value={priceMin ?? ''}
            onChange={(e) => onPriceMin(e.target.value ? Number(e.target.value) : undefined)}
            className="h-9 w-full rounded-lg border border-graphite-200 px-2.5 text-sm focus:border-graphite-950 focus:outline-none"
          />
          <span className="text-graphite-300">—</span>
          <input
            type="number"
            placeholder="До"
            value={priceMax ?? ''}
            onChange={(e) => onPriceMax(e.target.value ? Number(e.target.value) : undefined)}
            className="h-9 w-full rounded-lg border border-graphite-200 px-2.5 text-sm focus:border-graphite-950 focus:outline-none"
          />
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm text-graphite-700">
        <input type="checkbox" checked={inStockOnly} onChange={(e) => onInStockOnly(e.target.checked)} className="h-4 w-4 rounded border-graphite-300 accent-accent" />
        Только в наличии
      </label>
    </div>
  )
}
