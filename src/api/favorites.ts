import { http } from './client'
import type { Product } from '../types'

export async function getFavorites(): Promise<Product[]> {
  return http('/api/account/favorites')
}

export async function addFavorite(productId: string): Promise<void> {
  await http(`/api/account/favorites/${encodeURIComponent(productId)}`, { method: 'POST' })
}

export async function removeFavorite(productId: string): Promise<void> {
  await http(`/api/account/favorites/${encodeURIComponent(productId)}`, { method: 'DELETE' })
}
