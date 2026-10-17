'use client'

import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'
import { Sun, Moon, Monitor } from 'lucide-react'
import { cn } from '@/lib/utils'

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  // Avoid hydration mismatch
  useEffect(() => setMounted(true), [])

  if (!mounted) return (
    <div className="w-[140px] h-12 rounded-full bg-surface-subtle animate-pulse" />
  )

  return (
    <div className="flex items-center p-1 bg-surface-subtle/60 backdrop-blur-md rounded-full border border-border-subtle w-fit">
      <button
        onClick={() => setTheme('light')}
        className={cn(
          "relative min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-full transition-all duration-300 group",
          theme === 'light' 
            ? "bg-surface-base text-amber-500 shadow-sm border border-border-subtle/50" 
            : "text-text-muted hover:text-text-primary"
        )}
        aria-label="Light mode"
      >
        <Sun size={16} className={cn("relative z-10", theme === 'light' ? "scale-110" : "scale-100")} />
        {theme === 'light' && (
          <div className="absolute inset-0 bg-amber-500/10 blur-md rounded-full -z-0" />
        )}
      </button>

      <button
        onClick={() => setTheme('system')}
        className={cn(
          "relative min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-full transition-all duration-300 group mx-0.5",
          theme === 'system' 
            ? "bg-surface-base text-brand-primary shadow-sm border border-border-subtle/50" 
            : "text-text-muted hover:text-text-primary"
        )}
        aria-label="System mode"
      >
        <Monitor size={16} className={cn("relative z-10", theme === 'system' ? "scale-110" : "scale-100")} />
      </button>

      <button
        onClick={() => setTheme('dark')}
        className={cn(
          "relative min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center rounded-full transition-all duration-300 group",
          theme === 'dark' 
            ? "bg-surface-base text-brand-primary shadow-sm border border-border-subtle/50" 
            : "text-text-muted hover:text-text-primary"
        )}
        aria-label="Dark mode"
      >
        <Moon size={16} className={cn("relative z-10", theme === 'dark' ? "scale-110" : "scale-100")} />
        {theme === 'dark' && (
          <div className="absolute inset-0 bg-brand-primary/10 blur-md rounded-full -z-0" />
        )}
      </button>
    </div>
  )
}
