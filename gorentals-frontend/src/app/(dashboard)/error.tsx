'use client';

import React, { useEffect, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, RefreshCw, Home } from 'lucide-react';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function DashboardErrorBoundary({ error, reset }: ErrorProps) {
  const router = useRouter();

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  const handleRetry = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="flex flex-col items-center justify-center min-h-[50vh] gap-6 text-center p-8 bg-[var(--surface-lowest)] border border-[var(--border-subtle)] rounded-[2.5rem] shadow-sm max-w-xl mx-auto my-12"
    >
      <div className="w-14 h-14 bg-status-warn-bg border border-status-warning-border/20 text-status-warn-text rounded-2xl flex items-center justify-center shadow-sm">
        <AlertCircle className="w-7 h-7" aria-hidden="true" />
      </div>

      <div className="space-y-2">
        <h2 className="text-xl font-bold text-[var(--text-primary)]">Dashboard Connection Suspended</h2>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-md mx-auto">
          We couldn&apos;t load this dashboard section right now. Please try again.
        </p>
        {error.digest && (
          <p className="inline-block text-xs font-mono text-[var(--text-muted)] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] px-3 py-1 rounded-full mt-2">
            Ref: {error.digest}
          </p>
        )}
      </div>

      <div className="flex gap-4 w-full justify-center pt-2">
        <button
          type="button"
          onClick={handleRetry}
          className="h-11 px-6 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/10 active:scale-95"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Retry Connection</span>
        </button>
        <Link
          href="/"
          className="h-11 px-6 bg-[var(--surface-subtle)] hover:bg-[var(--surface-raised)] border border-[var(--border-default)] rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-95"
        >
          <Home className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Return Home</span>
        </Link>
      </div>
    </div>
  );
}
