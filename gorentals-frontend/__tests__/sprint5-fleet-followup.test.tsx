import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { futureISTDate } from './helpers/ist-dates';

// ---------------------------------------------------------------------------
// 1. Mock @/lib/supabase before importing route/service/components
// ---------------------------------------------------------------------------
const mockRpc = vi.fn();
const mockFrom = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: (...args: any[]) => mockFrom(...args),
  },
  getSupabaseAdminClient: () => ({
    rpc: (...args: any[]) => mockRpc(...args),
    from: (...args: any[]) => mockFrom(...args),
  }),
  getSupabaseServerClient: () => ({
    rpc: (...args: any[]) => mockRpc(...args),
    from: (...args: any[]) => mockFrom(...args),
  }),
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: (...args: any[]) => mockFrom(...args),
  }),
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUser: async () => ({ id: 'owner-1', role: 'OWNER', email: 'owner@test.com' }),
}));

vi.mock('@/utils/jwt', () => ({
  verifyAndParseToken: () => ({ sub: 'user-1', role: 'RENTER', email: 'renter@test.com' }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/listings/listing-1',
  useSearchParams: () => new URLSearchParams(),
}));

import { GET as quoteGet } from '@/app/api/payments/quote/route';
import { getListings } from '@/services/listings';
import { ActionPanel } from '@/components/availability/ActionPanel';
import { CalendarGrid } from '@/components/availability/CalendarGrid';
import { BookingWidget } from '@/components/booking/BookingWidget';

function makeChain(result: { data: any; error: any }) {
  const chain: any = {
    select: () => chain,
    insert: () => chain,
    eq: () => chain,
    neq: () => chain,
    in: () => chain,
    gte: () => chain,
    lte: () => chain,
    lt: () => chain,
    gt: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    single: async () => result,
    maybeSingle: async () => result,
    then: (resolve: any) => resolve(result),
  };
  return chain;
}

describe('PR 3C: Fleet Calendar Follow-Up Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  // -------------------------------------------------------------------------
  // Fix 1: /api/payments/quote daily-peak RPC + fail-closed 503 + 409
  // -------------------------------------------------------------------------
  describe('Fix 1: /api/payments/quote RPC & fail-closed checks', () => {
    const listingRow = {
      id: '11111111-1111-4111-8111-111111111111',
      price_per_day: 2000,
      self_drive_rate_paise: 200000,
      with_driver_rate_paise: 250000,
      deposit_paise: 500000,
      security_deposit: 5000,
      advance_pct: 0.2,
      min_rental_days: 1,
      driver_option: 'self_drive',
      fleet_active_units: 2,
      is_available: true,
      is_published: true,
    };

    it('returns 200 when get_listing_unavailable_ranges returns [] for 2-car fleet', async () => {
      const start = futureISTDate(10);
      const end20 = futureISTDate(20);
      const expectedLastNight = futureISTDate(19);
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') return makeChain({ data: listingRow, error: null });
        return makeChain({ data: [], error: null });
      });
      mockRpc.mockResolvedValueOnce({ data: [], error: null });

      const req = new Request(
        `http://localhost/api/payments/quote?listingId=${listingRow.id}&startDate=${start}&endDate=${end20}&rentalMode=SELF_DRIVE`,
        { headers: { Authorization: 'Bearer test-token' } }
      );

      const res = await quoteGet(req);
      expect(res.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith('get_listing_unavailable_ranges', {
        p_listing_id: listingRow.id,
        p_from_date: start,
        p_to_date: expectedLastNight, // [) checkout-day adjustment
        p_quantity: 1,
      });
    });

    it('returns 409 when get_listing_unavailable_ranges returns a conflict range', async () => {
      const start = futureISTDate(10);
      const end15 = futureISTDate(15);
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') return makeChain({ data: listingRow, error: null });
        return makeChain({ data: [], error: null });
      });
      mockRpc.mockResolvedValueOnce({
        data: [{ start_date: futureISTDate(12), end_date: futureISTDate(14) }],
        error: null,
      });

      const req = new Request(
        `http://localhost/api/payments/quote?listingId=${listingRow.id}&startDate=${start}&endDate=${end15}&rentalMode=SELF_DRIVE`,
        { headers: { Authorization: 'Bearer test-token' } }
      );

      const res = await quoteGet(req);
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.message).toBe('Selected dates are not available for this vehicle fleet.');
    });

    it('fails closed with 503 when get_listing_unavailable_ranges errors', async () => {
      const start = futureISTDate(10);
      const end15 = futureISTDate(15);
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') return makeChain({ data: listingRow, error: null });
        return makeChain({ data: [], error: null });
      });
      mockRpc.mockResolvedValueOnce({
        data: null,
        error: { code: 'XX000', message: 'db connection lost' },
      });

      const req = new Request(
        `http://localhost/api/payments/quote?listingId=${listingRow.id}&startDate=${start}&endDate=${end15}&rentalMode=SELF_DRIVE`,
        { headers: { Authorization: 'Bearer test-token' } }
      );

      const res = await quoteGet(req);
      expect(res.status).toBe(503);
    });
  });

  // -------------------------------------------------------------------------
  // Fix 2: Supabase mapper maps fleet_total_units & fleet_active_units
  // -------------------------------------------------------------------------
  describe('Fix 2: getListings Supabase mapper', () => {
    it('excludes 0-active-unit fleets and keeps active fleets with fleet_total_units/fleet_active_units', async () => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          return makeChain({
            data: [
              {
                id: 'list-zero',
                title: 'Zero Active Fleet',
                price_per_day: 2500,
                fleet_total_units: 10,
                fleet_active_units: 0,
              },
              {
                id: 'list-active',
                title: 'Active Fleet',
                price_per_day: 2500,
                fleet_total_units: 5,
                fleet_active_units: 3,
              },
            ],
            error: null,
          });
        }
        return makeChain({ data: [], error: null });
      });

      const results = await getListings();
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('list-active');
      expect(results[0].fleet_total_units).toBe(5);
      expect(results[0].fleet_active_units).toBe(3);
    });
  });

  // -------------------------------------------------------------------------
  // Fix 3: Red-day inspection in CalendarGrid + inline allocation in ActionPanel
  // -------------------------------------------------------------------------
  describe('Fix 3: Multi-unit Red-day click & inline plate allocation', () => {
    it('allows clicking a Red (0/10 Full) day in multi-unit mode', () => {
      const onRangeSelect = vi.fn();
      const targetDay = futureISTDate(15);
      const [y, m, d] = targetDay.split('-').map(Number);
      render(
        <CalendarGrid
          selectedRange={undefined}
          onRangeSelect={onRangeSelect}
          blockedRanges={[
            {
              id: 'booking-b1',
              startDate: targetDay,
              endDate: targetDay,
              reason: 'BOOKING',
            },
          ]}
          dailyCapacity={{
            [targetDay]: {
              day: targetDay,
              totalUnits: 10,
              bookedUnits: 10,
              pendingUnits: 0,
              manualBlockedUnits: 0,
              availableUnits: 0,
            },
          }}
          fleetTotalUnits={10}
          currentMonth={new Date(y, m - 1, 1)}
          onMonthChange={vi.fn()}
        />
      );

      const monthName = new Date(y, m - 1, d).toLocaleString('en-US', { month: 'long' });
      const dayBtn = screen.getByRole('button', { name: new RegExp(`^${monthName} ${d}, ${y}\\b`) }) as HTMLButtonElement;
      expect(dayBtn.disabled).toBe(false);
      fireEvent.click(dayBtn);
      expect(onRangeSelect).toHaveBeenCalled();
    });

    it('renders overlapping bookings in ActionPanel and calls onAllocateUnit on plate select', async () => {
      const onAllocateUnit = vi.fn().mockResolvedValue(undefined);
      const targetDay = futureISTDate(15);
      const nextDay = futureISTDate(16);
      const [y, m, d] = targetDay.split('-').map(Number);
      render(
        <ActionPanel
          selectedRange={{ from: new Date(y, m - 1, d), to: new Date(y, m - 1, d) }}
          activeListing={{ id: 'l1', title: 'Swift Dzire', fleetTotalUnits: 10, fleetActiveUnits: 10 }}
          blockedRanges={[
            {
              id: 'booking-b1',
              bookingId: 'b1',
              startDate: targetDay,
              endDate: nextDay,
              reason: 'BOOKING',
              assignedPlate: null,
            },
          ]}
          isSubmitting={false}
          onBlockRange={vi.fn()}
          onCancel={vi.fn()}
          fleetSummary={{ totalUnits: 10, activeUnits: 10, isMultiUnit: true }}
          fleetUnits={[
            {
              id: 'unit-1',
              listingId: 'l1',
              ownerId: 'o1',
              unitLabel: 'Car #1',
              registrationNumber: 'TS09AB1234',
              verificationStatus: 'VERIFIED',
              unitStatus: 'ACTIVE',
            },
          ]}
          minAvailableInSelection={0}
          onAllocateUnit={onAllocateUnit}
        />
      );

      expect(screen.getByText(/Bookings on Selected Dates \(1\)/i)).toBeTruthy();
      expect(screen.getByText('Unassigned')).toBeTruthy();

      const select = screen.getByLabelText(
        new RegExp(`Assign vehicle plate for booking ${targetDay} to ${nextDay}`, 'i')
      );
      fireEvent.change(select, { target: { value: 'unit-1' } });

      await waitFor(() => {
        expect(onAllocateUnit).toHaveBeenCalledWith('b1', 'unit-1');
      });
    });
  });

  // -------------------------------------------------------------------------
  // Fix 4: BookingWidget passes lowStockCount to BookingCalendar
  // -------------------------------------------------------------------------
  describe('Fix 4: BookingWidget lowStockCount scarcity banner', () => {
    it('shows "Only 2 vehicles left in this fleet" when fleet_total_units > 1 and fleet_active_units is 2', () => {
      render(
        <BookingWidget
          listing={{
            id: 'l1',
            price_per_day: 2500,
            driver_option: 'self_drive',
            fleet_total_units: 5,
            fleet_active_units: 2,
          }}
        />
      );

      // Open the calendar
      fireEvent.click(screen.getByText(/Pickup/i));
      expect(screen.getByText(/Only 2 vehicles left in this fleet/i)).toBeTruthy();
    });
  });
});
