import { create } from 'zustand'
import * as authApi from '../api/auth'
import type { AuthUser } from '../api/auth'

interface AuthState {
  user: AuthUser | null
  status: 'idle' | 'loading' | 'ready'
  init: () => Promise<void>
  setUser: (user: AuthUser | null) => void
  logout: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  status: 'idle',
  init: async () => {
    set({ status: 'loading' })
    try {
      const user = await authApi.getMe()
      set({ user, status: 'ready' })
    } catch {
      set({ user: null, status: 'ready' })
    }
  },
  setUser: (user) => set({ user }),
  logout: async () => {
    await authApi.logout()
    set({ user: null })
  },
}))
