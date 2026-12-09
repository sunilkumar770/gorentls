import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { generateTestJWT } from './helpers/mockHarness';
import {
  getAvailabilityAction,
  blockDatesAction,
  unblockDatesAction,
} from '@/app/actions/availability';
import { BlockedPeriodsList } from '@/components/availability/BlockedPeriodsList';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const LISTING_ID = '44444444-4444-4444-a444-444444444444';
const BLOCK_ID = '55555555-5555-4555-a555-555555555555';

function futureISTDate(daysAhead: number): string {
  const target = new Date(Date.now() + daysAhead * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(target);
}

function pastISTDate(daysAgo: number): string {
  return futureISTDate(-daysAgo);
}

const mockCookieStore = {
  get: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => mockCookieStore),
  headers: vi.fn(async () => new Map()),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

const mockFromHandler = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: (...args: any[]) => mockFromHandler(...args),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  })),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseServerClient: vi.fn(() => ({
    from: (...args: any[]) => mockFromHandler(...args),
  })),
  getSupabaseAdminClient: vi.fn(() => ({
    from: (...args: any[]) => mockFromHandler(...args),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  })),
  supabase: {
    from: (...args: any[]) => mockFromHandler(...args),
  },
}));

describe('Phase 1 (PR 3A): Calendar Cleanup & Hardening Regression Suite', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();

    const token = generateTestJWT({ sub: OWNER_ID, userType: 'OWNER', email: 'owner@example.com' }, VALID_SECRET);
    mockCookieStore.get.mockImplementation((name: string) =>
      name === 'gorentals_token' || name === 'token' ? { value: token } : undefined
    );
  });

  afterEach(() => {
    cleanup();
  });

  it('blocks deactivated owner (is_active = false) from getAvailabilityAction, blockDatesAction, and unblockDatesAction', async () => {
    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({
            data: { id: OWNER_ID, user_type: 'OWNER', is_active: false },
            error: null,
          }),
        };
      }
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      return {};
    });

    const getRes = await getAvailabilityAction(LISTING_ID);
    expect(getRes.error).toBe('PERMISSION_DENIED');

    const blockRes = await blockDatesAction(LISTING_ID, futureISTDate(5), futureISTDate(7));
    expect(blockRes.error).toBe('PERMISSION_DENIED');

    const unblockRes = await unblockDatesAction(LISTING_ID, BLOCK_ID);
    expect(unblockRes.error).toBe('PERMISSION_DENIED');
  });

  it('rejects impossible calendar dates like 2027-02-31 and partially-past ranges (startDate < todayIST <= endDate)', async () => {
    mockFromHandler.mockImplementation((table: string) => {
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
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      return {};
    });

    const rolloverRes = await blockDatesAction(LISTING_ID, '2027-02-31', '2027-03-05');
    expect(rolloverRes.error).toBe('INVALID_DATE_RANGE');

    const partialPastRes = await blockDatesAction(LISTING_ID, pastISTDate(2), futureISTDate(3));
    expect(partialPastRes.error).toBe('INVALID_DATE_RANGE');
  });

  it('fails closed when bookings or blocked_dates overlap queries return a database error in blockDatesAction', async () => {
    const insertSpy1 = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: BLOCK_ID }, error: null }),
      }),
    });
    // 1. Bookings query error must fail closed
    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: OWNER_ID, is_active: true }, error: null }),
        };
      }
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      if (table === 'bookings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          or: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          lte: vi.fn().mockReturnThis(),
          gte: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue({ data: null, error: { message: 'db timeout' } }),
        };
      }
      if (table === 'blocked_dates') {
        return {
          insert: insertSpy1,
        };
      }
      return {};
    });

    const bkgErrRes = await blockDatesAction(LISTING_ID, futureISTDate(5), futureISTDate(7));
    expect(bkgErrRes.error).toBe('AVAILABILITY_UPDATE_FAILED');
    expect(insertSpy1).not.toHaveBeenCalled();

    const insertSpy2 = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: BLOCK_ID }, error: null }),
      }),
    });
    // 2. blocked_dates overlap query error must fail closed (never proceed to insert)
    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: OWNER_ID, is_active: true }, error: null }),
        };
      }
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      if (table === 'bookings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          or: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          lte: vi.fn().mockReturnThis(),
          gte: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }
      if (table === 'blocked_dates') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          lte: vi.fn().mockReturnThis(),
          gte: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue({ data: null, error: { message: 'overlap query failed' } }),
          insert: insertSpy2,
        };
      }
      return {};
    });

    const blockErrRes = await blockDatesAction(LISTING_ID, futureISTDate(5), futureISTDate(7));
    expect(blockErrRes.error).toBe('AVAILABILITY_UPDATE_FAILED');
    expect(insertSpy2).not.toHaveBeenCalled();
  });

  it('rejects pending-* IDs and non-UUIDs in unblockDatesAction and excludes reason=BOOKING from delete', async () => {
    const pendingRes = await unblockDatesAction(LISTING_ID, 'pending-1234');
    expect(pendingRes.error).toBe('PERMISSION_DENIED');

    const badUuidRes = await unblockDatesAction(LISTING_ID, 'not-a-uuid');
    expect(badUuidRes.error).toBe('AVAILABILITY_UPDATE_FAILED');

    const neqSpy = vi.fn().mockResolvedValue({ error: null });
    const eqChain = vi.fn(() => ({ eq: vi.fn(() => ({ neq: neqSpy })) }));

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: OWNER_ID, is_active: true }, error: null }),
        };
      }
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      if (table === 'blocked_dates') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: BLOCK_ID, reason: 'MANUAL' }, error: null }),
          delete: vi.fn(() => ({ eq: eqChain })),
        };
      }
      return {};
    });

    const okRes = await unblockDatesAction(LISTING_ID, BLOCK_ID);
    expect(okRes.success).toBe(true);
    expect(neqSpy).toHaveBeenCalledWith('reason', 'BOOKING');
  });

  it('BlockedPeriodsList hides Unblock button on PENDING_REQUEST items and renders Pending Review badge', () => {
    render(
      <BlockedPeriodsList
        blockedRanges={[
          {
            id: 'pending-req-1',
            startDate: futureISTDate(3),
            endDate: futureISTDate(5),
            reason: 'PENDING_REQUEST',
            reasonLabel: 'Pending Review',
          },
          {
            id: BLOCK_ID,
            startDate: futureISTDate(10),
            endDate: futureISTDate(12),
            reason: 'MANUAL',
          },
        ]}
        onUnblock={vi.fn()}
      />
    );

    expect(screen.getByText('Pending Review')).toBeDefined();
    // Only 1 Unblock button (for MANUAL), never for pending-req-1
    const unblockButtons = screen.getAllByRole('button', { name: /unblock period/i });
    expect(unblockButtons).toHaveLength(1);
  });
});
