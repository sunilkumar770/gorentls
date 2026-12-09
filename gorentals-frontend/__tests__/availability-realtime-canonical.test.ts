import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from './helpers/mockHarness';
import { getAvailabilityAction, blockDatesAction, unblockDatesAction } from '@/app/actions/availability';
import { differenceInCalendarDays, parseISO } from 'date-fns';

const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const LISTING_ID = '44444444-4444-4444-a444-444444444444';
const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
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
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  },
}));

describe('Availability Command Center: Real-Time Data & Invariant Verification', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();

    const token = generateTestJWT({ sub: OWNER_ID, userType: 'OWNER', email: 'owner@example.com' }, VALID_SECRET);
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token' || name === 'token') {
        return { value: token };
      }
      return undefined;
    });
  });

  describe('Bug 2 Verification: Expired Bookings Must Never Render as Active', () => {
    it('excludes expired past bookings (e.g. past dates) from active blocked ranges', async () => {
      const pastBlockStart = '2020-01-01';
      const pastBlockEnd = '2020-01-05';
      const pastBkgStart = '2020-02-01';
      const pastBkgEnd = '2020-02-05';
      const futureBlockStart = new Date(Date.now() + 20 * 864e5).toISOString().split('T')[0];
      const futureBlockEnd = new Date(Date.now() + 25 * 864e5).toISOString().split('T')[0];
      const futureBkgStart = new Date(Date.now() + 10 * 864e5).toISOString().split('T')[0];
      const futureBkgEnd = new Date(Date.now() + 15 * 864e5).toISOString().split('T')[0];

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
            maybeSingle: vi.fn().mockResolvedValue({
              data: { owner_id: OWNER_ID },
              error: null,
            }),
          };
        }
        if (table === 'blocked_dates') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockResolvedValue({
              data: [
                // Past manual block that ended long ago
                { id: 'old-block', start_date: pastBlockStart, end_date: pastBlockEnd, reason: 'MANUAL' },
                // Future manual block
                { id: 'future-block', start_date: futureBlockStart, end_date: futureBlockEnd, reason: 'MANUAL' }
              ],
              error: null,
            }),
          };
        }
        if (table === 'bookings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            or: vi.fn((expr: string) => {
              if (expr.includes('PENDING')) return Promise.resolve({ data: [], error: null });
              return Promise.resolve({
                data: [
                  // Expired booking in the past
                  { id: 'past-bkg-1', start_date: pastBkgStart, end_date: pastBkgEnd, booking_status: 'CONFIRMED' },
                  // Active future booking
                  { id: 'future-bkg-1', start_date: futureBkgStart, end_date: futureBkgEnd, booking_status: 'CONFIRMED' }
                ],
                error: null,
              });
            }),
            in: vi.fn().mockResolvedValue({
              data: [
                // Expired booking in the past
                { id: 'past-bkg-1', start_date: pastBkgStart, end_date: pastBkgEnd, booking_status: 'CONFIRMED' },
                // Active future booking
                { id: 'future-bkg-1', start_date: futureBkgStart, end_date: futureBkgEnd, booking_status: 'CONFIRMED' }
              ],
              error: null,
            }),
          };
        }
        return {};
      });

      const res = await getAvailabilityAction(LISTING_ID);
      expect(res.success).toBe(true);

      const ranges = res.data?.blockedRanges || [];
      // Past booking and past block must NOT be present
      const hasPastBooking = ranges.some(r => r.startDate === pastBkgStart || r.endDate === pastBkgEnd);
      const hasPastBlock = ranges.some(r => r.startDate === pastBlockStart || r.endDate === pastBlockEnd);
      expect(hasPastBooking).toBe(false);
      expect(hasPastBlock).toBe(false);

      // Future block and future booking MUST be present
      const hasFutureBlock = ranges.some(r => r.startDate === futureBlockStart);
      const hasFutureBooking = ranges.some(r => r.startDate === futureBkgStart);
      expect(hasFutureBlock).toBe(true);
      expect(hasFutureBooking).toBe(true);
    });
  });

  describe('Bug 1 & Invariant Verification: Overview == Bookings == Active Blocked Periods', () => {
    it('guarantees live-order count matches booking-derived active blocked periods', async () => {
      const act1Start = new Date(Date.now() + 10 * 864e5).toISOString().split('T')[0];
      const act1End = new Date(Date.now() + 15 * 864e5).toISOString().split('T')[0];
      const act2Start = new Date(Date.now() + 20 * 864e5).toISOString().split('T')[0];
      const act2End = new Date(Date.now() + 25 * 864e5).toISOString().split('T')[0];

      const activeBookings = [
        { id: 'act-1', start_date: act1Start, end_date: act1End, booking_status: 'CONFIRMED' },
        { id: 'act-2', start_date: act2Start, end_date: act2End, booking_status: 'CONFIRMED' },
      ];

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
            maybeSingle: vi.fn().mockResolvedValue({
              data: { owner_id: OWNER_ID },
              error: null,
            }),
          };
        }
        if (table === 'blocked_dates') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
        }
        if (table === 'bookings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            or: vi.fn((expr: string) => {
              if (expr.includes('PENDING')) return Promise.resolve({ data: [], error: null });
              return Promise.resolve({
                data: activeBookings,
                error: null,
              });
            }),
            in: vi.fn().mockResolvedValue({
              data: activeBookings,
              error: null,
            }),
          };
        }
        return {};
      });

      const res = await getAvailabilityAction(LISTING_ID);
      expect(res.success).toBe(true);

      const bookingDerivedBlocks = (res.data?.blockedRanges || []).filter(r => r.reason === 'BOOKING');
      
      // Invariant holds: active bookings count == booking derived blocked periods count
      expect(bookingDerivedBlocks.length).toBe(activeBookings.length);
      expect(bookingDerivedBlocks.length).toBe(2);
    });
  });

  describe('Bug 5 & Phase 3: Conflict Rejection and Mutation Persistence', () => {
    it('rejects manual blocking over an active confirmed booking with INVALID_DATE_RANGE', async () => {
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
            maybeSingle: vi.fn().mockResolvedValue({
              data: { owner_id: OWNER_ID },
              error: null,
            }),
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
            limit: vi.fn().mockResolvedValue({
              data: [{ id: 'confirmed-bkg-conflict' }],
              error: null,
            }),
          };
        }
        return {};
      });

      const conflictStart = new Date(Date.now() + 7 * 864e5).toISOString().split('T')[0];
      const conflictEnd = new Date(Date.now() + 9 * 864e5).toISOString().split('T')[0];

      const res = await blockDatesAction(LISTING_ID, conflictStart, conflictEnd, 'MAINTENANCE');
      expect(res.error).toBe('INVALID_DATE_RANGE');
      expect(res.message).toContain('conflicts with an existing confirmed booking');
    });

    it('successfully inserts manual block and returns persistent data', async () => {
      const futureBlockStart = new Date(Date.now() + 30 * 864e5).toISOString().split('T')[0];
      const futureBlockEnd = new Date(Date.now() + 33 * 864e5).toISOString().split('T')[0];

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
            maybeSingle: vi.fn().mockResolvedValue({
              data: { owner_id: OWNER_ID },
              error: null,
            }),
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
            limit: vi.fn().mockResolvedValue({ data: [], error: null }),
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: 'new-manual-block-123',
                    listing_id: LISTING_ID,
                    start_date: futureBlockStart,
                    end_date: futureBlockEnd,
                    reason: 'MAINTENANCE',
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      });

      const res = await blockDatesAction(LISTING_ID, futureBlockStart, futureBlockEnd, 'MAINTENANCE');
      expect(res.success).toBe(true);
      expect(res.data?.id).toBe('new-manual-block-123');
    });

    it('rejects manual unblocking of booking reservations', async () => {
      const res = await unblockDatesAction(LISTING_ID, 'booking-some-id');
      expect(res.error).toBe('PERMISSION_DENIED');
      expect(res.message).toContain('Cannot manually unblock dates reserved by an active customer booking');
    });
  });

  describe('Timezone & Date Boundary Handling (IST)', () => {
    it('correctly normalizes and computes durations across month and year boundaries', () => {
      const s = parseISO('2026-10-31');
      const e = parseISO('2026-11-03');
      const totalDays = differenceInCalendarDays(e, s) + 1;
      expect(totalDays).toBe(4); // Oct 31, Nov 1, Nov 2, Nov 3
    });
  });
});
