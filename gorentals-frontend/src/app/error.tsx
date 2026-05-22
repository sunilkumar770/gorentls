'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Frontend Error Boundary caught:', error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-base px-4">
      <div className="max-w-md w-full text-center space-y-6">
        <div className="flex justify-center">
          <div className="p-4 bg-status-error-bg dark:bg-red-950/30 rounded-full ring-1 ring-status-error-border/30">
            <AlertTriangle className="w-12 h-12 text-status-error-text dark:text-red-400" />
          </div>
        </div>

        <h1 className="text-3xl font-bold text-text-primary dark:text-white">Something went wrong</h1>
        <p className="text-text-secondary dark:text-slate-400">
          We've encountered an unexpected error. Our team has been notified and we're working to fix it.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <button
            onClick={() => reset()}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-brand-primary text-white rounded-xl font-semibold hover:bg-brand-hover active:scale-95 transition-all duration-150"
          >
            <RefreshCw className="w-4 h-4" />
            Try Again
          </button>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-surface-raised dark:bg-surface-subtle text-text-secondary dark:text-slate-300 border border-border-subtle dark:border-slate-700 rounded-xl font-semibold hover:bg-surface-overlay dark:hover:bg-surface-overlay transition-all duration-150"
          >
            <Home className="w-4 h-4" />
            Back to Homepage
          </Link>
        </div>

        {process.env.NODE_ENV === 'development' && (
          <div className="mt-8 text-left p-4 bg-status-error-bg dark:bg-red-950/30 border border-status-error-border/40 rounded-xl overflow-auto max-h-48">
            <p className="text-xs font-bold text-status-error-text dark:text-red-400 mb-2">Debug Info:</p>
            <p className="text-xs font-mono text-status-error-text dark:text-red-400">{error.message}</p>
            <pre className="mt-2 text-xs font-mono text-text-secondary dark:text-slate-500 whitespace-pre-wrap break-all">{error.stack}</pre>
          </div>
        )}
      </div>
    </div>
  );
}

