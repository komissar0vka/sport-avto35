import { useState } from 'react'
import { cn } from '../../utils/cn'
import type { Icon } from './Icon'

// Falls back to a static placeholder-image asset when no real photo is
// available yet, or when the real photo fails to load.
function hashHue(seed: string) {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360
  return h
}

export function ImagePlaceholder({
  seed,
  src,
  icon = 'car',
  fallbackImage,
  className,
  label,
}: {
  seed: string
  src?: string
  icon?: Parameters<typeof Icon>[0]['name']
  /** Fixed image to show instead of the generic hue-rotated icon when there's no real photo. */
  fallbackImage?: string
  className?: string
  label?: string
}) {
  const [failed, setFailed] = useState(false)
  const hue = hashHue(seed)

  if (src && !failed) {
    return (
      <div className={cn('relative overflow-hidden bg-white', className)}>
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-contain"
          onError={() => setFailed(true)}
        />
        {label && (
          <span className="absolute bottom-2 left-2 rounded bg-black/30 px-1.5 py-0.5 text-[10px] font-medium text-white/70">
            {label}
          </span>
        )}
      </div>
    )
  }

  if (fallbackImage) {
    return (
      <div className={cn('relative overflow-hidden bg-white', className)}>
        <img src={fallbackImage} alt="" loading="lazy" className="h-full w-full object-contain" />
        {label && (
          <span className="absolute bottom-2 left-2 rounded bg-black/30 px-1.5 py-0.5 text-[10px] font-medium text-white/70">
            {label}
          </span>
        )}
      </div>
    )
  }

  return (
    <div className={cn('relative overflow-hidden bg-graphite-900', className)}>
      <img
        src={`/img/placeholders/${icon}.svg`}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover"
        style={{ filter: `hue-rotate(${hue}deg) saturate(0.9)` }}
      />
      {label && (
        <span className="absolute bottom-2 left-2 rounded bg-black/30 px-1.5 py-0.5 text-[10px] font-medium text-white/70">
          {label}
        </span>
      )}
    </div>
  )
}
