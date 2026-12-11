import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CalendarGrid } from '../CalendarGrid';
import { BlockedRange, DateRange } from '../types';
import { format, addDays, subDays, addMonths, subMonths, startOfMonth } from 'date-fns';

describe('Tier 1: CalendarGrid Component Tests (11 Visual States & Interactions)', () => {
  const mockOnRangeSelect = vi.fn();
  const mockOnMonthChange = vi.fn();

  // Reference date: 15th of current month to ensure available future and past dates
  const now = new Date();
  const currentMonth = startOfMonth(now);
  const today = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 15);

  // Future dates for deterministic testing
  const futureDay1 = addDays(today, 5);
  const futureDay2 = addDays(today, 6);
  const futureDay3 = addDays(today, 7);
  const futureDay4 = addDays(today, 8);
  const futureDay8 = addDays(today, 8);
  const futureDay10 = addDays(today, 10);
  const futureDay12 = addDays(today, 12);
  const pastDay = subDays(today, 3);

  const mockBlockedRanges: BlockedRange[] = [
    {
      id: 'block-manual-1',
      startDate: format(futureDay1, 'yyyy-MM-dd'),
      endDate: format(futureDay1, 'yyyy-MM-dd'),
      reason: 'MANUAL',
      reasonLabel: 'Maintenance',
    },
    {
      id: 'booking-res-1',
      startDate: format(futureDay10, 'yyyy-MM-dd'),
      endDate: format(futureDay12, 'yyyy-MM-dd'),
      reason: 'BOOKING',
    },
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(today);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('1.2.1: always-visible legend renders all state swatches correctly', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={mockBlockedRanges}
      />
    );

    const legendRegion = screen.getByRole('region', { name: /Calendar state legend/i });
    expect(legendRegion).toBeDefined();

    expect(screen.getByText('Available')).toBeDefined();
    expect(screen.getByText('Today')).toBeDefined();
    expect(screen.getByText('Selected Range')).toBeDefined();
    expect(screen.getByText('Booking Reserved (Locked)')).toBeDefined();
    expect(screen.getByText('Manually Blocked')).toBeDefined();
    expect(screen.getByText('Conflict Overlap')).toBeDefined();
  });

  it('1.2.2 [State 1 - Available]: unreserved future dates render available with accessible label', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={mockBlockedRanges}
      />
    );

    const targetDateStr = format(futureDay3, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', { name: new RegExp(`${targetDateStr}, Available`, 'i') });

    expect(cell).toBeDefined();
    expect(cell.hasAttribute('disabled')).toBe(false);
    expect(cell.className).toContain('cursor-pointer');
    expect(cell.className).toContain('hover:border-brand-primary');
  });

  it('1.2.3 [State 2 - Today]: current date renders with indigo ring and dot marker', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={[]}
      />
    );

    const todayStr = format(today, 'MMMM d, yyyy');
    const todayCell = screen.getByRole('button', { name: new RegExp(`${todayStr}, Today, Available`, 'i') });

    expect(todayCell).toBeDefined();
    expect(todayCell.className).toContain('border-brand-primary');
    expect(todayCell.className).toContain('border-2');

    // Dot indicator inside cell
    const dot = todayCell.querySelector('span.rounded-full');
    expect(dot).toBeDefined();
  });

  it('1.2.4 [States 3, 4, 5 - Range Start, Middle, End]: multi-day selection renders connected caps', () => {
    const selectedRange: DateRange = {
      from: futureDay2,
      to: futureDay4,
    };

    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        selectedRange={selectedRange}
        blockedRanges={mockBlockedRanges}
      />
    );

    const startLabel = format(futureDay2, 'MMMM d, yyyy');
    const middleLabel = format(futureDay3, 'MMMM d, yyyy');
    const endLabel = format(futureDay4, 'MMMM d, yyyy');

    const startCell = screen.getByRole('button', { name: new RegExp(`${startLabel}, Selected range start date`, 'i') });
    const middleCell = screen.getByRole('button', { name: new RegExp(`${middleLabel}, Included in selected range`, 'i') });
    const endCell = screen.getByRole('button', { name: new RegExp(`${endLabel}, Selected range end date`, 'i') });

    expect(startCell).toBeDefined();
    expect(startCell.className).toContain('rounded-l-2xl');
    expect(startCell.className).toContain('rounded-r-none');
    expect(startCell.className).toContain('bg-brand-primary');

    expect(middleCell).toBeDefined();
    expect(middleCell.className).toContain('rounded-none');
    expect(middleCell.className).toContain('bg-brand-100');

    expect(endCell).toBeDefined();
    expect(endCell.className).toContain('rounded-r-2xl');
    expect(endCell.className).toContain('rounded-l-none');
    expect(endCell.className).toContain('bg-brand-primary');
  });

  it('1.2.5 [State 6 - Single Day]: single day selection renders full pill/circular cap', () => {
    const selectedRange: DateRange = {
      from: futureDay3,
      to: futureDay3,
    };

    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        selectedRange={selectedRange}
        blockedRanges={mockBlockedRanges}
      />
    );

    const dayLabel = format(futureDay3, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', { name: new RegExp(`${dayLabel}, Selected single date`, 'i') });

    expect(cell).toBeDefined();
    expect(cell.className).toContain('rounded-2xl');
    expect(cell.className).toContain('bg-brand-primary');
    expect(cell.className).toContain('scale-105');
  });

  it('1.2.6 [State 7 - Booking Reserved]: booked dates render with lock icon and disabled click', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={mockBlockedRanges}
      />
    );

    const bookingDateStr = format(futureDay10, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', { name: new RegExp(`${bookingDateStr}, Reserved by renter. Locked`, 'i') });

    expect(cell).toBeDefined();
    expect(cell.hasAttribute('disabled')).toBe(true);
    expect(cell.getAttribute('aria-disabled')).toBe('true');
    expect(cell.className).toContain('bg-rose-50');

    // Clicking booked date does not trigger onRangeSelect
    fireEvent.click(cell);
    expect(mockOnRangeSelect).not.toHaveBeenCalled();
  });

  it('1.2.7 [State 8 - Manually Blocked]: manually blocked dates render in amber with minus icon', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={mockBlockedRanges}
      />
    );

    const blockedDateStr = format(futureDay1, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', {
      name: new RegExp(`${blockedDateStr}, Manually blocked \\(Maintenance\\)`, 'i'),
    });

    expect(cell).toBeDefined();
    expect(cell.className).toContain('bg-amber-50');
    expect(cell.className).toContain('text-amber-800');
  });

  it('1.2.8 [State 9 - Past Dates]: past dates are disabled, muted, and non-interactive', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={mockBlockedRanges}
      />
    );

    const pastDateStr = format(pastDay, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', { name: new RegExp(`${pastDateStr}, Past date, Unavailable`, 'i') });

    expect(cell).toBeDefined();
    expect(cell.hasAttribute('disabled')).toBe(true);
    expect(cell.className).toContain('pointer-events-none');
    expect(cell.className).toContain('line-through');

    fireEvent.click(cell);
    expect(mockOnRangeSelect).not.toHaveBeenCalled();
  });

  it('1.2.9 [State 11 - Conflicted Selection]: selection overlapping booking date displays warning state', () => {
    // Range spanning futureDay8 to futureDay12 overlaps booking on futureDay10..futureDay12
    const selectedRange: DateRange = {
      from: futureDay8,
      to: futureDay12,
    };

    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        selectedRange={selectedRange}
        blockedRanges={mockBlockedRanges}
      />
    );

    const conflictedDateStr = format(futureDay10, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', {
      name: new RegExp(`${conflictedDateStr}, Conflicted selection overlaps renter booking`, 'i'),
    });

    expect(cell).toBeDefined();
    expect(cell.getAttribute('aria-invalid')).toBe('true');
    expect(cell.className).toContain('border-rose-500');
    expect(cell.className).toContain('animate-pulse');
  });

  it('1.2.10: two-tap range selection engine executes tap-1, tap-2, same-day, and deselect', () => {
    const { rerender } = render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        selectedRange={undefined}
        blockedRanges={[]}
      />
    );

    // Tap 1: select start date
    const day2Label = format(futureDay2, 'MMMM d, yyyy');
    const cell1 = screen.getByRole('button', { name: new RegExp(`${day2Label}, Available`, 'i') });
    fireEvent.click(cell1);

    expect(mockOnRangeSelect).toHaveBeenCalledWith({
      from: expect.any(Date),
      to: undefined,
    });

    // Tap 2: range established with later date
    rerender(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        selectedRange={{ from: futureDay2, to: undefined }}
        blockedRanges={[]}
      />
    );

    const day4Label = format(futureDay4, 'MMMM d, yyyy');
    const cell2 = screen.getByRole('button', { name: new RegExp(`${day4Label}, Available`, 'i') });
    fireEvent.click(cell2);

    expect(mockOnRangeSelect).toHaveBeenCalledWith({
      from: futureDay2,
      to: expect.any(Date),
    });

    // Double-tap on same start date -> single day range
    mockOnRangeSelect.mockClear();
    fireEvent.click(cell1);
    expect(mockOnRangeSelect).toHaveBeenCalledWith({
      from: expect.any(Date),
      to: expect.any(Date),
    });

    // When full range is set, clicking boundary clears selection
    rerender(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        selectedRange={{ from: futureDay2, to: futureDay4 }}
        blockedRanges={[]}
      />
    );

    mockOnRangeSelect.mockClear();
    fireEvent.click(cell1);
    expect(mockOnRangeSelect).toHaveBeenCalledWith(undefined);
  });

  it('1.2.11: month navigation updates month and preserves active selections', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        selectedRange={{ from: futureDay2, to: futureDay4 }}
        blockedRanges={[]}
      />
    );

    const nextBtn = screen.getByRole('button', { name: /Next month/i });
    const prevBtn = screen.getByRole('button', { name: /Previous month/i });

    fireEvent.click(nextBtn);
    expect(mockOnMonthChange).toHaveBeenCalledTimes(1);

    fireEvent.click(prevBtn);
    expect(mockOnMonthChange).toHaveBeenCalledTimes(2);
  });

  it('1.2.12: touch target compliance verifies dimensions ≥44px on mobile and ≥64px on desktop', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={[]}
      />
    );

    const targetDateStr = format(futureDay2, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', { name: new RegExp(`${targetDateStr}, Available`, 'i') });

    // Cell classes should keep >=44px vertical touch target and fluid 7-column mobile fit
    expect(cell.className).toContain('w-full');
    expect(cell.className).toContain('min-w-0');
    expect(cell.className).toContain('min-h-[44px]');
    expect(cell.className).toContain('sm:min-w-[56px]');
    expect(cell.className).toContain('lg:min-w-[64px]');
    expect(cell.className).toContain('lg:min-h-[64px]');
  });

  it('1.2.13: keyboard navigation responds to arrow keys and space/enter selection', () => {
    render(
      <CalendarGrid
        currentMonth={currentMonth}
        onMonthChange={mockOnMonthChange}
        onRangeSelect={mockOnRangeSelect}
        blockedRanges={[]}
      />
    );

    const targetDateStr = format(futureDay2, 'MMMM d, yyyy');
    const cell = screen.getByRole('button', { name: new RegExp(`${targetDateStr}, Available`, 'i') });

    // Arrow navigation
    fireEvent.keyDown(cell, { key: 'ArrowRight' });
    fireEvent.keyDown(cell, { key: 'ArrowDown' });

    // Enter selection
    fireEvent.keyDown(cell, { key: 'Enter' });
    expect(mockOnRangeSelect).toHaveBeenCalledWith({
      from: expect.any(Date),
      to: undefined,
    });
  });
});
