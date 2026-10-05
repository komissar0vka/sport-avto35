import { create } from 'zustand'
import * as adminApi from '../api/admin'
import type { AdminInfo } from '../api/admin'

interface AdminAuthState {
  admin: AdminInfo | null
  status: 'idle' | 'loading' | 'ready'
  init: () => Promise<void>
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  setAdmin: (admin: AdminInfo) => void
}

export const useAdminAuthStore = create<AdminAuthState>((set) => ({
  admin: null,
  status: 'idle',
  init: async () => {
    set({ status: 'loading' })
    const admin = await adminApi.getMe()
    set({ admin, status: 'ready' })
  },
  login: async (username, password) => {
    const admin = await adminApi.login(username, password)
    set({ admin, status: 'ready' })
  },
  logout: async () => {
    await adminApi.logout()
    set({ admin: null })
  },
  setAdmin: (admin) => set({ admin }),
}))
