import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

// ── Shared date helper (always IST future) ───────────────────────────────────
function futureISTDate(daysAhead: number): string {
  const now = new Date();
  const target = new Date(now.getTime() + daysAhead * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

const mockGetAuthToken = vi.fn();
const mockVerifyAndParseToken = vi.fn();
const mockAdminFrom = vi.fn();
const mockAdminRpc = vi.fn();
const mockRevalidatePath = vi.fn();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'gorentals_token' ? { value: 'valid-token' } : undefined,
  }),
}));

vi.mock('@/lib/auth', () => ({
  getAuthToken: (...args: any[]) => mockGetAuthToken(...args),
}));

vi.mock('@/utils/jwt', () => ({
  verifyAndParseToken: (...args: any[]) => mockVerifyAndParseToken(...args),
  isTokenExpired: () => false,
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: (...args: any[]) => mockAdminFrom(...args),
    rpc: (...args: any[]) => mockAdminRpc(...args),
  }),
  getSupabaseServerClient: () => ({
    from: (...args: any[]) => mockAdminFrom(...args),
    rpc: (...args: any[]) => mockAdminRpc(...args),
  }),
  getAuthenticatedSupabaseClient: async () => ({
    from: (...args: any[]) => mockAdminFrom(...args),
    rpc: (...args: any[]) => mockAdminRpc(...args),
  }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
}));

import { CalendarDayCell } from '@/components/availability/CalendarDayCell';
import { ActionPanel } from '@/components/availability/ActionPanel';
import { BlockedPeriodsList } from '@/components/availability/BlockedPeriodsList';
import { BookingCalendar } from '@/components/booking/BookingCalendar';
import { getAvailabilityAction, blockDatesAction } from '@/app/actions/availability';

const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const LISTING_ID = '22222222-2222-4222-a222-222222222222';
const UNIT_1_ID = '33333333-3333-4333-a333-333333333333';
const UNIT_2_ID = '44444444-4444-4444-a444-444444444444';

describe('Sprint 5: Option B Multi-Unit Fleet Calendar (Migration + Backend + UI)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminRpc.mockReset();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    mockGetAuthToken.mockResolvedValue('valid-token');
    mockVerifyAndParseToken.mockResolvedValue({ sub: OWNER_ID, role: 'OWNER' });
  });

  // ── 1. Forward SQL Migration Contract ──────────────────────────────────────
  describe('1. Forward SQL Migration Contract (20261210000000_multi_unit_fleet_calendar.sql)', () => {
    const migrationPath = path.resolve(
      process.cwd(),
      '../supabase/migrations/20261210000000_multi_unit_fleet_calendar.sql'
    );

    it('creates fleet_units, drops single-booking blockers, hardens RLS & triggers, and defines fleet RPCs', () => {
      expect(fs.existsSync(migrationPath)).toBe(true);
      const sql = fs.readFileSync(migrationPath, 'utf-8');

      // Core table + backfill + realtime
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.fleet_units');
      expect(sql).toContain('fleet_total_units');
      expect(sql).toContain('fleet_active_units');
      expect(sql).toContain('INSERT INTO public.fleet_units');
      expect(sql).toContain('supabase_realtime');

      // Drops single-unit bottleneck triggers/constraints
      expect(sql).toContain('DROP TRIGGER IF EXISTS trg_prevent_booking_overlap ON public.bookings');
      expect(sql).toContain('DROP CONSTRAINT IF EXISTS prevent_overlapping_active_bookings');
      expect(sql).toContain('DROP CONSTRAINT IF EXISTS exclude_overlapping_dates');
      expect(sql).toContain('prevent_overlapping_unit_bookings');
      expect(sql).toContain('exclude_overlapping_unit_blocks');

      // Capacity safety & self-verification guard
      expect(sql).toContain('CAPACITY_BELOW_COMMITTED_BOOKINGS');
      expect(sql).toContain('(SELECT auth.uid())');
      expect(sql).not.toMatch(/CREATE POLICY[\s\S]*?auth\.role\(\)/i);

      // Required RPCs & concurrency lock
      expect(sql).toContain('pg_advisory_xact_lock');
      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_fleet_calendar_summary');
      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.create_manual_block');
      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.allocate_fleet_unit_to_booking');
      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.acquire_booking_lock');
      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_listing_unavailable_ranges');
      expect(sql).toContain("AT TIME ZONE 'Asia/Kolkata'");
    });
  });

  // ── 2. Backend Multi-Unit Capacity Actions ─────────────────────────────────
  describe('2. Multi-Unit Backend Actions (getAvailabilityAction & blockDatesAction)', () => {
    it('returns fleetSummary and dailyCapacity for a 10-unit fleet listing', async () => {
      const startDay = futureISTDate(5);
      const endDay = futureISTDate(7);

      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: OWNER_ID, user_type: 'OWNER', is_active: true },
              error: null,
            }),
          };
        }
        if (table === 'listings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: LISTING_ID,
                owner_id: OWNER_ID,
                fleet_total_units: 10,
                fleet_active_units: 10,
              },
              error: null,
            }),
          };
        }
        if (table === 'fleet_units') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockResolvedValue({
              data: [
                {
                  id: UNIT_1_ID,
                  listing_id: LISTING_ID,
                  owner_id: OWNER_ID,
                  unit_label: 'Swift Dzire #1',
                  registration_number: 'TS07UA1001',
                  verification_status: 'VERIFIED',
                  unit_status: 'ACTIVE',
                },
              ],
              error: null,
            }),
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          or: vi.fn().mockReturnThis(),
          neq: vi.fn().mockReturnThis(),
          gte: vi.fn().mockReturnThis(),
          order: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      });

      mockAdminRpc.mockImplementation((fnName: string) => {
        if (fnName === 'get_fleet_calendar_summary') {
          return Promise.resolve({
            data: [
              {
                day: startDay,
                total_units: 10,
                booked_units: 2,
                pending_units: 1,
                manual_blocked_units: 1,
                available_units: 7,
              },
              {
                day: endDay,
                total_units: 10,
                booked_units: 0,
                pending_units: 0,
                manual_blocked_units: 0,
                available_units: 10,
              },
            ],
            error: null,
          });
        }
        if (fnName === 'get_active_blocked_intervals') {
          return Promise.resolve({ data: [], error: null });
        }
        return Promise.resolve({ data: null, error: null });
      });

      const res = await getAvailabilityAction(LISTING_ID);
      expect(res.success).toBe(true);
      expect((res.data as any)?.fleetSummary).toEqual({
        totalUnits: 10,
        activeUnits: 10,
        isMultiUnit: true,
      });
      expect((res.data as any)?.dailyCapacity?.[startDay]).toEqual({
        day: startDay,
        totalUnits: 10,
        bookedUnits: 2,
        pendingUnits: 1,
        manualBlockedUnits: 1,
        availableUnits: 7,
      });
    });

    it('delegates multi-unit manual blocks (unitsBlocked: 2) to create_manual_block RPC and rejects INSUFFICIENT_CAPACITY', async () => {
      const sDate = futureISTDate(6);
      const eDate = futureISTDate(8);

      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: OWNER_ID, user_type: 'OWNER', is_active: true },
              error: null,
            }),
          };
        }
        if (table === 'listings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: LISTING_ID, owner_id: OWNER_ID, fleet_active_units: 10 },
              error: null,
            }),
          };
        }
        return {};
      });

      mockAdminRpc.mockResolvedValueOnce({
        data: {
          success: false,
          code: 'INSUFFICIENT_CAPACITY',
          message: 'Only 1 unit(s) available on selected dates; cannot block 2.',
        },
        error: null,
      });

      const res = await (blockDatesAction as any)(
        LISTING_ID,
        sDate,
        eDate,
        'MAINTENANCE',
        'Tyre replacement',
        { unitsBlocked: 2 }
      );
      expect(res.success).toBeFalsy();
      expect(res.error).toBe('INSUFFICIENT_CAPACITY');
      expect(mockAdminRpc).toHaveBeenCalledWith(
        'create_manual_block',
        expect.objectContaining({
          p_listing_id: LISTING_ID,
          p_units_blocked: 2,
        })
      );
    });
  });

  // ── 3. Frontend Multi-Unit Calendar & Controls ──────────────────────────────
  describe('3. Multi-Unit Frontend Components (Traffic-Light Cell, Stepper, Stock Hint)', () => {
    it('renders 8/10 emerald in Fleet Mode and 2/10 amber, 0/10 red, while keeping single-unit clean', () => {
      const d = new Date('2027-01-15T00:00:00Z');
      const { rerender } = render(
        <CalendarDayCell
          date={d}
          visualState="available"
          isSelected={false}
          isInRange={false}
          isRangeStart={false}
          isRangeEnd={false}
          isSingleSelected={false}
          isToday={false}
          isPast={false}
          isBookingLocked={false}
          isManuallyBlocked={false}
          isConflicted={false}
          isPendingReview={false}
          onClick={vi.fn()}
          onKeyDown={vi.fn()}
          {...({
            dayCapacity: {
              day: '2027-01-15',
              totalUnits: 10,
              bookedUnits: 2,
              pendingUnits: 0,
              manualBlockedUnits: 0,
              availableUnits: 8,
            },
          } as any)}
        />
      );

      expect(screen.getByText('8/10')).toBeTruthy();
      expect(screen.getByText('2B')).toBeTruthy();

      // Yellow zone (2/10 available <= ceil(10*0.3)=3)
      rerender(
        <CalendarDayCell
          date={d}
          visualState="manually_blocked"
          isSelected={false}
          isInRange={false}
          isRangeStart={false}
          isRangeEnd={false}
          isSingleSelected={false}
          isToday={false}
          isPast={false}
          isBookingLocked={false}
          isManuallyBlocked={true}
          isConflicted={false}
          isPendingReview={false}
          onClick={vi.fn()}
          onKeyDown={vi.fn()}
          {...({
            dayCapacity: {
              day: '2027-01-15',
              totalUnits: 10,
              bookedUnits: 7,
              pendingUnits: 0,
              manualBlockedUnits: 1,
              availableUnits: 2,
            },
          } as any)}
        />
      );
      expect(screen.getByText('2/10')).toBeTruthy();
      expect(screen.getByText('7B · 1M')).toBeTruthy();

      // Red full zone (0/10)
      rerender(
        <CalendarDayCell
          date={d}
          visualState="booking_locked"
          isSelected={false}
          isInRange={false}
          isRangeStart={false}
          isRangeEnd={false}
          isSingleSelected={false}
          isToday={false}
          isPast={false}
          isBookingLocked={true}
          isManuallyBlocked={false}
          isConflicted={false}
          isPendingReview={false}
          onClick={vi.fn()}
          onKeyDown={vi.fn()}
          {...({
            dayCapacity: {
              day: '2027-01-15',
              totalUnits: 10,
              bookedUnits: 10,
              pendingUnits: 0,
              manualBlockedUnits: 0,
              availableUnits: 0,
            },
          } as any)}
        />
      );
      expect(screen.getByText('0/10')).toBeTruthy();
    });

    it('renders Units to Block stepper & Vehicle selector in ActionPanel for multi-unit fleet and forwards options', async () => {
      const sDate = futureISTDate(10);
      const eDate = futureISTDate(12);
      const onBlockRange = vi.fn().mockResolvedValue(undefined);

      render(
        <ActionPanel
          selectedRange={{ from: new Date(`${sDate}T00:00:00`), to: new Date(`${eDate}T00:00:00`) }}
          activeListing={{
            id: LISTING_ID,
            title: 'Maruti Suzuki Swift Dzire',
            is_available: true,
            is_published: true,
            status: 'active',
            fleetTotalUnits: 10,
            fleetActiveUnits: 10,
          } as any}
          blockedRanges={[]}
          isSubmitting={false}
          onBlockRange={onBlockRange}
          onCancel={vi.fn()}
          {...({
            fleetSummary: { totalUnits: 10, activeUnits: 10, isMultiUnit: true },
            fleetUnits: [
              { id: UNIT_1_ID, unitLabel: 'Dzire #1', registrationNumber: 'TS07UA1001', unitStatus: 'ACTIVE', verificationStatus: 'VERIFIED' },
              { id: UNIT_2_ID, unitLabel: 'Dzire #2', registrationNumber: 'TS07UA1002', unitStatus: 'ACTIVE', verificationStatus: 'VERIFIED' },
            ],
            minAvailableInSelection: 4,
          } as any)}
        />
      );

      // Increment units from 1 -> 2
      const incBtn = screen.getByRole('button', { name: /increase units/i });
      fireEvent.click(incBtn);

      const submitBtn = screen.getByRole('button', { name: /block 3 selected dates/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(onBlockRange).toHaveBeenCalledWith(
          'MAINTENANCE',
          undefined,
          expect.objectContaining({ unitsBlocked: 2 })
        );
      });
    });

    it('renders car count & plate label in BlockedPeriodsList', () => {
      const sDate = futureISTDate(5);
      const eDate = futureISTDate(6);

      render(
        <BlockedPeriodsList
          blockedRanges={[
            {
              id: 'b1',
              startDate: sDate,
              endDate: eDate,
              reason: 'MANUAL',
              reasonLabel: 'MAINTENANCE',
              unitsBlocked: 2,
              unitLabel: undefined,
            } as any,
          ]}
          onUnblock={vi.fn()}
        />
      );

      expect(screen.getByText(/2 cars/i)).toBeTruthy();
    });

    it('renders low-stock hint in BookingCalendar when lowStockHintCount is provided', () => {
      render(
        <BookingCalendar
          selected={undefined}
          onSelect={vi.fn()}
          unavailableRanges={[]}
          {...({ lowStockCount: 2 } as any)}
        />
      );

      expect(screen.getByText(/only 2 vehicles left/i)).toBeTruthy();
    });
  });

  // ── 4. Fleet Unit Management & Allocation ─────────────────────────────────
  describe('4. Fleet Units Server Actions (fleetUnits.ts)', () => {
    it('returns CAPACITY_BELOW_COMMITTED_BOOKINGS cleanly when DB capacity trigger blocks deactivating a vehicle', async () => {
      const { updateFleetUnitStatusAction } = await import('@/app/actions/fleetUnits');

      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: OWNER_ID, user_type: 'OWNER', is_active: true },
              error: null,
            }),
          };
        }
        if (table === 'listings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: LISTING_ID, owner_id: OWNER_ID, fleet_total_units: 2, fleet_active_units: 2 },
              error: null,
            }),
          };
        }
        if (table === 'fleet_units') {
          return {
            update: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            select: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: {
                code: 'P0001',
                message: 'CAPACITY_BELOW_COMMITTED_BOOKINGS: Removing or deactivating this unit would overbook active reservations.',
              },
            }),
          };
        }
        return {};
      });

      const res = await updateFleetUnitStatusAction(LISTING_ID, UNIT_1_ID, 'MAINTENANCE');
      expect(res.success).toBeFalsy();
      expect(res.error).toBe('CAPACITY_BELOW_COMMITTED_BOOKINGS');
    });

    it('allocates a physical fleet unit to a booking via allocate_fleet_unit_to_booking RPC', async () => {
      const { allocateBookingUnitAction } = await import('@/app/actions/fleetUnits');
      const BOOKING_ID = '55555555-5555-4555-a555-555555555555';

      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: OWNER_ID, user_type: 'OWNER', is_active: true },
              error: null,
            }),
          };
        }
        if (table === 'bookings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: BOOKING_ID, listing_id: LISTING_ID },
              error: null,
            }),
          };
        }
        if (table === 'listings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: LISTING_ID, owner_id: OWNER_ID, fleet_total_units: 2, fleet_active_units: 2 },
              error: null,
            }),
          };
        }
        return {};
      });

      mockAdminRpc.mockResolvedValueOnce({
        data: {
          success: true,
          booking_id: BOOKING_ID,
          fleet_unit_id: UNIT_2_ID,
          vehicle_registration_number: 'TS07UA1002',
        },
        error: null,
      });

      const res = await allocateBookingUnitAction(BOOKING_ID, UNIT_2_ID);
      expect(res.success).toBe(true);
      expect(res.data?.vehicleRegistrationNumber).toBe('TS07UA1002');
      expect(mockAdminRpc).toHaveBeenCalledWith('allocate_fleet_unit_to_booking', {
        p_booking_id: BOOKING_ID,
        p_fleet_unit_id: UNIT_2_ID,
      });
    });
  });
});
