import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface CompareState {
  productIds: string[]
  toggle: (productId: string) => void
  clear: () => void
}

export const useCompareStore = create<CompareState>()(
  persist(
    (set) => ({
      productIds: [],
      toggle: (productId) =>
        set((state) => ({
          productIds: state.productIds.includes(productId)
            ? state.productIds.filter((id) => id !== productId)
            : state.productIds.length < 4
              ? [...state.productIds, productId]
              : state.productIds,
        })),
      clear: () => set({ productIds: [] }),
    }),
    { name: 'sa-compare' },
  ),
)
