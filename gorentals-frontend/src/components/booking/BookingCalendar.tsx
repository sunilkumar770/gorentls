'use client';

import React, { useMemo } from 'react';
import { DayPicker, DateRange } from 'react-day-picker';
import { parseISO, isWithinInterval, startOfDay } from 'date-fns';
import { getNextBlockedDateAfter, UnavailableRange } from '@gorentals/booking-core';
import { BlockedRange } from '@/types';
import { getTodayIST } from '@/utils/dateIST';
import { Info } from 'lucide-react';

interface BookingCalendarProps {
  selected?: DateRange;
  selectedRange?: DateRange; // Backwards-compatible alias
  onSelect: (range: DateRange | undefined) => void;
  unavailableRanges?: UnavailableRange[];
  blockedRanges?: BlockedRange[]; // Backwards-compatible alias
  numberOfMonths?: 1 | 2;
  disabled?: boolean;
  lowStockCount?: number | null;
}

/**
 * Normalizes BlockedRange or UnavailableRange into standard UnavailableRange[]
 */
function normalizeRanges(
  unavailableRanges?: UnavailableRange[],
  blockedRanges?: BlockedRange[]
): UnavailableRange[] {
  if (unavailableRanges && unavailableRanges.length > 0) {
    return unavailableRanges;
  }
  if (blockedRanges && blockedRanges.length > 0) {
    return blockedRanges.map(r => ({
      start_date: r.startDate,
      end_date: r.endDate,
      reason: r.reason === 'BOOKING' ? 'BOOKED' : 'OWNER_BLOCKED',
    }));
  }
  return [];
}

/**
 * Production-Grade Accessible Dual-Month Calendar (react-day-picker v9)
 *
 * Architecture:
 * - 2-layer cell structure: outer flex container hosts continuous #e2dfff range pills
 * - Inner 44px x 44px circular button at z-10 preserves crisp brand disc without clipping
 * - Dynamic barrier capping: once startDate is picked, dates past the next blocked barrier are locked
 */
export function BookingCalendar({
  selected,
  selectedRange,
  onSelect,
  unavailableRanges,
  blockedRanges,
  numberOfMonths = 2,
  disabled = false,
  lowStockCount = null,
}: BookingCalendarProps) {
  const activeSelected = selected || selectedRange;
  const activeRanges = useMemo(
    () => normalizeRanges(unavailableRanges, blockedRanges),
    [unavailableRanges, blockedRanges]
  );

  const disabledMatchers = useMemo(() => {
    const todayIST = parseISO(getTodayIST());
    const matchers: Array<any> = [
      { before: todayIST },
      ...activeRanges.map(r => ({
        from: parseISO(r.start_date),
        to: parseISO(r.end_date),
      })),
    ];

    // If startDate is chosen but endDate isn't, cap selection at the earliest blocked date barrier
    if (activeSelected?.from && !activeSelected?.to) {
      const barrier = getNextBlockedDateAfter(activeSelected.from, activeRanges);
      if (barrier) {
        matchers.push({ after: barrier });
      }
    }

    if (disabled) {
      matchers.push({ after: new Date(1970, 0, 1) });
    }

    return matchers;
  }, [activeRanges, activeSelected, disabled]);

  const hasCompleteRange = Boolean(activeSelected?.from && activeSelected?.to);

  // Range validation guard against bridging across blocked dates
  const handleSelect = (range: DateRange | undefined) => {
    if (!range?.from || !range?.to) {
      onSelect(range);
      return;
    }

    const hasConflict = activeRanges.some(blocked => {
      const bStart = startOfDay(parseISO(blocked.start_date));
      const bEnd = startOfDay(parseISO(blocked.end_date));
      return (
        isWithinInterval(bStart, { start: range.from!, end: range.to! }) ||
        isWithinInterval(bEnd, { start: range.from!, end: range.to! }) ||
        isWithinInterval(range.from!, { start: bStart, end: bEnd })
      );
    });

    if (hasConflict) {
      // Re-anchor to clicked start date
      onSelect({ from: range.from, to: undefined });
      return;
    }

    onSelect(range);
  };

  return (
    <div className="booking-calendar-wrapper w-full max-w-2xl mx-auto space-y-4">
      {/* Legend */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 py-2 px-3 bg-surface-subtle/80 rounded-xl border border-border-subtle text-[11px] font-semibold text-text-secondary">
        <div className="flex items-center gap-1.5">
          <div className="w-2.5 h-2.5 rounded-full bg-white border border-slate-300" />
          <span>Available</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2.5 h-2.5 rounded-full bg-slate-400" />
          <span>Booked</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
          <span>Blocked</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2.5 h-2.5 rounded-full bg-brand-600" />
          <span>Selected</span>
        </div>
      </div>

      {/* Calendar Card */}
      <div className="p-2.5 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border border-border-subtle shadow-sm overflow-hidden flex justify-center">
        <DayPicker
          mode="range"
          numberOfMonths={numberOfMonths}
          selected={activeSelected}
          onSelect={handleSelect}
          disabled={disabledMatchers}
          excludeDisabled
          classNames={{
            months: 'w-full grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8',
            month: 'w-full space-y-3',
            month_caption: 'flex items-center justify-between h-11 px-1',
            caption_label: 'text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight',
            weekdays: 'grid grid-cols-7',
            weekday: 'h-8 text-[11px] font-semibold text-slate-500 uppercase tracking-wider text-center',
            week: 'grid grid-cols-7 mt-1',
            // Outer cell layer (continuous range connector)
            day: 'relative flex items-center justify-center h-11 w-full p-0',
            range_start: hasCompleteRange
              ? 'before:absolute before:inset-y-0 before:right-0 before:w-1/2 before:bg-[#e2dfff] dark:before:bg-brand-900/40'
              : '',
            range_end: hasCompleteRange
              ? 'before:absolute before:inset-y-0 before:left-0 before:w-1/2 before:bg-[#e2dfff] dark:before:bg-brand-900/40'
              : '',
            range_middle: 'bg-[#e2dfff] dark:bg-brand-900/40',
            // Inner button layer (44px touch target)
            day_button:
              'relative z-10 flex w-full max-w-[44px] h-11 min-h-[44px] items-center justify-center rounded-full text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#3525cd] transition-colors cursor-pointer',
            selected: '[&>button]:bg-[#3525cd] [&>button]:text-white [&>button]:font-bold [&>button]:shadow-sm',
            disabled: '[&>button]:text-slate-400 dark:[&>button]:text-slate-600 [&>button]:line-through [&>button]:cursor-not-allowed [&>button]:hover:bg-transparent',
          }}
        />
      </div>

      {typeof lowStockCount === 'number' && lowStockCount > 0 && lowStockCount <= 3 && (
        <div className="flex items-center gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-900 dark:text-amber-200 text-xs font-semibold">
          <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
          <span>
            Only {lowStockCount} {lowStockCount === 1 ? 'vehicle' : 'vehicles'} left in this fleet — reserve now to lock availability.
          </span>
        </div>
      )}

      {activeSelected?.from && !activeSelected?.to && (
        <div className="flex items-center gap-2 p-3 bg-brand-50 border border-brand-200 rounded-xl text-brand-900 text-xs font-medium">
          <Info className="w-4 h-4 text-brand-600 flex-shrink-0" />
          <span>Select your intended drop-off date to calculate dynamic rates</span>
        </div>
      )}
    </div>
  );
}

export default BookingCalendar;
