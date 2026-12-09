'use client';

import React from 'react';
import { format, parseISO, differenceInCalendarDays } from 'date-fns';
import { Lock, Trash2, CalendarCheck2, Loader2 } from 'lucide-react';
import { BlockedPeriodsListProps, BlockedRange } from './types';
import { getTodayIST } from '@/utils/dateIST';

export function BlockedPeriodsList({
  blockedRanges,
  onUnblock,
  unblockingId,
  className = '',
}: BlockedPeriodsListProps) {
  const todayStr = getTodayIST();

  // Only display active intervals intersecting today or the future (endDate >= todayStr)
  const sortedPeriods = [...blockedRanges]
    .filter((p) => !p.endDate || p.endDate >= todayStr)
    .sort((a, b) => {
      try {
        return parseISO(a.startDate).getTime() - parseISO(b.startDate).getTime();
      } catch {
        return 0;
      }
    });

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">
          Active Blocked Periods ({sortedPeriods.length})
        </h3>
        <span className="text-xs text-text-muted">
          {sortedPeriods.filter((p) => p.reason === 'MANUAL').length} manual blocks
        </span>
      </div>

      {sortedPeriods.length === 0 ? (
        <div className="p-6 bg-surface-lowest dark:bg-surface-subtle rounded-2xl border border-dashed border-border-subtle text-center space-y-2">
          <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <CalendarCheck2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-bold text-text-primary">
              All dates available
            </p>
            <p className="text-xs text-text-secondary max-w-xs mx-auto">
              No dates are currently blocked. Your vehicle is fully open for renter reservations.
            </p>
          </div>
        </div>
      ) : (
        <div
          role="list"
          aria-label="Blocked dates and reservations"
          className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1 scrollbar-thin"
        >
          {sortedPeriods.map((period: BlockedRange, idx) => {
            let startFormatted = period.startDate;
            let endFormatted = period.endDate;
            let daysCount = 1;

            try {
              const s = parseISO(period.startDate);
              const e = parseISO(period.endDate);
              startFormatted = format(s, 'MMM d, yyyy');
              endFormatted = format(e, 'MMM d, yyyy');
              daysCount = Math.max(1, differenceInCalendarDays(e, s) + 1);
            } catch {
              // fallback
            }

            const isBooking = period.reason === 'BOOKING';
            const isPending = period.reason === 'PENDING_REQUEST' || Boolean(period.id?.startsWith('pending-'));
            const isLocked = isBooking || isPending;
            const isUnblocking = unblockingId === period.id;

            return (
              <div
                key={period.id || idx}
                role="listitem"
                className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 shadow-xs ${
                  isBooking
                    ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60'
                    : isPending
                    ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60'
                    : 'bg-surface-lowest dark:bg-surface-subtle border-border-subtle hover:border-brand-200'
                }`}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {isBooking ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                        <Lock className="w-3 h-3" />
                        Renter Booking
                      </span>
                    ) : isPending ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                        <Lock className="w-3 h-3" />
                        Pending Review
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                        {period.reasonLabel || 'Manual Block'}
                      </span>
                    )}

                    <span className="text-xs font-semibold text-text-muted">
                      ({daysCount} {daysCount === 1 ? 'day' : 'days'})
                    </span>

                    {!isLocked && (period.unitLabel || (period.unitsBlocked && period.unitsBlocked > 1)) && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-text-secondary">
                        {period.unitLabel ? period.unitLabel : `${period.unitsBlocked} cars`}
                      </span>
                    )}
                  </div>

                  <p className="text-xs font-extrabold text-text-primary">
                    {startFormatted} {startFormatted !== endFormatted ? `— ${endFormatted}` : ''}
                  </p>

                  {isBooking && (
                    <p className="text-xs text-text-muted">
                      Active confirmed booking. Date release managed via booking lifecycle.
                    </p>
                  )}
                  {isPending && (
                    <p className="text-xs text-text-muted">
                      Pending renter request. Approve or reject from Bookings.
                    </p>
                  )}
                </div>

                {/* Action button: Unblock for manual blocks, locked indicator for bookings/pending requests */}
                <div className="shrink-0">
                  {isLocked ? (
                    <div
                      className="p-2 text-text-muted"
                      title={
                        isPending
                          ? 'Pending renter request cannot be manually unblocked'
                          : 'Confirmed renter booking cannot be manually unblocked'
                      }
                      aria-label={isPending ? 'Locked: Pending booking request' : 'Locked: Renter reservation'}
                    >
                      <Lock className="w-4 h-4 text-text-muted" />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => period.id && onUnblock(period.id)}
                      disabled={!period.id || isUnblocking}
                      aria-label={`Unblock period from ${startFormatted} to ${endFormatted}`}
                      className="min-h-[44px] min-w-[44px] px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors flex items-center justify-center gap-1.5 border border-transparent hover:border-rose-200 dark:hover:border-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50"
                    >
                      {isUnblocking ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Unblock</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
