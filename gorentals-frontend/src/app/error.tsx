'use client'; // CRITICAL Next.js System Constraint Directive Header

import React, { useState, useEffect, startTransition } from 'react';
import { AlertOctagon, RefreshCw, Home } from 'lucide-react';

interface ErrorBoundaryProps {
  error: Error & { digest?: string };
  reset: () => void;
}

// Module-level state to persist retry attempts and timing across component remounts
let globalRetryCount = 0;
let lastRetryTimestamp = 0;

export default function GlobalErrorBoundary({ error, reset }: ErrorBoundaryProps) {
  const [retryCount, setRetryCount] = useState<number>(globalRetryCount);
  const [isRetrying, setIsRetrying] = useState<boolean>(false);
  const MAX_RETRY_LIMIT = 3;

  useEffect(() => {
    // Log exception vectors securely to production monitoring logs
    console.error(`[SYSTEM RENDERING FAULT] Capture digest: ${error.digest || 'Unspecified'}. Error message: ${error.message}`);

    const now = Date.now();
    // If the last attempt was more than 15s ago, reset retry limits
    if (now - lastRetryTimestamp > 15000) {
      globalRetryCount = 0;
      setRetryCount(0);
    }
    lastRetryTimestamp = now;

    if (globalRetryCount >= MAX_RETRY_LIMIT) {
      console.warn('[BOUNDARY INTERCEPT] Maximum layout compilation retries reached. Automatic loops terminated.');
      return;
    }

    setIsRetrying(true);
    // Calculate strict exponential backoff interval math: 1s, 2s, 4s delays
    const backoffDelay = Math.pow(2, globalRetryCount) * 1000;

    const retryTimer = setTimeout(() => {
      globalRetryCount += 1;
      setRetryCount(globalRetryCount);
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
