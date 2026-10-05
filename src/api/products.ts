import { http } from './client'
import type { Product, Category, Review, Compatibility } from '../types'

/** One attribute filter: a list of allowed values, or a numeric {min,max} range. */
export type SpecSelection = string[] | { min?: number; max?: number }

export interface ProductFilters {
  categorySlug?: string
  brands?: string[]
  priceMin?: number
  priceMax?: number
  inStockOnly?: boolean
  query?: string
  vehicleId?: string
  vehicleMake?: string
  vehicleModel?: string
  /** specs->>key filters, keyed by the human-readable spec name */
  specs?: Record<string, SpecSelection>
  sort?: 'popular' | 'price_asc' | 'price_desc' | 'rating'
  page?: number
  pageSize?: number
}

export type SpecFacet =
  | { key: string; type: 'enum'; values: { value: string; count: number }[] }
  | { key: string; type: 'range'; min: number; max: number }

export interface ProductListResult {
  items: Product[]
  total: number
  page: number
  pageSize: number
  brands: string[]
  specFacets: SpecFacet[]
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

export async function getCategories(): Promise<Category[]> {
  return http('/api/categories')
}

export async function getCategory(slug: string): Promise<Category | null> {
  return http(`/api/categories/${encodeURIComponent(slug)}`)
}

export async function getProducts(filters: ProductFilters = {}): Promise<ProductListResult> {
  const hasSpecs = filters.specs && Object.keys(filters.specs).length > 0
  const qs = buildQuery({
    category: filters.categorySlug,
    brands: filters.brands?.join(','),
    priceMin: filters.priceMin,
    priceMax: filters.priceMax,
    inStock: filters.inStockOnly,
    q: filters.query,
    vehicleMake: filters.vehicleMake,
    vehicleModel: filters.vehicleModel,
    specs: hasSpecs ? JSON.stringify(filters.specs) : undefined,
    sort: filters.sort,
    page: filters.page,
    pageSize: filters.pageSize,
  })
  return http(`/api/products${qs}`)
}

export async function getProduct(id: string): Promise<Product> {
  return http(`/api/products/${encodeURIComponent(id)}`)
}

export async function getProductReviews(productId: string): Promise<Review[]> {
  return http(`/api/products/${encodeURIComponent(productId)}/reviews`)
}

export async function submitReview(productId: string, rating: number, text: string): Promise<Review> {
  return http('/api/account/reviews', {
    method: 'POST',
    body: JSON.stringify({ productId, rating, text }),
  })
}

export async function getRecommendedProducts(productId: string, limit = 4): Promise<Product[]> {
  return http(`/api/products/${encodeURIComponent(productId)}/recommended${buildQuery({ limit })}`)
}

export function checkCompatibility(product: Product, vehicleId?: string | null): Compatibility {
  if (!vehicleId) return 'unknown'
  if (!product.compatibleVehicleIds.length) return 'unknown'
  return product.compatibleVehicleIds.includes(vehicleId) ? 'compatible' : 'incompatible'
}

export async function searchAll(query: string): Promise<{ products: Product[]; categories: Category[] }> {
  const q = query.trim()
  if (!q) return { products: [], categories: [] }
  return http(`/api/search${buildQuery({ q })}`)
}
