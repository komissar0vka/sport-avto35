import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { cn } from '../../utils/cn'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  icon?: ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, icon, className, id, ...rest }, ref) => {
    const inputId = id ?? rest.name
    return (
      <label className="block" htmlFor={inputId}>
        {label && <span className="mb-1.5 block text-sm font-medium text-graphite-700">{label}</span>}
        <span className="relative flex items-center">
          {icon && <span className="pointer-events-none absolute left-3.5 text-graphite-400">{icon}</span>}
          <input
            id={inputId}
            ref={ref}
            className={cn(
              'h-11 w-full rounded-xl border border-graphite-200 bg-white px-3.5 text-[15px] text-graphite-950 placeholder:text-graphite-400',
              'transition-colors focus:border-graphite-950 focus:outline-none',
              icon && 'pl-10',
              error && 'border-danger focus:border-danger',
              className,
            )}
            {...rest}
          />
        </span>
        {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
      </label>
    )
  },
)
Input.displayName = 'Input'
