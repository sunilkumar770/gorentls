import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AvailabilityManager } from '../AvailabilityManager';
import { getAvailability, blockDates, unblockDates } from '@/services/availability';
import { toast } from 'react-hot-toast';
import { ListingSummary } from '../types';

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

describe('Tier 1: AvailabilityManager Container Tests (State Coordination & Optimistic Mutations)', () => {
  const mockListings: ListingSummary[] = [
    {
      id: 'listing-1',
      title: 'Mahindra Thar 4x4',
      is_published: true,
      price_per_day: 2500,
    },
    {
      id: 'listing-2',
      title: 'Toyota Innova Crysta',
      is_published: true,
      price_per_day: 1800,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-01T10:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('1.5.1: loads availability on mount via getAvailability(listingId) and renders loading state', async () => {
    let resolveAvailability: (val: any) => void;
    vi.mocked(getAvailability).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAvailability = resolve;
        })
    );

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    // Initial loading indicator
    expect(screen.getByText(/Loading availability command center/i)).toBeDefined();

    // Resolve query
    resolveAvailability!({
      blockedRanges: [
        {
          id: 'bkg-1',
          startDate: '2026-11-10',
          endDate: '2026-11-14',
          reason: 'BOOKING',
        },
      ],
    });

    await waitFor(() => {
      expect(screen.queryByText(/Loading availability command center/i)).toBeNull();
      expect(screen.getByText('Availability Command Center')).toBeDefined();
    });

    expect(getAvailability).toHaveBeenCalledWith('listing-1');
  });

  it('1.5.2: renders operations header with real-time sync status pill', async () => {
    vi.mocked(getAvailability).mockResolvedValueOnce({
      blockedRanges: [],
    });

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Synced/i)).toBeDefined();
      expect(screen.getByText('Managing: Mahindra Thar 4x4')).toBeDefined();
    });
  });

  it('1.5.3: switching active listing fetches new availability data and clears active selection', async () => {
    vi.mocked(getAvailability).mockResolvedValueOnce({
      blockedRanges: [
        {
          id: 'bkg-1',
          startDate: '2026-11-10',
          endDate: '2026-11-14',
          reason: 'BOOKING',
        },
      ],
    });

    render(
      <AvailabilityManager
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Managing: Mahindra Thar 4x4')).toBeDefined();
    });

    vi.mocked(getAvailability).mockResolvedValueOnce({
      blockedRanges: [],
    });

    // Switch to listing-2
    const listing2Card = screen.getByRole('button', {
      name: /Select Toyota Innova Crysta/i,
    });
    fireEvent.click(listing2Card);

    await waitFor(() => {
      expect(getAvailability).toHaveBeenCalledWith('listing-2');
      expect(screen.getByText('Managing: Toyota Innova Crysta')).toBeDefined();
    });
  });

  it('1.5.4: optimistically blocks dates and rolls back on server action rejection', async () => {
    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [],
    });

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Availability Command Center')).toBeDefined();
    });

    // Mock blockDates rejection
    const mockError: any = new Error('Database exclusion error: overlaps existing dates');
    mockError.code = 'AVAILABILITY_UPDATE_FAILED';
    vi.mocked(blockDates).mockRejectedValueOnce(mockError);

    // Simulate clicking date cells to establish a range
    // Since CalendarGrid handles selection, we can trigger date selection directly by clicking an available date
    const dateButtons = screen.getAllByRole('button');
    const availableCell = dateButtons.find((btn) => btn.getAttribute('aria-label')?.includes('Available'));

    expect(availableCell).toBeDefined();
    fireEvent.click(availableCell!);

    // ActionPanel appears
    await waitFor(() => {
      expect(screen.getAllByText('Block Availability').length).toBeGreaterThan(0);
    });

    const submitBtn = screen.getByRole('button', { name: /Block \d+ selected dates/i });
    fireEvent.click(submitBtn);

    // Wait for rollback
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Database exclusion error: overlaps existing dates');
      expect(screen.getByText('Sync failed')).toBeDefined();
    });
  });

  it('1.5.5: optimistically unblocks dates and rolls back on server action rejection', async () => {
    const initialBlocks = [
      {
        id: 'block-manual-1',
        startDate: '2026-11-15',
        endDate: '2026-11-19',
        reason: 'MANUAL' as const,
        reasonLabel: 'Maintenance',
      },
    ];

    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: initialBlocks,
    });

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Maintenance')).toBeDefined();
    });

    // Mock unblock failure
    vi.mocked(unblockDates).mockRejectedValueOnce(
      new Error('Failed to delete blocked date record')
    );

    const unblockBtn = screen.getByRole('button', { name: /Unblock period/i });
    fireEvent.click(unblockBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to delete blocked date record');
      // Rolled back: item restored in list
      expect(screen.getByText('Maintenance')).toBeDefined();
      expect(screen.getByText('Sync failed')).toBeDefined();
    });
  });

  it('1.5.6: defensively rejects unblocking booking reservation without invoking server action', async () => {
    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [
        {
          id: 'booking-res-999',
          startDate: '2026-11-10',
          endDate: '2026-11-15',
          reason: 'BOOKING' as const,
        },
      ],
    });

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Renter Booking')).toBeDefined();
    });

    // Unblock button is not even rendered for bookings
    expect(screen.queryByRole('button', { name: /Unblock period/i })).toBeNull();
    expect(unblockDates).not.toHaveBeenCalled();
  });

  it('1.5.7: handles initial loading error with Retry and handles SESSION_EXPIRED', async () => {
    const sessionErr: any = new Error('Session expired');
    sessionErr.code = 'SESSION_EXPIRED';
    vi.mocked(getAvailability).mockRejectedValueOnce(sessionErr);

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Session Expired')).toBeDefined();
      expect(screen.getByText('Sign In Again')).toBeDefined();
    });

    // Test retry on general failure
    cleanup();
    const networkErr: any = new Error('Network error');
    networkErr.code = 'AVAILABILITY_LOAD_FAILED';
    vi.mocked(getAvailability).mockRejectedValueOnce(networkErr);

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Availability Synchronization Failed')).toBeDefined();
      expect(screen.getByRole('button', { name: /^Retry$/i })).toBeDefined();
    });

    // Click retry
    vi.mocked(getAvailability).mockResolvedValueOnce({ blockedRanges: [] });
    fireEvent.click(screen.getByRole('button', { name: /^Retry$/i }));

    await waitFor(() => {
      expect(screen.getByText('Availability Command Center')).toBeDefined();
    });
  });

  it('1.5.8: switches vehicle when initialListingId prop is provided and persists selection across re-renders (production bug fix)', async () => {
    const onListingChangeSpy = vi.fn();
    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [],
    });

    const { rerender } = render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
        onListingChange={onListingChangeSpy}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Managing: Mahindra Thar 4x4')).toBeDefined();
      expect(getAvailability).toHaveBeenCalledWith('listing-1');
    });

    // User clicks listing-2
    const listing2Card = screen.getByRole('button', {
      name: /Select Toyota Innova Crysta/i,
    });
    fireEvent.click(listing2Card);

    await waitFor(() => {
      expect(getAvailability).toHaveBeenCalledWith('listing-2');
      expect(screen.getByText('Managing: Toyota Innova Crysta')).toBeDefined();
      expect(onListingChangeSpy).toHaveBeenCalledWith('listing-2');
    });

    // Re-render parent with the original initialListingId prop (simulating parent re-render)
    rerender(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
        onListingChange={onListingChangeSpy}
      />
    );

    // CRITICAL: The user's selection must NOT be reverted back to listing-1!
    expect(screen.getByText('Managing: Toyota Innova Crysta')).toBeDefined();
    expect(listing2Card.getAttribute('aria-pressed')).toBe('true');
  });

  it('1.5.9: supports keyboard arrow keys in InventorySwitcher to navigate and switch vehicle', async () => {
    vi.mocked(getAvailability).mockResolvedValue({
      blockedRanges: [],
    });

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Managing: Mahindra Thar 4x4')).toBeDefined();
    });

    const listing1Card = screen.getByRole('button', {
      name: /Select Mahindra Thar 4x4/i,
    });

    // Press ArrowRight on listing-1
    fireEvent.keyDown(listing1Card, { key: 'ArrowRight' });

    await waitFor(() => {
      expect(getAvailability).toHaveBeenCalledWith('listing-2');
      expect(screen.getByText('Managing: Toyota Innova Crysta')).toBeDefined();
    });

    // Press ArrowLeft on listing-2
    const listing2Card = screen.getByRole('button', {
      name: /Select Toyota Innova Crysta/i,
    });
    fireEvent.keyDown(listing2Card, { key: 'ArrowLeft' });

    await waitFor(() => {
      expect(screen.getByText('Managing: Mahindra Thar 4x4')).toBeDefined();
    });
  });

  it('1.5.10: maintains InventorySwitcher visibility and allows switching even when an error occurs', async () => {
    const error: any = new Error('Listing schedule restricted');
    error.code = 'PERMISSION_DENIED';
    vi.mocked(getAvailability).mockRejectedValueOnce(error);

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    // Even in error state, InventorySwitcher and header must stay rendered
    await waitFor(() => {
      expect(screen.getByText('Permission Denied')).toBeDefined();
      expect(screen.getByRole('region', { name: /Vehicle inventory selector/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /Select Toyota Innova Crysta/i })).toBeDefined();
    });

    // Switch to listing-2 from error state
    vi.mocked(getAvailability).mockResolvedValueOnce({ blockedRanges: [] });
    fireEvent.click(screen.getByRole('button', { name: /Select Toyota Innova Crysta/i }));

    await waitFor(() => {
      expect(getAvailability).toHaveBeenCalledWith('listing-2');
      expect(screen.getByText('Managing: Toyota Innova Crysta')).toBeDefined();
      expect(screen.queryByText('Permission Denied')).toBeNull();
    });
  });

  it('1.5.11: race condition protection discards slower stale response from previous listing', async () => {
    let resolveListing1: (val: any) => void;
    let resolveListing2: (val: any) => void;

    vi.mocked(getAvailability).mockImplementation((id: string) => {
      if (id === 'listing-1') {
        return new Promise((resolve) => {
          resolveListing1 = resolve;
        });
      }
      if (id === 'listing-2') {
        return new Promise((resolve) => {
          resolveListing2 = resolve;
        });
      }
      return Promise.resolve({ blockedRanges: [] });
    });

    render(
      <AvailabilityManager
        initialListingId="listing-1"
        listings={mockListings}
      />
    );

    // While listing-1 is still loading, user switches to listing-2
    const listing2Card = screen.getByRole('button', {
      name: /Select Toyota Innova Crysta/i,
    });
    fireEvent.click(listing2Card);

    // listing-2 resolves first with empty blocks
    resolveListing2!({ blockedRanges: [] });

    await waitFor(() => {
      expect(screen.getByText('Managing: Toyota Innova Crysta')).toBeDefined();
    });

    // Now stale listing-1 resolves with old blocked range
    resolveListing1!({
      blockedRanges: [
        {
          id: 'stale-block-1',
          startDate: '2026-11-20',
          endDate: '2026-11-25',
          reason: 'BOOKING',
        },
      ],
    });

    // Assert that the stale block does NOT appear because listing-2 is active
    await waitFor(() => {
      expect(screen.queryByText('2026-11-20')).toBeNull();
      expect(screen.getByText('Managing: Toyota Innova Crysta')).toBeDefined();
    });
  });
});
