import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ActionPanel } from '../ActionPanel';
import { BlockedRange, DateRange, ListingSummary } from '../types';

describe('Tier 1: ActionPanel Component Tests (Selection Summary, Conflict Guard & Reasons)', () => {
  const mockOnBlockRange = vi.fn();
  const mockOnCancel = vi.fn();
  const mockOnCloseMobile = vi.fn();

  const mockListing: ListingSummary = {
    id: 'listing-123',
    title: 'Toyota Innova Crysta 7-Seater',
    is_published: true,
  };

  const selectedRange: DateRange = {
    from: new Date('2026-11-10T00:00:00.000Z'),
    to: new Date('2026-11-14T00:00:00.000Z'), // 5 days
  };

  const bookingBlockedRanges: BlockedRange[] = [
    {
      id: 'bkg-1',
      startDate: '2026-11-12', // audit-date-safe: static fixture
      endDate: '2026-11-16', // audit-date-safe: static fixture
      reason: 'BOOKING',
    },
  ];

  const manualBlockedRanges: BlockedRange[] = [
    {
      id: 'manual-1',
      startDate: '2026-11-12', // audit-date-safe: static fixture
      endDate: '2026-11-14', // audit-date-safe: static fixture
      reason: 'MANUAL',
      reasonLabel: 'Maintenance',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('1.3.1: returns null when no date range is selected', () => {
    const { container } = render(
      <ActionPanel
        selectedRange={undefined}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it('1.3.2: renders active listing title, formatted date range, and calculated total days count', () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    expect(screen.getByText('Toyota Innova Crysta 7-Seater')).toBeDefined();
    expect(screen.getByText(/5 Days/i)).toBeDefined();
    expect(screen.getByText(/Nov 10, 2026 — Nov 14, 2026/i)).toBeDefined();
  });

  it('1.3.3: renders single day count accurately when start and end dates are identical', () => {
    const singleDayRange: DateRange = {
      from: new Date('2026-11-10T00:00:00.000Z'),
      to: new Date('2026-11-10T00:00:00.000Z'),
    };

    render(
      <ActionPanel
        selectedRange={singleDayRange}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    expect(screen.getByText('1 Day')).toBeDefined();
    expect(screen.getByText('Nov 10, 2026')).toBeDefined();
  });

  it('1.3.4: preemptive conflict detection warns and disables submission on booking overlap', () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={bookingBlockedRanges}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    const alert = screen.getByRole('alert');
    expect(alert).toBeDefined();
    expect(screen.getByText('Booking Conflict Detected')).toBeDefined();
    expect(
      screen.getByText(/overlaps with an active renter reservation/i)
    ).toBeDefined();

    const submitBtn = screen.getByRole('button', { name: /Block 5 selected dates/i });
    expect(submitBtn.hasAttribute('disabled')).toBe(true);
  });

  it('1.3.5: allows blocking when range overlaps a manual block (overwriting/extending manual block)', () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={manualBlockedRanges}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    // No conflict alert for manual blocks
    expect(screen.queryByRole('alert')).toBeNull();

    const submitBtn = screen.getByRole('button', { name: /Block 5 selected dates/i });
    expect(submitBtn.hasAttribute('disabled')).toBe(false);
  });

  it('1.3.6: displays reason selector options with Maintenance default', () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    expect(screen.getByText('Maintenance & Servicing')).toBeDefined();
    expect(screen.getByText('Personal Use')).toBeDefined();
    expect(screen.getByText('Temporarily Unavailable')).toBeDefined();
    expect(screen.getByText('Custom / Other')).toBeDefined();

    const maintenanceBtn = screen.getByRole('button', { name: /Maintenance & Servicing/i });
    expect(maintenanceBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('1.3.7: selecting Custom reveals optional note textarea with counter', () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    // Textarea hidden initially
    expect(screen.queryByPlaceholderText(/Deep cleaning/i)).toBeNull();

    // Select Custom
    const customBtn = screen.getByRole('button', { name: /Custom \/ Other/i });
    fireEvent.click(customBtn);

    const textarea = screen.getByPlaceholderText(/Deep cleaning, sensor calibration/i);
    expect(textarea).toBeDefined();
    expect(screen.getByText('0/200')).toBeDefined();

    fireEvent.change(textarea, { target: { value: 'Studio commercial shoot' } });
    expect(screen.getByText('23/200')).toBeDefined();
  });

  it('1.3.8: submitting form calls onBlockRange with selected reason and custom note', async () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    const customBtn = screen.getByRole('button', { name: /Custom \/ Other/i });
    fireEvent.click(customBtn);

    const textarea = screen.getByPlaceholderText(/Deep cleaning/i);
    fireEvent.change(textarea, { target: { value: 'Annual sensor calibration' } });

    const submitBtn = screen.getByRole('button', { name: /Block 5 selected dates/i });
    fireEvent.click(submitBtn);

    expect(mockOnBlockRange).toHaveBeenCalledTimes(1);
    expect(mockOnBlockRange).toHaveBeenCalledWith('CUSTOM', 'Annual sensor calibration');
  });

  it('1.3.9: shows inline spinner and disables action button while isSubmitting is true', () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={true}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    expect(screen.getByText('Blocking Dates...')).toBeDefined();
    const submitBtn = screen.getByRole('button', { name: /Block 5 selected dates/i });
    expect(submitBtn.hasAttribute('disabled')).toBe(true);
  });

  it('1.3.10: clicking Cancel calls onCancel and dismisses panel', () => {
    render(
      <ActionPanel
        selectedRange={selectedRange}
        activeListing={mockListing}
        blockedRanges={[]}
        isSubmitting={false}
        onBlockRange={mockOnBlockRange}
        onCancel={mockOnCancel}
      />
    );

    const cancelBtn = screen.getByRole('button', { name: /Cancel date selection/i });
    fireEvent.click(cancelBtn);

    expect(mockOnCancel).toHaveBeenCalledTimes(1);

    const closeHeaderBtn = screen.getByRole('button', { name: /Close action panel/i });
    fireEvent.click(closeHeaderBtn);

    expect(mockOnCancel).toHaveBeenCalledTimes(2);
  });
});
