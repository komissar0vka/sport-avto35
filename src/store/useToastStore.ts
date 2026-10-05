import { create } from 'zustand'

export interface Toast {
  id: string
  message: string
  variant: 'success' | 'error' | 'info'
  action?: { label: string; onClick: () => void }
}

interface ToastState {
  toasts: Toast[]
  push: (message: string, variant?: Toast['variant'], action?: Toast['action']) => void
  dismiss: (id: string) => void
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (message, variant = 'success', action) =>
    set((state) => {
      const id = `t${Date.now()}${Math.random().toString(16).slice(2)}`
      // Undo toasts (an action attached) get a longer window than a plain confirmation — the
      // whole point is giving someone time to notice and tap it (see redesign brief §38).
      setTimeout(
        () => {
          useToastStore.getState().dismiss(id)
        },
        action ? 8000 : 3200,
      )
      return { toasts: [...state.toasts, { id, message, variant, action }] }
    }),
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}))
