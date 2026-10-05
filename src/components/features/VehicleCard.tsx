import { Link } from 'react-router-dom'
import type { Vehicle } from '../../types'
import { ImagePlaceholder } from '../ui/Placeholder'
import { Icon } from '../ui/Icon'
import { Button } from '../ui/Button'
import { cn } from '../../utils/cn'

export function VehicleCard({
  vehicle,
  active,
  onSelect,
}: {
  vehicle: Vehicle
  active?: boolean
  onSelect?: (id: string) => void
}) {
  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden rounded-2xl border bg-white transition-shadow duration-200 hover:shadow-[var(--shadow-card-hover)]',
        active ? 'border-accent ring-1 ring-accent' : 'border-graphite-100',
      )}
    >
      {vehicle.image && vehicle.image !== '/img/car-generic.jpg' ? (
        <img src={vehicle.image} alt={`${vehicle.make} ${vehicle.model}`} className="h-32 w-full object-cover" loading="lazy" />
      ) : (
        <ImagePlaceholder seed={vehicle.id} icon="car" className="h-32 w-full" />
      )}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-graphite-950">
              {vehicle.make} {vehicle.model}
            </h3>
            <p className="text-sm text-graphite-500">
              {vehicle.year} · {vehicle.engine} · {vehicle.transmission}
            </p>
          </div>
          {active && (
            <span className="flex items-center gap-1 rounded-full bg-accent/10 px-2 py-1 text-xs font-medium text-accent">
              <Icon name="check" size={12} /> Активен
            </span>
          )}
        </div>

        {vehicle.nextServiceKm != null && (
          <div className="mt-3 rounded-xl bg-graphite-50 px-3 py-2 text-sm text-graphite-700">
            Следующее ТО через <span className="font-semibold text-graphite-950">{vehicle.nextServiceKm.toLocaleString('ru-RU')} км</span>
          </div>
        )}

        <div className="mt-4 flex gap-2">
          {onSelect && !active && (
            <Button variant="outline" size="sm" onClick={() => onSelect(vehicle.id)} fullWidth>
              Выбрать
            </Button>
          )}
          <Link to={`/auto/${vehicle.id}`} className="flex-1">
            <Button variant={active ? 'primary' : 'secondary'} size="sm" fullWidth>
              Подробнее
            </Button>
          </Link>
        </div>
      </div>
    </div>
  )
}
