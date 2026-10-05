import { useVehicleStore } from '../store/useVehicleStore'
import { useAsync } from './useAsync'
import { vehiclesApi } from '../api'

export function useActiveVehicle() {
  const { activeVehicleId, setActiveVehicle } = useVehicleStore()
  const { data: vehicles } = useAsync(() => vehiclesApi.getMyVehicles(), [])
  const activeVehicle = vehicles?.find((v) => v.id === activeVehicleId) ?? null
  return { activeVehicle, activeVehicleId, setActiveVehicle, vehicles: vehicles ?? [] }
}
