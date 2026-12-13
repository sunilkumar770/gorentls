'use client';

import React, { useEffect, useRef, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertOctagon, RefreshCw, Home } from 'lucide-react';
import * as Sentry from '@sentry/nextjs';

interface ErrorBoundaryProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalErrorBoundary({ error, reset }: ErrorBoundaryProps) {
  const router = useRouter();
  const reportedDigestRef = useRef<string | null>(null);

  useEffect(() => {
    const reportKey = error.digest || error.message || 'unknown';
    if (reportedDigestRef.current === reportKey) return;
    reportedDigestRef.current = reportKey;

    Sentry.captureException(error);

    const currentPath =
      typeof window !== 'undefined' ? window.location.pathname : 'server-render';
    console.error(
      `[SYSTEM RENDERING FAULT] Path: ${currentPath}. Capture digest: ${error.digest || 'Unspecified'}.`
    );

    fetch('/api/errors', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: error.message || 'Unhandled application error',
        url: currentPath,
        digest: error.digest || 'unspecified',
        ...(process.env.NODE_ENV !== 'production' ? { stack: error.stack || '' } : {}),
      }),
    }).catch((e) =>
      console.warn('[Error Tracker] Failed to send error telemetry:', e?.message || e)
    );
  }, [error]);

  const handleTryAgain = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="min-h-screen bg-[var(--surface-base)] text-[var(--text-primary)] flex items-center justify-center p-6"
    >
      <div className="max-w-xl w-full bg-[var(--surface-lowest)] rounded-[2.5rem] border border-[var(--border-subtle)] p-8 md:p-10 shadow-xl space-y-6 text-center">
        <div className="w-16 h-16 bg-status-danger-bg border border-status-error-border/20 text-status-danger-text rounded-2xl flex items-center justify-center mx-auto shadow-sm">
          <AlertOctagon className="w-8 h-8" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h2 className="text-2xl font-black tracking-tight">Something went wrong</h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            We hit an unexpected issue while loading this page. Your account and bookings remain safe.
          </p>
          {error.digest && (
            <p className="text-xs font-mono text-[var(--text-muted)] pt-1">
              Reference: {error.digest}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <button
            type="button"
            onClick={handleTryAgain}
            className="h-12 bg-[var(--surface-subtle)] hover:bg-[var(--surface-raised)] border border-[var(--border-default)] rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Try Again</span>
          </button>
          <a
            href="/"
            className="h-12 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/10"
          >
            <Home className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Return Home</span>
          </a>
        </div>
      </div>
    </div>
  );
}
