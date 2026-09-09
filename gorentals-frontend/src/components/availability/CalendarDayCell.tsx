'use client';

import React from 'react';
import { format } from 'date-fns';
import { Lock, Minus, AlertTriangle, Clock } from 'lucide-react';
import { CalendarDayCellProps } from './types';

export function CalendarDayCell({
  date,
  visualState,
  isSelected,
  isInRange,
  isRangeStart,
  isRangeEnd,
  isSingleSelected,
  isToday,
  isPast,
  isBookingLocked,
  isManuallyBlocked,
  isConflicted,
  isPendingReview,
  blockedReason,
  onClick,
  onKeyDown,
  className = '',
}: CalendarDayCellProps) {
  const dayNumber = format(date, 'd');
  const formattedDate = format(date, 'MMMM d, yyyy');

  // Build descriptive accessibility label
  let ariaLabel = formattedDate;
  if (isPast) {
    ariaLabel += ', Past date, Unavailable';
  } else if (isConflicted) {
    ariaLabel += ', Conflicted selection overlaps renter booking';
  } else if (isBookingLocked) {
    ariaLabel += ', Reserved by renter. Locked';
  } else if (isPendingReview) {
    ariaLabel += ', Pending owner review, Awaiting decision';
  } else if (isManuallyBlocked) {
    ariaLabel += `, Manually blocked${blockedReason ? ` (${blockedReason})` : ''}`;
  } else if (isSingleSelected) {
    ariaLabel += ', Selected single date';
  } else if (isRangeStart) {
    ariaLabel += ', Selected range start date';
  } else if (isRangeEnd) {
    ariaLabel += ', Selected range end date';
  } else if (isInRange) {
    ariaLabel += ', Included in selected range';
  } else if (isToday) {
    ariaLabel += ', Today, Available';
  } else {
    ariaLabel += ', Available';
  }

  // Visual classes based on the states
  let stateClasses = '';

  if (isPast) {
    stateClasses =
      'bg-surface-subtle/30 dark:bg-slate-900/30 text-text-muted/40 border border-transparent opacity-40 line-through cursor-not-allowed pointer-events-none rounded-xl';
  } else if (isConflicted) {
    stateClasses =
      'bg-rose-500/20 dark:bg-rose-950/60 border-2 border-rose-500 text-rose-800 dark:text-rose-200 font-black ring-2 ring-rose-400/40 z-20 animate-pulse rounded-xl';
  } else if (isSingleSelected) {
    stateClasses =
      'bg-brand-primary text-white font-extrabold rounded-2xl shadow-md ring-2 ring-brand-primary/40 scale-105 z-10 transition-transform';
  } else if (isRangeStart) {
    stateClasses =
      'bg-brand-primary text-white font-extrabold rounded-l-2xl rounded-r-none shadow-md z-10 ring-1 ring-brand-primary/30';
  } else if (isRangeEnd) {
    stateClasses =
      'bg-brand-primary text-white font-extrabold rounded-r-2xl rounded-l-none shadow-md z-10 ring-1 ring-brand-primary/30';
  } else if (isInRange) {
    stateClasses =
      'bg-brand-100 dark:bg-brand-950/70 text-brand-900 dark:text-brand-100 font-bold rounded-none border-y border-brand-200/80 dark:border-brand-800/80';
  } else if (isBookingLocked) {
    stateClasses =
      'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 font-semibold cursor-not-allowed rounded-xl';
  } else if (visualState === 'pending_review' || isPendingReview) {
    stateClasses =
      'bg-amber-50 dark:bg-amber-950/40 border-2 border-dashed border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 font-semibold cursor-pointer hover:bg-amber-100/80 dark:hover:bg-amber-900/60 rounded-xl';
  } else if (isManuallyBlocked) {
    stateClasses =
      'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-semibold hover:bg-amber-100/80 dark:hover:bg-amber-900/60 cursor-pointer rounded-xl';
  } else if (isToday) {
    stateClasses =
      'bg-surface-lowest dark:bg-surface-subtle border-2 border-brand-primary text-brand-primary font-bold shadow-xs hover:bg-brand-50/50 dark:hover:bg-brand-950/30 cursor-pointer rounded-xl';
  } else {
    // Available
    stateClasses =
      'bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/80 text-text-primary hover:border-brand-primary hover:bg-brand-50/40 dark:hover:bg-slate-800/80 cursor-pointer rounded-xl';
  }

  // Disabled attribute if past or booking locked (unless part of conflict inspection)
  const isDisabled = isPast || (isBookingLocked && !isConflicted);

  return (
    <button
      type="button"
      onClick={onClick}
      onKeyDown={onKeyDown}
      disabled={isDisabled}
      aria-label={ariaLabel}
      aria-disabled={isDisabled}
      aria-selected={isSelected || isInRange}
      aria-invalid={isConflicted}
      className={`relative min-w-[44px] min-h-[44px] sm:min-w-[56px] sm:min-h-[56px] lg:min-w-[64px] lg:min-h-[64px] flex flex-col items-center justify-center p-1 text-xs sm:text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${stateClasses} ${className}`}
    >
      {/* Day Number */}
      <span className="leading-none">{dayNumber}</span>

      {/* Today Dot Indicator */}
      {isToday && !isSelected && !isInRange && !isConflicted && (
        <span
          className="w-1.5 h-1.5 rounded-full bg-brand-primary mt-1"
          aria-hidden="true"
        />
      )}

      {/* Booking Locked Icon */}
      {isBookingLocked && !isConflicted && (
        <Lock
          className="w-3 h-3 text-rose-600 dark:text-rose-400 absolute top-1.5 right-1.5"
          aria-hidden="true"
        />
      )}

      {/* Pending Review Clock Icon */}
      {isPendingReview && !isBookingLocked && !isConflicted && !isSelected && !isInRange && (
        <Clock
          className="w-3 h-3 text-amber-600 dark:text-amber-400 absolute top-1.5 right-1.5"
          aria-hidden="true"
        />
      )}

      {/* Manually Blocked Minus Icon */}
      {isManuallyBlocked && !isPendingReview && !isConflicted && !isSelected && !isInRange && (
        <Minus
          className="w-3 h-3 text-amber-600 dark:text-amber-400 absolute top-1.5 right-1.5"
          aria-hidden="true"
        />
      )}

      {/* Conflict Overlap Warning Icon */}
      {isConflicted && (
        <AlertTriangle
          className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 absolute top-1.5 right-1.5"
          aria-hidden="true"
        />
      )}
    </button>
  );
}
