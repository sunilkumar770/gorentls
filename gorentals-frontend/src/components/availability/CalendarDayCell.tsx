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
  dayCapacity,
  onClick,
  onKeyDown,
  className = '',
}: CalendarDayCellProps) {
  const dayNumber = format(date, 'd');
  const formattedDate = format(date, 'MMMM d, yyyy');
  const isFleetMode = Boolean(dayCapacity && dayCapacity.totalUnits > 1);
  const lowStockThreshold = dayCapacity ? Math.ceil(dayCapacity.totalUnits * 0.3) : 0;

  // Build descriptive accessibility label
  let ariaLabel = formattedDate;
  if (isPast) {
    ariaLabel += ', Past date, Unavailable';
  } else if (isFleetMode && dayCapacity) {
    ariaLabel += `, ${dayCapacity.availableUnits} of ${dayCapacity.totalUnits} vehicles available`;
    if (dayCapacity.bookedUnits > 0) ariaLabel += `, ${dayCapacity.bookedUnits} booked`;
    if (dayCapacity.manualBlockedUnits > 0) ariaLabel += `, ${dayCapacity.manualBlockedUnits} maintenance blocked`;
    if (dayCapacity.pendingUnits > 0) ariaLabel += `, ${dayCapacity.pendingUnits} pending`;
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
  } else if (isFleetMode && dayCapacity) {
    if (dayCapacity.availableUnits <= 0) {
      stateClasses =
        'bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold cursor-pointer hover:bg-rose-100/70 rounded-xl';
    } else if (dayCapacity.availableUnits <= lowStockThreshold || dayCapacity.pendingUnits > 0) {
      stateClasses =
        'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-semibold hover:bg-amber-100/80 dark:hover:bg-amber-900/50 cursor-pointer rounded-xl';
    } else {
      stateClasses =
        'bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 font-semibold hover:border-brand-primary hover:bg-emerald-100/60 cursor-pointer rounded-xl';
    }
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

  // Disabled attribute if past or single-unit booking-locked (unless part of conflict inspection).
  // Multi-unit fleet days remain clickable even when 0/N Full so owners can inspect & assign plates.
  const isDisabled = isPast || (!isFleetMode && isBookingLocked && !isConflicted);

  const fleetSubTags: string[] = [];
  if (isFleetMode && dayCapacity) {
    if (dayCapacity.bookedUnits > 0) fleetSubTags.push(`${dayCapacity.bookedUnits}B`);
    if (dayCapacity.manualBlockedUnits > 0) fleetSubTags.push(`${dayCapacity.manualBlockedUnits}M`);
  }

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
      className={`relative w-full min-w-0 min-h-[44px] sm:min-w-[56px] sm:min-h-[56px] lg:min-w-[64px] lg:min-h-[64px] flex flex-col items-center justify-center p-1 text-xs sm:text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${stateClasses} ${className}`}
    >
      {/* Day Number */}
      <span className="leading-none">{dayNumber}</span>

      {/* Multi-Unit Capacity Fraction + Compact Activity Tag */}
      {isFleetMode && dayCapacity && !isPast && (
        <>
          <span
            className={`text-[10px] leading-none font-extrabold mt-0.5 tabular-nums ${
              isSelected || isInRange
                ? 'text-white/95'
                : dayCapacity.availableUnits <= 0
                ? 'text-rose-700 dark:text-rose-300'
                : dayCapacity.availableUnits <= lowStockThreshold || dayCapacity.pendingUnits > 0
                ? 'text-amber-800 dark:text-amber-200'
                : 'text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {dayCapacity.availableUnits}/{dayCapacity.totalUnits}
          </span>
          {fleetSubTags.length > 0 && (
            <span
              className={`text-[9px] leading-none mt-0.5 tabular-nums ${
                isSelected || isInRange ? 'text-white/80' : 'opacity-75'
              }`}
            >
              {fleetSubTags.join(' · ')}
            </span>
          )}
        </>
      )}

      {/* Today Dot Indicator */}
      {isToday && !isSelected && !isInRange && !isConflicted && !isFleetMode && (
        <span
          className="w-1.5 h-1.5 rounded-full bg-brand-primary mt-1"
          aria-hidden="true"
        />
      )}

      {/* Booking Locked Icon */}
      {isBookingLocked && !isConflicted && !isFleetMode && (
        <Lock
          className="w-3 h-3 text-rose-600 dark:text-rose-400 absolute top-1.5 right-1.5"
          aria-hidden="true"
        />
      )}

      {/* Pending Review Clock Icon */}
      {isPendingReview && !isBookingLocked && !isConflicted && !isSelected && !isInRange && !isFleetMode && (
        <Clock
          className="w-3 h-3 text-amber-600 dark:text-amber-400 absolute top-1.5 right-1.5"
          aria-hidden="true"
        />
      )}

      {/* Manually Blocked Minus Icon */}
      {isManuallyBlocked && !isPendingReview && !isConflicted && !isSelected && !isInRange && !isFleetMode && (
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
