'use client';

import React, { useMemo, useCallback } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  addMonths,
  subMonths,
  isSameMonth,
  isSameDay,
  isBefore,
  isAfter,
  startOfDay,
  addDays,
  subDays,
  parseISO,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CalendarGridProps, DateVisualState } from './types';
import { CalendarDayCell } from './CalendarDayCell';
import { CalendarLegend } from './CalendarLegend';
import { getTodayIST } from '@/utils/dateIST';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isDateInRange(date: Date, startStr: string, endStr: string): boolean {
  try {
    const start = startOfDay(parseISO(startStr));
    const end = startOfDay(parseISO(endStr));
    const target = startOfDay(date);
    return (
      (isAfter(target, start) || isSameDay(target, start)) &&
      (isBefore(target, end) || isSameDay(target, end))
    );
  } catch {
    return false;
  }
}

export function CalendarGrid({
  selectedRange,
  onRangeSelect,
  blockedRanges,
  dailyCapacity,
  fleetTotalUnits = 1,
  currentMonth,
  onMonthChange,
  className = '',
}: CalendarGridProps) {
  const today = useMemo(() => startOfDay(parseISO(getTodayIST())), []);

  // Month navigation handlers
  const handlePrevMonth = () => {
    onMonthChange(subMonths(currentMonth, 1));
  };

  const handleNextMonth = () => {
    onMonthChange(addMonths(currentMonth, 1));
  };

  const handleJumpToToday = () => {
    onMonthChange(today);
  };

  // Generate grid calendar days (including leading/trailing padding days)
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);

    return eachDayOfInterval({ start: startDate, end: endDate });
  }, [currentMonth]);

  // Handle 2-tap date selection engine
  const handleDayClick = useCallback(
    (date: Date) => {
      const target = startOfDay(date);

      // Do nothing on past dates
      if (isBefore(target, today)) {
        return;
      }

      // In single-unit mode, do nothing if the day is booked/unavailable.
      // In multi-unit fleet mode (totalUnits > 1), allow clicking Red (0/10 Full) days
      // so owners can inspect active bookings and assign vehicle plates in ActionPanel.
      const dayKey = format(target, 'yyyy-MM-dd');
      const dayCap = dailyCapacity?.[dayKey];
      const isMultiUnitDay = Boolean(dayCap && dayCap.totalUnits > 1) || (fleetTotalUnits ?? 1) > 1;
      const isBookingReserved = !isMultiUnitDay
        ? blockedRanges.some(
            (b) => b.reason === 'BOOKING' && isDateInRange(target, b.startDate, b.endDate)
          )
        : false;
      if (isBookingReserved) {
        return;
      }

      // No range currently selected: tap 1
      if (!selectedRange || !selectedRange.from) {
        onRangeSelect({ from: target, to: undefined });
        return;
      }

      const { from, to } = selectedRange;

      // Case 1: Only 'from' is set (pending second tap)
      if (from && !to) {
        // Double tap on same date: single day range
        if (isSameDay(target, from)) {
          onRangeSelect({ from: target, to: target });
          return;
        }

        // Tapped date is after 'from': range established
        if (isAfter(target, from)) {
          onRangeSelect({ from, to: target });
          return;
        }

        // Tapped date is before 'from': reset 'from' to new date
        onRangeSelect({ from: target, to: undefined });
        return;
      }

      // Case 2: Full range is already set (from and to)
      if (from && to) {
        // Double-tap deselect: if user clicks an active boundary or same single day, clear
        if (isSameDay(target, from) || isSameDay(target, to)) {
          onRangeSelect(undefined);
          return;
        }

        // Otherwise, start a fresh range with the new date
        onRangeSelect({ from: target, to: undefined });
      }
    },
    [selectedRange, onRangeSelect, today, blockedRanges, dailyCapacity, fleetTotalUnits]
  );

  // Keyboard navigation across grid
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, date: Date) => {
      let nextDate: Date | null = null;

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          nextDate = subDays(date, 1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          nextDate = addDays(date, 1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          nextDate = subDays(date, 7);
          break;
        case 'ArrowDown':
          e.preventDefault();
          nextDate = addDays(date, 7);
          break;
        case 'PageUp':
          e.preventDefault();
          nextDate = subMonths(date, 1);
          break;
        case 'PageDown':
          e.preventDefault();
          nextDate = addMonths(date, 1);
          break;
        case 'Home':
          e.preventDefault();
          nextDate = startOfMonth(date);
          break;
        case 'End':
          e.preventDefault();
          nextDate = endOfMonth(date);
          break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          handleDayClick(date);
          return;
        default:
          return;
      }

      if (nextDate) {
        if (!isSameMonth(nextDate, currentMonth)) {
          onMonthChange(nextDate);
        }
      }
    },
    [currentMonth, onMonthChange, handleDayClick]
  );

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Month Navigation & Controls */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <h3 className="text-base sm:text-lg font-extrabold text-text-primary">
            {format(currentMonth, 'MMMM yyyy')}
          </h3>
          {!isSameMonth(currentMonth, today) && (
            <button
              type="button"
              onClick={handleJumpToToday}
              className="text-xs font-bold text-brand-primary hover:underline px-2.5 py-1 rounded-md min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              Today
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label="Previous month"
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle hover:border-brand-primary text-text-primary flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={handleNextMonth}
            aria-label="Next month"
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle hover:border-brand-primary text-text-primary flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Weekday Header */}
      <div
        role="row"
        className="grid grid-cols-7 gap-1 text-center py-1.5 border-b border-border-subtle text-xs font-bold text-text-secondary uppercase tracking-wider"
      >
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} role="columnheader" className="py-1">
            {weekday}
          </div>
        ))}
      </div>

      {/* Days Grid */}
      <div
        role="grid"
        aria-label={`Availability calendar for ${format(currentMonth, 'MMMM yyyy')}`}
        className="grid grid-cols-7 gap-1 sm:gap-1.5"
      >
        {calendarDays.map((day) => {
          const isCurrentMonthDay = isSameMonth(day, currentMonth);
          const isPast = isBefore(startOfDay(day), today);
          const isTodayDate = isSameDay(day, today);

          const dayKey = format(day, 'yyyy-MM-dd');
          const dayCap = dailyCapacity?.[dayKey];
          const isFleetMulti = Boolean(dayCap && dayCap.totalUnits > 1);

          // Find if this date is part of any block
          const bookingBlock = blockedRanges.find(
            (b) => b.reason === 'BOOKING' && isDateInRange(day, b.startDate, b.endDate)
          );
          const manualBlock = blockedRanges.find(
            (b) => b.reason === 'MANUAL' && isDateInRange(day, b.startDate, b.endDate)
          );
          const pendingBlock = blockedRanges.find(
            (b) => b.reason === 'PENDING_REQUEST' && isDateInRange(day, b.startDate, b.endDate)
          );

          const isBookingLocked = isFleetMulti
            ? (dayCap?.availableUnits ?? 0) <= 0
            : Boolean(bookingBlock);
          const isManuallyBlocked = isFleetMulti
            ? (dayCap?.manualBlockedUnits ?? 0) > 0
            : Boolean(manualBlock);
          const isPendingReview = isFleetMulti
            ? (dayCap?.pendingUnits ?? 0) > 0
            : Boolean(pendingBlock);

          // Determine selection state
          let isSingleSelected = false;
          let isRangeStart = false;
          let isRangeEnd = false;
          let isInRange = false;

          if (selectedRange?.from) {
            const from = startOfDay(selectedRange.from);
            const to = selectedRange.to ? startOfDay(selectedRange.to) : undefined;
            const target = startOfDay(day);

            if (!to || isSameDay(from, to)) {
              isSingleSelected = isSameDay(target, from);
            } else {
              isRangeStart = isSameDay(target, from);
              isRangeEnd = isSameDay(target, to);
              isInRange = isAfter(target, from) && isBefore(target, to);
            }
          }

          const isSelectedAny = isSingleSelected || isRangeStart || isRangeEnd || isInRange;

          // Conflict detection: selection overlaps zero-capacity or booking reservation
          const isConflicted = isSelectedAny && isBookingLocked;

          // Compute visual state
          let visualState: DateVisualState = 'available';
          if (isPast) {
            visualState = 'past';
          } else if (isConflicted) {
            visualState = 'conflicted';
          } else if (isSingleSelected) {
            visualState = 'selected_single';
          } else if (isRangeStart) {
            visualState = 'selected_start';
          } else if (isRangeEnd) {
            visualState = 'selected_end';
          } else if (isInRange) {
            visualState = 'selected_middle';
          } else if (isBookingLocked) {
            visualState = 'booking_reserved';
          } else if (isPendingReview) {
            visualState = 'pending_review';
          } else if (isManuallyBlocked) {
            visualState = isTodayDate ? 'today_blocked' : 'manually_blocked';
          } else if (isTodayDate) {
            visualState = 'today_available';
          }

          // Outside current month visual dimming
          const outsideMonthClass = !isCurrentMonthDay ? 'opacity-30' : '';

          return (
            <div key={day.toISOString()} role="gridcell" className="flex items-center justify-center">
              <CalendarDayCell
                date={day}
                visualState={visualState}
                isSelected={isSelectedAny}
                isInRange={isInRange}
                isRangeStart={isRangeStart}
                isRangeEnd={isRangeEnd}
                isSingleSelected={isSingleSelected}
                isToday={isTodayDate}
                isPast={isPast}
                isBookingLocked={isBookingLocked}
                isManuallyBlocked={isManuallyBlocked}
                isPendingReview={isPendingReview}
                isConflicted={isConflicted}
                dayCapacity={dayCap}
                blockedReason={manualBlock?.reasonLabel || manualBlock?.reason || (isPendingReview ? 'Pending Review' : undefined)}
                onClick={() => handleDayClick(day)}
                onKeyDown={(e) => handleKeyDown(e, day)}
                className={outsideMonthClass}
              />
            </div>
          );
        })}
      </div>

      {/* Always-visible Legend */}
      <div className="pt-2">
        <CalendarLegend isMultiUnit={fleetTotalUnits > 1} />
      </div>
    </div>
  );
}
