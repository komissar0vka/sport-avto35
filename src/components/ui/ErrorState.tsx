import { Icon } from './Icon'
import { Button } from './Button'

export function ErrorState({ message = 'Что-то пошло не так', onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-danger/30 bg-danger/5 px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-danger/10 text-danger">
        <Icon name="warning" size={26} />
      </div>
      <h3 className="text-lg font-semibold text-graphite-950">{message}</h3>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-5" onClick={onRetry}>
          Повторить
        </Button>
      )}
    </div>
  )
}
