import { http } from './client'
import type { Vehicle } from '../types'

export async function getMakes(): Promise<string[]> {
  return http('/api/vehicle-catalog/makes')
}

export async function getModels(make: string): Promise<string[]> {
  if (!make) return []
  return http(`/api/vehicle-catalog/models?make=${encodeURIComponent(make)}`)
}

export async function getModelPhoto(make: string, model: string): Promise<string | null> {
  if (!make || !model) return null
  const { url } = await http<{ url: string | null }>(
    `/api/vehicle-catalog/photo?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}`,
  )
  return url
}

export async function getMyVehicles(): Promise<Vehicle[]> {
  return http('/api/account/vehicles')
}

export async function getVehicle(id: string): Promise<Vehicle> {
  return http(`/api/account/vehicles/${encodeURIComponent(id)}`)
}

export async function addVehicle(input: Omit<Vehicle, 'id' | 'image'> & { image?: string }): Promise<Vehicle> {
  return http('/api/account/vehicles', { method: 'POST', body: JSON.stringify(input) })
}

export async function removeVehicle(id: string): Promise<void> {
  await http(`/api/account/vehicles/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// Real VIN decode via NHTSA vPIC (see server/src/vehicleCatalog.js) — previously a stub that
// always returned a hardcoded KIA Rio regardless of the VIN entered. `partial`/`note` are set
// when NHTSA can't decode (ВАЗ/УАЗ/ГАЗ/most Chinese-in-Russia brands) and the WMI-table fallback
// only resolved a manufacturer, not a full vehicle — see server/src/wmiTable.js.
export interface VinDecodeResult extends Partial<Vehicle> {
  partial?: boolean
  note?: string
  // Only set on a `partial` (WMI-only) result, where there's no model to look up a photo by —
  // a generic, openly-licensed marque photo (see server/src/vehicleCatalog.js's getPhoto) rather
  // than nothing. Never claims to be a photo of this specific car.
  photo?: string | null
}

export async function decodeVin(vin: string): Promise<VinDecodeResult | null> {
  if (vin.length < 11) return null
  return http(`/api/vehicle-catalog/decode-vin/${encodeURIComponent(vin)}`)
}

// ---- oil kit (server/src/oilKit.js) — VIN/vehicle -> compatible oils -> a real buyable kit ----

export interface OilKitLine {
  productId: string
  sku?: string
  unitVolumeL: number
  quantity: number
  unitPrice: number
}

export interface OilKitShopFeasibility {
  shopId: string
  name: string
  canFulfill: boolean
}

export interface OilKitOption {
  confidence: 'certain' | 'questionable'
  brand: string
  title: string
  sae?: string
  acea: string[]
  api: string[]
  oemApprovals: { id: string; label: string }[]
  requiredVolumeL: number
  packageVolumeL: number
  packageCount: number
  excessVolumeL: number
  totalPrice: number
  singleShopSourceable: boolean
  pickupShopId: string | null
  pickupShopName: string | null
  lines: OilKitLine[]
  perShopFeasibility: OilKitShopFeasibility[]
  totalStock: number
  image: string | null
  productUrl: string
}

export interface OilKitResult {
  vehicle: { make: string; model?: string }
  requiredVolumeL: number
  recommended: OilKitOption[]
  alternatives: OilKitOption[]
}

export async function getOilKit(params: { make: string; model?: string; volume: number }): Promise<OilKitResult> {
  const q = new URLSearchParams({ make: params.make, volume: String(params.volume) })
  if (params.model) q.set('model', params.model)
  return http(`/api/vehicle-catalog/oil-kit?${q.toString()}`)
}
