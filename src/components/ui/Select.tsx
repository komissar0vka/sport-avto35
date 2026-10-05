import type { SelectHTMLAttributes } from 'react'
import { cn } from '../../utils/cn'
import { Icon } from './Icon'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  options: { value: string; label: string }[]
  placeholder?: string
}

export function Select({ label, options, placeholder, className, id, ...rest }: SelectProps) {
  const selectId = id ?? rest.name
  return (
    <label className="block" htmlFor={selectId}>
      {label && <span className="mb-1.5 block text-sm font-medium text-graphite-700">{label}</span>}
      <span className="relative block">
        <select
          id={selectId}
          className={cn(
            'h-11 w-full appearance-none rounded-xl border border-graphite-200 bg-white px-3.5 pr-9 text-[15px] text-graphite-950',
            'transition-colors focus:border-graphite-950 focus:outline-none',
            className,
          )}
          {...rest}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevronDown" size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-graphite-400" />
      </span>
    </label>
  )
}
