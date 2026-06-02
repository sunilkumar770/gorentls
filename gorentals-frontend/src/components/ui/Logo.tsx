// src/components/ui/Logo.tsx
import Link from 'next/link'
import Image from 'next/image'
import { cn } from '@/lib/utils'

interface LogoProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
  hideText?: boolean
  textClassName?: string
}

const SIZE_MAP = {
  sm: { px: 24, text: 'text-base' },
  md: { px: 32, text: 'text-lg' },
  lg: { px: 40, text: 'text-xl' },
}

export function LogoMark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <div
      className={cn('flex items-center justify-center', className)}
      style={{ width: size, height: size, minWidth: size, minHeight: size }}
    >
      <Image
        src="/logo.png"
        alt="GoRentals Brand Logo"
        width={size}
        height={size}
        sizes={`${size}px`}
        priority
        className="rounded-[28%] object-cover"
        style={{ width: size, height: size }}
      />
    </div>
  )
}

export function Logo({ size = 'md', className, hideText = false, textClassName }: LogoProps) {
  const { px, text } = SIZE_MAP[size]
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <LogoMark size={px} />
      {!hideText && (
        <span
          className={cn(
            'font-bold tracking-tight text-text-primary',
            text,
            textClassName
          )}
        >
          GoRentals
        </span>
      )}
    </div>
  )
}

export default Logo
