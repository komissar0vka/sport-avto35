import { Link } from 'react-router-dom'
import type { ServiceType } from '../../types'
import { ImagePlaceholder } from '../ui/Placeholder'
import { Icon } from '../ui/Icon'
import { formatPrice } from '../../utils/format'

export function ServiceCard({ service }: { service: ServiceType }) {
  return (
    <Link
      to={`/service/${service.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-graphite-100 bg-white transition-shadow duration-200 hover:shadow-[var(--shadow-card-hover)]"
    >
      <ImagePlaceholder seed={service.slug} icon="wrench" className="h-36 w-full" />
      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-[15px] font-semibold text-graphite-950">{service.title}</h3>
        <p className="mt-1 line-clamp-2 flex-1 text-sm text-graphite-500">{service.shortDescription}</p>
        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="flex items-center gap-1 text-graphite-500">
            <Icon name="clock" size={14} /> {service.durationMinutes} мин
          </span>
          <span className="font-semibold text-graphite-950">от {formatPrice(service.priceFrom)}</span>
        </div>
      </div>
    </Link>
  )
}
