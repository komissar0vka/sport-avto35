import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface VehicleState {
  activeVehicleId: string | null
  setActiveVehicle: (id: string | null) => void
}

export const useVehicleStore = create<VehicleState>()(
  persist(
    (set) => ({
      activeVehicleId: 'v1',
      setActiveVehicle: (id) => set({ activeVehicleId: id }),
    }),
    { name: 'sa-active-vehicle' },
  ),
)
