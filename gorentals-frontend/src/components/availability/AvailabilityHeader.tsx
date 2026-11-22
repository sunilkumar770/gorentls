'use client';

import React from 'react';
import { Calendar as CalendarIcon } from 'lucide-react';
import { AvailabilityHeaderProps } from './types';
import { SyncStatusIndicator } from './SyncStatusIndicator';

export function AvailabilityHeader({
  listingTitle,
  syncStatus,
  lastSyncedAt,
  onRetry,
  className = '',
}: AvailabilityHeaderProps) {
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border-subtle ${className}`}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-brand-50 dark:bg-brand-950/50 text-brand-primary">
            <CalendarIcon className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-text-primary tracking-tight">
              Availability Command Center
            </h2>
            {listingTitle && (
              <p className="text-xs font-semibold text-brand-primary truncate max-w-md">
                Managing: {listingTitle}
              </p>
            )}
          </div>
        </div>
        <p className="text-xs text-text-secondary">
          Select dates to manually block vehicle for maintenance or personal use, or review confirmed renter reservations.
        </p>
      </div>

      <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
        <SyncStatusIndicator
          status={syncStatus}
          lastSyncedAt={lastSyncedAt}
          onRetry={onRetry}
        />
      </div>
    </div>
  );
}
