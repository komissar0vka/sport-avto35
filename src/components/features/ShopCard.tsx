import { Link } from 'react-router-dom'
import type { Shop } from '../../types'
import { ImagePlaceholder } from '../ui/Placeholder'
import { Icon } from '../ui/Icon'
import { Badge } from '../ui/Badge'

const typeLabel = { store: 'Магазин', service: 'Автосервис', both: 'Магазин и сервис' } as const

export function ShopCard({ shop }: { shop: Shop }) {
  return (
    <Link
      to={`/shops/${shop.id}`}
      className="flex gap-4 overflow-hidden rounded-2xl border border-graphite-100 bg-white p-3 transition-shadow duration-200 hover:shadow-[var(--shadow-card-hover)]"
    >
      <ImagePlaceholder seed={shop.id} icon="building" className="h-28 w-28 shrink-0 rounded-xl" />
      <div className="flex flex-1 flex-col py-1">
        <Badge variant="neutral" className="w-fit">{typeLabel[shop.type]}</Badge>
        <h3 className="mt-1.5 text-[15px] font-semibold text-graphite-950">{shop.name}</h3>
        <span className="mt-1 flex items-start gap-1.5 text-sm text-graphite-500">
          <Icon name="mapPin" size={14} className="mt-0.5 shrink-0" /> {shop.address}
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-sm text-graphite-500">
          <Icon name="clock" size={14} className="shrink-0" /> {shop.hours}
        </span>
      </div>
    </Link>
  )
}
