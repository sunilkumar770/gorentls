import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AvailabilityManager } from '@/components/availability/AvailabilityManager';
import { getAvailability, blockDates, unblockDates } from '@/services/availability';
import { toast } from 'react-hot-toast';
import { ListingSummary } from '@/components/availability/types';
import { format, addDays } from 'date-fns';

vi.mock('@/services/availability', () => ({
  getAvailability: vi.fn(),
  blockDates: vi.fn(),
  unblockDates: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('Tier 4: Real-World Workflows — Availability Command Center E2E', () => {
  // Fix reference date to early in the month to ensure all future day offsets (+5, +8, +15, +18)
  // remain safely within the current month grid regardless of what calendar day tests run on.
  const today = new Date('2026-09-01T12:00:00.000Z');
  const futureDay5 = addDays(today, 5);
  const futureDay8 = addDays(today, 8);
  const futureDay15 = addDays(today, 15);
  const futureDay18 = addDays(today, 18);

  const mockListings: ListingSummary[] = [
    {
      id: 'gear-camera-1',
      title: 'Sony Alpha A7 IV Full Frame Camera',
      is_published: true,
      price_per_day: 2800,
    },
    {
      id: 'gear-lens-2',
      title: 'Sony FE 24-70mm f/2.8 GM II Lens',
      is_published: true,
      price_per_day: 1500,
    },
  ];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-01T12:00:00.000Z'));
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('4.1.1 [Workflow 1: Owner Blocks Personal Vacation Dates]', async () => {
    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [],
    });
    vi.mocked(blockDates).mockResolvedValue();

    render(
      <AvailabilityManager
        initialListingId="gear-camera-1"
        listings={mockListings}
      />
    );

    // Step 1: Wait for Command Center to mount
    await waitFor(() => {
      expect(screen.getByText('Availability Command Center')).toBeDefined();
      expect(screen.getByText('Managing: Sony Alpha A7 IV Full Frame Camera')).toBeDefined();
    });

    // Step 2: Click available date cells on CalendarGrid to establish range
    const buttons = screen.getAllByRole('button');
    const availableButtons = buttons.filter((btn) =>
      btn.getAttribute('aria-label')?.includes('Available')
    );
    expect(availableButtons.length).toBeGreaterThan(1);

    const firstCell = availableButtons[0];
    const secondCell = availableButtons[1];

    fireEvent.click(firstCell);
    fireEvent.click(secondCell);

    // Step 3: ActionPanel opens showing summary and total days
    await waitFor(() => {
      expect(screen.getAllByText('Block Availability').length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Selected Period/i).length).toBeGreaterThan(0);
    });

    // Step 4: Select "Personal Use" reason
    const personalButtons = screen.getAllByRole('button', { name: /Personal Use/i });
    fireEvent.click(personalButtons[0]);
    expect(personalButtons[0].getAttribute('aria-pressed')).toBe('true');

    // Step 5: Click Submit
    const submitButtons = screen.getAllByRole('button', { name: /Block \d+ selected dates/i });
    fireEvent.click(submitButtons[0]);

    // Step 6: Verify blockDates was called and success toast triggered
    await waitFor(() => {
      expect(blockDates).toHaveBeenCalledTimes(1);
      expect(blockDates).toHaveBeenCalledWith(
        'gear-camera-1',
        expect.any(String),
        expect.any(String),
        'PERSONAL',
        undefined
      );
      expect(toast.success).toHaveBeenCalledWith('Dates blocked successfully');
    });
  });

  it('4.1.2 [Workflow 2: Owner Unblocks Maintenance Dates]', async () => {
    const existingBlock = {
      id: 'block-maint-101',
      startDate: format(futureDay5, 'yyyy-MM-dd'),
      endDate: format(futureDay8, 'yyyy-MM-dd'),
      reason: 'MANUAL' as const,
      reasonLabel: 'Maintenance & Servicing',
    };

    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [existingBlock],
    });
    vi.mocked(unblockDates).mockResolvedValue();

    render(
      <AvailabilityManager
        initialListingId="gear-camera-1"
        listings={mockListings}
      />
    );

    // Step 1: Wait for data to load and period to render in BlockedPeriodsList
    await waitFor(() => {
      expect(screen.getByText('Maintenance & Servicing')).toBeDefined();
      expect(screen.getByText(/Active Blocked Periods \(1\)/i)).toBeDefined();
    });

    // Step 2: Click Unblock button
    const unblockButtons = screen.getAllByRole('button', { name: /Unblock period/i });
    fireEvent.click(unblockButtons[0]);

    // Step 3: Verify unblockDates was called with listingId and blockId
    await waitFor(() => {
      expect(unblockDates).toHaveBeenCalledWith('gear-camera-1', 'block-maint-101');
      expect(toast.success).toHaveBeenCalledWith('Dates unblocked successfully');
    });
  });

  it('4.1.3 [Workflow 3: Confirmed Renter Booking Renders Locked and Prevents Blocking Overlap]', async () => {
    const bookingRange = {
      id: 'booking-res-888',
      startDate: format(futureDay15, 'yyyy-MM-dd'),
      endDate: format(futureDay18, 'yyyy-MM-dd'),
      reason: 'BOOKING' as const,
    };

    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [bookingRange],
    });

    render(
      <AvailabilityManager
        initialListingId="gear-camera-1"
        listings={mockListings}
      />
    );

    // Step 1: Wait for booking to render
    await waitFor(() => {
      expect(screen.getByText('Renter Booking')).toBeDefined();
      expect(screen.getByLabelText('Locked: Renter reservation')).toBeDefined();
    });

    // Step 2: Attempt to click locked booking cell -> click is ignored
    const bookingDateStr = format(futureDay15, 'MMMM d, yyyy');
    const lockedCell = screen.getByRole('button', {
      name: new RegExp(`${bookingDateStr}, Reserved by renter. Locked`, 'i'),
    });
    expect(lockedCell.hasAttribute('disabled')).toBe(true);
    fireEvent.click(lockedCell);

    // No action panel opens
    expect(screen.queryAllByText('Block Availability').length).toBe(0);

    // Step 3: Unblock button does NOT exist for booking reservation
    expect(screen.queryAllByRole('button', { name: /Unblock period/i }).length).toBe(0);
  });

  it('4.1.4 [Workflow 4: Responsive Cancellation Clears Selection without Mutation]', async () => {
    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [],
    });

    render(
      <AvailabilityManager
        initialListingId="gear-camera-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Availability Command Center')).toBeDefined();
      expect(screen.getByText('Managing: Sony Alpha A7 IV Full Frame Camera')).toBeDefined();
    });

    // Select date
    await waitFor(() => {
      const buttons = screen.getAllByRole('button');
      const cell = buttons.find((btn) =>
        btn.getAttribute('aria-label')?.includes('Available')
      );
      expect(cell).toBeDefined();
    });

    const buttons = screen.getAllByRole('button');
    const availableCell = buttons.find((btn) =>
      btn.getAttribute('aria-label')?.includes('Available')
    );
    expect(availableCell).toBeDefined();
    fireEvent.click(availableCell!);

    await waitFor(() => {
      expect(screen.getAllByText('Block Availability').length).toBeGreaterThan(0);
    });

    // Cancel selection
    const cancelButtons = screen.getAllByRole('button', { name: /Cancel date selection/i });
    fireEvent.click(cancelButtons[0]);

    // ActionPanel should dismiss
    await waitFor(() => {
      expect(screen.queryAllByText('Block Availability').length).toBe(0);
    });

    expect(blockDates).not.toHaveBeenCalled();
  });
});
