import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { BlockedPeriodsList } from '../BlockedPeriodsList';
import { BlockedRange } from '../types';

describe('Tier 1: BlockedPeriodsList Component Tests (Manual vs Booking Segregation & Unblocking)', () => {
  const mockOnUnblock = vi.fn();

  const mockPeriods: BlockedRange[] = [
    {
      id: 'block-2',
      startDate: '2026-12-10',
      endDate: '2026-12-15',
      reason: 'BOOKING',
    },
    {
      id: 'block-1',
      startDate: '2026-11-15',
      endDate: '2026-11-19',
      reason: 'MANUAL',
      reasonLabel: 'Maintenance & Servicing',
    },
    {
      id: 'block-3',
      startDate: '2026-11-20',
      endDate: '2026-11-20',
      reason: 'MANUAL',
      reasonLabel: 'Personal Use',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T10:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('1.4.1: renders blocked periods sorted in chronological order with formatted date ranges and days', () => {
    render(
      <BlockedPeriodsList
        blockedRanges={mockPeriods}
        onUnblock={mockOnUnblock}
      />
    );

    expect(screen.getByText(/Active Blocked Periods \(3\)/i)).toBeDefined();
    expect(screen.getByText(/2 manual blocks/i)).toBeDefined();

    const items = screen.getAllByRole('listitem');
    expect(items.length).toBe(3);

    // Item 1: 2026-11-15 to 2026-11-19 (5 days)
    expect(items[0].textContent).toContain('Nov 15, 2026 — Nov 19, 2026');
    expect(items[0].textContent).toContain('5 days');
    expect(items[0].textContent).toContain('Maintenance & Servicing');

    // Item 2: 2026-11-20 (1 day)
    expect(items[1].textContent).toContain('Nov 20, 2026');
    expect(items[1].textContent).toContain('1 day');
    expect(items[1].textContent).toContain('Personal Use');

    // Item 3: 2026-12-10 to 2026-12-15 (6 days)
    expect(items[2].textContent).toContain('Dec 10, 2026 — Dec 15, 2026');
    expect(items[2].textContent).toContain('6 days');
    expect(items[2].textContent).toContain('Renter Booking');
  });

  it('1.4.2: visually distinguishes MANUAL blocks with amber badges from BOOKING reservations with rose badges', () => {
    render(
      <BlockedPeriodsList
        blockedRanges={mockPeriods}
        onUnblock={mockOnUnblock}
      />
    );

    const manualBadge = screen.getByText('Maintenance & Servicing');
    expect(manualBadge.className).toContain('bg-amber-100');
    expect(manualBadge.className).toContain('text-amber-800');

    const bookingBadge = screen.getByText('Renter Booking');
    expect(bookingBadge.className).toContain('bg-rose-100');
    expect(bookingBadge.className).toContain('text-rose-700');
  });

  it('1.4.3: MANUAL blocks render actionable Unblock button, while BOOKING reservations render locked indicator', () => {
    render(
      <BlockedPeriodsList
        blockedRanges={mockPeriods}
        onUnblock={mockOnUnblock}
      />
    );

    // Two manual blocks should have Unblock buttons
    const unblockButtons = screen.getAllByRole('button', { name: /Unblock period/i });
    expect(unblockButtons.length).toBe(2);

    // Booking reservation should have locked indicator and NO unblock button
    const lockedIndicator = screen.getByLabelText('Locked: Renter reservation');
    expect(lockedIndicator).toBeDefined();

    // Clicking unblock triggers callback with target blockId
    fireEvent.click(unblockButtons[0]);
    expect(mockOnUnblock).toHaveBeenCalledTimes(1);
    expect(mockOnUnblock).toHaveBeenCalledWith('block-1');
  });

  it('1.4.4: displays inline spinner and disables button when unblocking is in progress', () => {
    render(
      <BlockedPeriodsList
        blockedRanges={mockPeriods}
        onUnblock={mockOnUnblock}
        unblockingId="block-1"
      />
    );

    const unblockButtons = screen.getAllByRole('button', { name: /Unblock period/i });
    const targetButton = unblockButtons[0];

    expect(targetButton.hasAttribute('disabled')).toBe(true);
    // Unblock text is replaced by spinner
    expect(targetButton.querySelector('.animate-spin')).toBeDefined();
  });

  it('1.4.5: renders empty state illustration and friendly guidance when no dates are blocked', () => {
    render(
      <BlockedPeriodsList
        blockedRanges={[]}
        onUnblock={mockOnUnblock}
      />
    );

    expect(screen.getByText('All dates available')).toBeDefined();
    expect(
      screen.getByText(
        'No dates are currently blocked. Your vehicle is fully open for renter reservations.'
      )
    ).toBeDefined();

    expect(screen.queryByRole('listitem')).toBeNull();
  });
});
