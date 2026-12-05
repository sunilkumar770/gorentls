'use client'
// GoRentals Theme Provider - Locked to light theme defaults
import * as React from 'react'
import { ThemeProvider as NextThemesProvider, ThemeProviderProps } from 'next-themes'

export function ThemeProvider({ children, nonce, ...props }: ThemeProviderProps & { nonce?: string }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      storageKey="gorentals-theme"
      disableTransitionOnChange={false}
      nonce={nonce}
      {...props}
    >
      {children}
    </NextThemesProvider>
  )
}
