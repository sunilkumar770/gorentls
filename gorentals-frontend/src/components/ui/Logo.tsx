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
  sm: { icon: 28, text: 'text-lg' },
  md: { icon: 36, text: 'text-xl' },
  lg: { icon: 44, text: 'text-2xl' },
}

export function Logo({ size = 'md', className, hideText = false, textClassName }: LogoProps) {
  const { icon, text } = SIZE_MAP[size]

  return (
    <Link href="/" className={cn('flex items-center gap-2 group', className)}>
      <div 
        className="flex items-center justify-center transition-transform group-hover:scale-105"
        style={{ width: icon, height: icon }}
      >
        <Image
          src="/logo.png"
          alt="GoRentals Brand Logo"
          width={icon}
          height={icon}
          priority
          className="rounded-[28%] object-cover"
        />
      </div>
      {!hideText && (
        <span className={cn('font-bold text-text-primary tracking-tight font-display', text, textClassName)}>
          GoRentals
        </span>
      )}
    </Link>
  )
}

export function LogoMark({ className, size = 32 }: { className?: string, size?: number }) {
  return (
    <div 
      className={cn(
        'flex items-center justify-center',
        className
      )}
      style={{ width: size, height: size }}
    >
      <Image
        src="/logo.png"
        alt="GoRentals Brand Logo"
        width={size}
        height={size}
        priority
        className="rounded-[28%] object-cover"
      />
    </div>
  )
}
