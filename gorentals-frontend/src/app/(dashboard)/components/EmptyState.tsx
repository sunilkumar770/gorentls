// src/app/(dashboard)/components/EmptyState.tsx
import React from 'react'

interface Props {
  icon: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
  cta?: { label: string; href: string }
}

export function EmptyState({ icon, title, description, action, cta }: Props) {
  return (
    <div className="rounded-2xl border border-dashed border-border-subtle p-10 text-center bg-surface-lowest/50">
      <div className="flex justify-center mb-4">
        <div className="w-12 h-12 bg-surface-subtle rounded-xl flex items-center justify-center text-text-muted">
          {typeof icon === 'string' ? (
            <span className="text-2xl" aria-hidden="true">{icon}</span>
          ) : (
            icon
          )}
        </div>
      </div>
      <h3 className="text-sm font-semibold text-text-primary mb-1">{title}</h3>
      <p className="text-xs text-text-muted max-w-xs mx-auto">{description}</p>
      {action && <div className="mt-4">{action}</div>}
      {cta && !action && (
        <a
          href={cta.href}
          className="mt-4 inline-flex items-center gap-2 bg-brand-primary hover:bg-brand-hover text-text-inverse text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
        >
          {cta.label}
        </a>
      )}
    </div>
  )
}
