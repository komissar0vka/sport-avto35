import { create } from 'zustand'
import * as favoritesApi from '../api/favorites'
import type { Product } from '../types'

interface FavoritesState {
  products: Product[]
  ids: Set<string>
  loaded: boolean
  init: (loggedIn: boolean) => Promise<void>
  has: (productId: string) => boolean
  toggle: (product: Product) => Promise<void>
}

export const useFavoritesStore = create<FavoritesState>((set, get) => ({
  products: [],
  ids: new Set(),
  loaded: false,
  init: async (loggedIn) => {
    if (!loggedIn) {
      set({ products: [], ids: new Set(), loaded: true })
      return
    }
    const products = await favoritesApi.getFavorites()
    set({ products, ids: new Set(products.map((p) => p.id)), loaded: true })
  },
  has: (productId) => get().ids.has(productId),
  toggle: async (product) => {
    const wasFavorite = get().ids.has(product.id)
    if (wasFavorite) {
      set((s) => ({
        ids: new Set([...s.ids].filter((id) => id !== product.id)),
        products: s.products.filter((p) => p.id !== product.id),
      }))
      await favoritesApi.removeFavorite(product.id)
    } else {
      set((s) => ({ ids: new Set(s.ids).add(product.id), products: [product, ...s.products] }))
      await favoritesApi.addFavorite(product.id)
    }
  },
}))
