import { create } from 'zustand'
import * as adminApi from '../api/admin'
import type { AdminShop } from '../api/admin'

// The single "current organization/branch" the admin panel is scoped to — read by the sidebar's
// branch dropdown (sets it) and by pages like the booking calendar (reads it) so both stay in
// sync instead of each page keeping its own separate shop selector.
interface AdminShopState {
  shops: AdminShop[]
  shopId: string | null
  status: 'idle' | 'loading' | 'ready'
  load: () => Promise<void>
  setShopId: (id: string) => void
}

export const useAdminShopStore = create<AdminShopState>((set, get) => ({
  shops: [],
  shopId: null,
  status: 'idle',
  load: async () => {
    if (get().status !== 'idle') return
    set({ status: 'loading' })
    const shops = await adminApi.getShops()
    set((s) => ({ shops, status: 'ready', shopId: s.shopId ?? shops[0]?.id ?? null }))
  },
  setShopId: (id) => set({ shopId: id }),
}))
