'use client';

import { ShieldAlert, RotateCcw } from 'lucide-react';

export function ErrorFallback({ error, resetErrorBoundary }: { error: any; resetErrorBoundary: () => void }) {
  return (
    <div className="bg-surface-lowest dark:bg-surface-subtle rounded-[var(--r-xl)] shadow-sm border border-status-error-border/40 p-12 text-center">
      <div className="w-16 h-16 bg-status-error-bg dark:bg-red-950/30 rounded-full flex items-center justify-center mx-auto mb-5 ring-1 ring-status-error-border/30">
        <ShieldAlert className="w-8 h-8 text-status-error-text" />
      </div>
      <h3 className="font-display text-xl font-bold text-text-primary dark:text-white mb-2">Interface Disruption</h3>
      <p className="text-text-secondary dark:text-slate-400 text-sm mb-2 max-w-sm mx-auto">
        An unexpected error occurred while rendering this section:
      </p>
      {error?.message && (
        <p className="text-xs font-mono text-status-error-text dark:text-red-400 bg-status-error-bg dark:bg-red-950/30 border border-status-error-border/50 px-3 py-2 rounded-lg mt-2 mb-6 max-w-sm mx-auto break-words leading-relaxed">
          {error.message}
        </p>
      )}
      <button
        onClick={resetErrorBoundary}
        className="inline-flex h-12 items-center justify-center gap-2 px-8 bg-brand-primary text-white text-sm font-bold rounded-[var(--r-md)] shadow-sm hover:bg-brand-hover active:scale-95 transition-all duration-150"
      >
        <RotateCcw className="w-4 h-4" /> Reset Interface
      </button>
    </div>
  );
}
