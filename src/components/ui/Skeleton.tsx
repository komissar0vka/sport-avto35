import { cn } from '../../utils/cn'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-graphite-100', className)} />
}

export function ProductCardSkeleton() {
  return (
    <div className="rounded-2xl border border-graphite-100 p-3">
      <Skeleton className="aspect-square w-full" />
      <Skeleton className="mt-3 h-3 w-1/3" />
      <Skeleton className="mt-2 h-4 w-4/5" />
      <Skeleton className="mt-2 h-4 w-2/5" />
      <Skeleton className="mt-3 h-9 w-full rounded-full" />
    </div>
  )
}

export function CardRowSkeleton() {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-graphite-100 p-4">
      <Skeleton className="h-16 w-16 shrink-0 rounded-xl" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3.5 w-2/3" />
        <Skeleton className="h-3 w-1/3" />
      </div>
    </div>
  )
}
