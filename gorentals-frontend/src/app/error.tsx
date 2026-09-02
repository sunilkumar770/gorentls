'use client'; // CRITICAL Next.js System Constraint Directive Header

import React, { useState, useEffect, startTransition } from 'react';
import { AlertOctagon, RefreshCw, Home } from 'lucide-react';
import * as Sentry from '@sentry/nextjs';

interface ErrorBoundaryProps {
  error: Error & { digest?: string };
  reset: () => void;
}

// Module-level state to persist retry attempts and timing keyed by pathname across component remounts
const pathRetryCounts = new Map<string, number>();
const pathLastRetryTimestamps = new Map<string, number>();

function getPathKey(): string {
  if (typeof window !== 'undefined') {
    return window.location.pathname;
  }
  return 'ssr-fallback';
}

export default function GlobalErrorBoundary({ error, reset }: ErrorBoundaryProps) {
  const pathKey = getPathKey();
  const [retryCount, setRetryCount] = useState<number>(pathRetryCounts.get(pathKey) || 0);
  const [isRetrying, setIsRetrying] = useState<boolean>(false);
  const MAX_RETRY_LIMIT = 3;

  useEffect(() => {
    const currentPathKey = getPathKey();
    // Dispatch exception to Sentry monitoring
    Sentry.captureException(error);
    // Log exception vectors securely to production monitoring logs
    console.error(`[SYSTEM RENDERING FAULT] Path: ${currentPathKey}. Capture digest: ${error.digest || 'Unspecified'}. Error message: ${error.message}`);

    // POST error telemetry to monitoring backend controller
    fetch('/api/errors', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: error.message,
        url: currentPathKey,
        digest: error.digest || 'unspecified',
        stack: error.stack || '',
      }),
    }).catch(e => console.warn('[Error Tracker] Failed to send error telemetry:', e.message));

    const now = Date.now();
    const lastRetry = pathLastRetryTimestamps.get(currentPathKey) || 0;
    
    // If the last attempt was more than 15s ago, reset retry limits for this path
    if (now - lastRetry > 15000) {
      pathRetryCounts.set(currentPathKey, 0);
      setRetryCount(0);
    }
    pathLastRetryTimestamps.set(currentPathKey, now);

    const currentCount = pathRetryCounts.get(currentPathKey) || 0;
    if (currentCount >= MAX_RETRY_LIMIT) {
      console.warn(`[BOUNDARY INTERCEPT] Maximum layout compilation retries reached for path ${currentPathKey}. Automatic loops terminated.`);
      return;
    }

    setIsRetrying(true);
    // Calculate strict exponential backoff interval math: 1s, 2s, 4s delays
    const backoffDelay = Math.pow(2, currentCount) * 1000;

    const retryTimer = setTimeout(() => {
      const nextCount = currentCount + 1;
      pathRetryCounts.set(currentPathKey, nextCount);
      setRetryCount(nextCount);
      startTransition(() => {
        setIsRetrying(false);
        reset(); // Attempt dynamic functional recovery loop trigger
      });
    }, backoffDelay);

    return () => clearTimeout(retryTimer);
  }, [error, reset]);

  return (
    <div className="min-h-screen bg-[var(--surface-base)] text-[var(--text-primary)] flex items-center justify-center p-6">
      <div className="max-w-xl w-full bg-[var(--surface-lowest)] rounded-[2.5rem] border border-[var(--border-subtle)] p-8 md:p-10 shadow-xl space-y-6 text-center">
        <div className="w-16 h-16 bg-status-danger-bg border border-status-error-border/20 text-status-danger-text rounded-2xl flex items-center justify-center mx-auto shadow-sm">
          <AlertOctagon className="w-8 h-8 animate-pulse" />
        </div>

        <div className="space-y-2">
          <h2 className="text-2xl font-black tracking-tight">System Interface Recovery Active</h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {retryCount >= MAX_RETRY_LIMIT 
              ? 'Our profile data storage cluster is temporarily recovering. Please try returning to the main dashboard workspace.'
              : `Detecting transient data layer sync variations. Executing automated background alignment (Attempt ${retryCount + 1}/${MAX_RETRY_LIMIT})...`}
          </p>
        </div>

        {retryCount >= MAX_RETRY_LIMIT && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <button
              onClick={() => window.location.reload()}
              className="h-12 bg-[var(--surface-subtle)] hover:bg-[var(--surface-raised)] border border-[var(--border-default)] rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Hard Reload Browser</span>
            </button>
            <a
              href="/dashboard"
              className="h-12 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/10"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Return Dashboard</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
