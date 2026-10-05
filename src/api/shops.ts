import { http } from './client'
import type { Shop } from '../types'

export async function getShops(): Promise<Shop[]> {
  return http('/api/shops')
}

export async function getShop(id: string): Promise<Shop> {
  return http(`/api/shops/${encodeURIComponent(id)}`)
}

export async function getProductAvailabilityByShop(productId: string): Promise<{ shop: Shop; quantity: number }[]> {
  const shops = await getShops()
  const results = await Promise.all(
    shops
      .filter((s) => s.type !== 'service')
      .map(async (shop) => {
        const { quantity } = await http<{ quantity: number }>(
          `/api/shops/${encodeURIComponent(shop.id)}/product-availability/${encodeURIComponent(productId)}`,
        )
        return { shop, quantity }
      }),
  )
  return results
}
