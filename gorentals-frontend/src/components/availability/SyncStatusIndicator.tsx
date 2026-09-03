'use client';

import React from 'react';
import { CheckCheck, Loader2, AlertCircle, AlertTriangle, RefreshCw } from 'lucide-react';
import { SyncStatusIndicatorProps } from './types';
import { format } from 'date-fns';

export function SyncStatusIndicator({
  status,
  lastSyncedAt,
  onRetry,
  className = '',
}: SyncStatusIndicatorProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
        status === 'synced'
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
          : status === 'syncing'
          ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800'
          : status === 'conflict'
          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
      } ${className}`}
    >
      {status === 'synced' && (
        <>
          <CheckCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            {lastSyncedAt
              ? `Synced ${format(lastSyncedAt, 'h:mm a')}`
              : 'Synced'}
          </span>
        </>
      )}

      {status === 'syncing' && (
        <>
          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-primary shrink-0" />
          <span>Syncing changes...</span>
        </>
      )}

      {status === 'conflict' && (
        <>
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Conflict detected</span>
        </>
      )}

      {status === 'error' && (
        <>
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>Sync failed</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="ml-1 inline-flex items-center gap-1 underline font-bold hover:text-rose-900 dark:hover:text-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded"
              aria-label="Retry sync"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          )}
        </>
      )}
    </div>
  );
}
