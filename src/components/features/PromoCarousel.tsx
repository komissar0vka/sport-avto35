import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Offer } from '../../types'
import { Icon } from '../ui/Icon'

const AUTOPLAY_MS = 5000

export function PromoCarousel({ offers }: { offers: Offer[] }) {
  const [index, setIndex] = useState(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const goTo = useCallback(
    (i: number) => {
      if (offers.length === 0) return
      setIndex(((i % offers.length) + offers.length) % offers.length)
    },
    [offers.length],
  )

  useEffect(() => {
    if (offers.length <= 1) return
    timerRef.current = setInterval(() => setIndex((i) => (i + 1) % offers.length), AUTOPLAY_MS)
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [offers.length])

  const pause = () => {
    if (timerRef.current) clearInterval(timerRef.current)
  }
  const resume = () => {
    if (offers.length <= 1) return
    pause()
    timerRef.current = setInterval(() => setIndex((i) => (i + 1) % offers.length), AUTOPLAY_MS)
  }

  if (offers.length === 0) return null

  const current = offers[index]

  return (
    <div
      className="group relative overflow-hidden rounded-3xl bg-graphite-950"
      onMouseEnter={pause}
      onMouseLeave={resume}
    >
      <Link
        to="/offers"
        className="flex min-h-[220px] flex-col justify-end gap-2 bg-gradient-to-br from-accent/30 via-graphite-900 to-graphite-950 p-6 sm:min-h-[260px] sm:p-8"
      >
        <span className="w-fit rounded-full bg-accent px-3 py-1 text-xs font-bold text-white">
          {current.discount}
        </span>
        <h3 className="text-xl font-bold text-white sm:text-2xl">{current.title}</h3>
        <p className="max-w-lg text-sm text-graphite-300">{current.description}</p>
      </Link>

      {offers.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Предыдущая акция"
            onClick={() => goTo(index - 1)}
            className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white opacity-0 backdrop-blur transition-opacity hover:bg-white/20 group-hover:opacity-100"
          >
            <Icon name="chevronLeft" size={18} />
          </button>
          <button
            type="button"
            aria-label="Следующая акция"
            onClick={() => goTo(index + 1)}
            className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white opacity-0 backdrop-blur transition-opacity hover:bg-white/20 group-hover:opacity-100"
          >
            <Icon name="chevronRight" size={18} />
          </button>

          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">
            {offers.map((o, i) => (
              <button
                key={o.id}
                type="button"
                aria-label={`Акция ${i + 1}`}
                onClick={() => goTo(i)}
                className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-white' : 'w-1.5 bg-white/40'}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
