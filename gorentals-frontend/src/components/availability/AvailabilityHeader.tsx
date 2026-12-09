'use client';

import React from 'react';
import { Calendar as CalendarIcon, Car } from 'lucide-react';
import { AvailabilityHeaderProps } from './types';
import { SyncStatusIndicator } from './SyncStatusIndicator';

export function AvailabilityHeader({
  listingTitle,
  syncStatus,
  lastSyncedAt,
  onRetry,
  fleetSummary,
  onOpenManageFleet,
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
        {onOpenManageFleet && (
          <button
            type="button"
            onClick={onOpenManageFleet}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle hover:border-brand-primary text-xs font-bold text-text-primary flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <Car className="w-3.5 h-3.5 text-brand-primary" aria-hidden="true" />
            <span>
              Manage Fleet ({fleetSummary?.totalUnits ?? 1})
            </span>
          </button>
        )}
        <SyncStatusIndicator
          status={syncStatus}
          lastSyncedAt={lastSyncedAt}
          onRetry={onRetry}
        />
      </div>
    </div>
  );
}
