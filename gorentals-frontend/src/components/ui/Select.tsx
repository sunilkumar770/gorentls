// src/components/ui/Select.tsx
import { forwardRef, useId } from 'react'
import { cn } from '@/lib/utils'

type SelectSize = 'sm' | 'md' | 'lg'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label?: string
  error?: string
  hint?: string
  options?: SelectOption[]
  size?: SelectSize
  labelClassName?: string
}

const SIZE_STYLES: Record<SelectSize, string> = {
  sm: 'h-9 px-3 md:h-8 text-base md:text-xs',
  md: 'h-11 px-4 md:h-10 text-base md:text-sm',
  lg: 'h-12 px-5 md:h-11 text-base md:text-sm',
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, hint, options, size = 'md', className, labelClassName, id, children, ...props }, ref) => {
    const generatedId = useId()
    const selectId = id ?? generatedId
    const errorId = `${selectId}-error`
    const hintId = `${selectId}-hint`

    return (
      <div className="space-y-1.5 w-full">
        {label && (
          <label
            htmlFor={selectId}
            className={cn('block text-xs font-semibold text-text-secondary', labelClassName)}
          >
            {label}
          </label>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            aria-invalid={!!error}
            aria-describedby={cn(
              error ? errorId : undefined,
              hint ? hintId : undefined
            )}
            className={cn(
              // Base
              'w-full rounded-lg border bg-surface-lowest text-text-primary pr-10',
              SIZE_STYLES[size],
              // Focus
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
              'focus-visible:ring-offset-1 focus-visible:ring-offset-surface-base',
              'transition-shadow duration-fast',
              // State
              error
                ? 'border-status-error-border focus-visible:ring-status-error-border'
                : 'border-border-subtle hover:border-border-default',
              'disabled:opacity-50 disabled:cursor-not-allowed',
              'appearance-none',
              className
            )}
            {...props}
          >
            {options
              ? options.map((opt) => (
                  <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </option>
                ))
              : children}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-text-tertiary">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
        {error && (
          <p id={errorId} role="alert" className="text-xs text-status-error-text flex items-center gap-1">
            <span aria-hidden="true">⚠</span>
            {error}
          </p>
        )}
        {hint && !error && (
          <p id={hintId} className="text-xs text-text-tertiary">{hint}</p>
        )}
      </div>
    )
  }
)
Select.displayName = 'Select'
