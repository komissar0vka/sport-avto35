import { http } from './client'

export interface ManagerProductSummary {
  id: string
  sku: string
  title: string
  brand: string
  categorySlug: string
  images: string[]
  price: number
  stock: 'in_stock' | 'low_stock' | 'order'
  updatedAt: string
}

export interface ManagerProductImage {
  id: string
  url: string
  originalName?: string
  sortOrder: number
  isPrimary: boolean
}

export interface ManagerFitment {
  id: string
  make: string
  model?: string
  confidence: 'certain' | 'questionable'
}

export interface ManagerCharacteristic {
  param: string
  value: string
}

export interface ManagerManualData {
  description: string
  manufacturer: string
  country: string
  characteristics: ManagerCharacteristic[]
  manualOem: string[]
  manualAnalogIds: string[]
  managerNote: string
  updatedBy?: string
  updatedAt?: string
}

export interface ManagerProductDetail extends Omit<ManagerProductSummary, 'images'> {
  oldPrice?: number
  deliveryDays: number
  stockQuantity: number | null
  source: string
  manual: ManagerManualData
  images: ManagerProductImage[]
  fitment: ManagerFitment[]
  analogs: ManagerProductSummary[]
}

export interface ManagerHistoryEntry {
  id: string
  userName: string
  action: string
  field?: string
  oldValue?: string
  newValue?: string
  createdAt: string
}

export async function getProducts(params: { q?: string; vehicleMake?: string; vehicleModel?: string; page?: number; pageSize?: number }) {
  const q = new URLSearchParams()
  if (params.q) q.set('q', params.q)
  if (params.vehicleMake) q.set('vehicleMake', params.vehicleMake)
  if (params.vehicleModel) q.set('vehicleModel', params.vehicleModel)
  if (params.page) q.set('page', String(params.page))
  if (params.pageSize) q.set('pageSize', String(params.pageSize))
  return http<{ items: ManagerProductSummary[]; total: number; page: number; pageSize: number }>(`/api/manager/products?${q.toString()}`)
}

export async function getProduct(id: string) {
  return http<ManagerProductDetail>(`/api/manager/products/${encodeURIComponent(id)}`)
}

export async function updateProductManualData(
  id: string,
  patch: Partial<{
    description: string
    manufacturer: string
    country: string
    characteristics: ManagerCharacteristic[]
    manualOem: string[]
    manualAnalogIds: string[]
    managerNote: string
  }>,
) {
  return http<ManagerManualData>(`/api/manager/products/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export async function uploadProductImages(id: string, files: File[]) {
  const form = new FormData()
  for (const f of files) form.append('images', f)
  return http<{ images: ManagerProductImage[] }>(`/api/manager/products/${encodeURIComponent(id)}/images`, { method: 'POST', body: form })
}

export async function deleteProductImage(id: string, imageId: string) {
  await http(`/api/manager/products/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`, { method: 'DELETE' })
}

export async function setPrimaryImage(id: string, imageId: string) {
  return http<ManagerProductImage>(`/api/manager/products/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ isPrimary: true }),
  })
}

export async function reorderImage(id: string, imageId: string, sortOrder: number) {
  return http<ManagerProductImage>(`/api/manager/products/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ sortOrder }),
  })
}

export async function addFitment(id: string, make: string, model?: string) {
  return http<ManagerFitment>(`/api/manager/products/${encodeURIComponent(id)}/fitment`, { method: 'POST', body: JSON.stringify({ make, model }) })
}

export async function removeFitment(id: string, fitmentId: string) {
  await http(`/api/manager/products/${encodeURIComponent(id)}/fitment/${encodeURIComponent(fitmentId)}`, { method: 'DELETE' })
}

export async function getProductHistory(id: string) {
  return http<ManagerHistoryEntry[]>(`/api/manager/products/${encodeURIComponent(id)}/history`)
}

export interface ManagerDashboard {
  recentChanges: { id: string; productId: string; productTitle: string; action: string; field?: string; createdAt: string }[]
}

export async function getDashboard() {
  return http<ManagerDashboard>('/api/manager/dashboard')
}
