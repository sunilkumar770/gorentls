import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from '../helpers/mockHarness';
import {
  blockDatesAction,
  unblockDatesAction,
  getAvailabilityAction,
} from '@/app/actions/availability';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_OWNER_ID = '22222222-2222-4222-a222-222222222222';
const LISTING_ID = '44444444-4444-4444-a444-444444444444';
const MANUAL_BLOCK_ID = '55555555-5555-4555-a555-555555555555';
const BOOKING_BLOCK_ID = '66666666-6666-4666-a666-666666666666';

function futureISTDate(daysAhead: number): string {
  const target = new Date(Date.now() + daysAhead * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(target);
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

function mockActiveUser(sub: string) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { id: sub, user_type: 'OWNER', is_active: true },
      error: null,
    }),
  };
}

describe('Tier 3: Conflict Prevention, Security RBAC & Error Containment', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();
  });

  const setupAuth = (sub: string, cookieName: 'gorentals_token' | 'token' | 'both' | 'none') => {
    if (cookieName === 'none') {
      mockCookieStore.get.mockReturnValue(undefined);
      return;
    }

    const token = generateTestJWT(
      { sub, userType: 'OWNER', email: `${sub}@example.com` },
      VALID_SECRET
    );

    mockCookieStore.get.mockImplementation((name: string) => {
      if (cookieName === 'both' && (name === 'gorentals_token' || name === 'token')) {
        return { value: token };
      }
      if (cookieName === name) {
        return { value: token };
      }
      return undefined;
    });
  };

  describe('3.1.1 Pairwise Overlap Collision Matrix against Active Bookings', () => {
    const bookingStart = futureISTDate(20);
    const bookingEnd = futureISTDate(25);

    const setupBookingQuery = (hasCollision: boolean) => {
      setupAuth(OWNER_ID, 'gorentals_token');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'users') return mockActiveUser(OWNER_ID);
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
              data: hasCollision ? [{ id: 'bkg-collision-1' }] : [],
              error: null,
            }),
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
                  data: { id: 'new-block' },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      });
    };

    it('detects Exact Match overlap and rejects with INVALID_DATE_RANGE', async () => {
      setupBookingQuery(true);
      const res = await blockDatesAction(LISTING_ID, bookingStart, bookingEnd);
      expect(res.error).toBe('INVALID_DATE_RANGE');
      expect(res.message).toContain('conflicts with an existing confirmed booking');
    });

    it('detects Enclosing overlap (starts earlier, ends later) and rejects', async () => {
      setupBookingQuery(true);
      const res = await blockDatesAction(LISTING_ID, futureISTDate(18), futureISTDate(28));
      expect(res.error).toBe('INVALID_DATE_RANGE');
    });

    it('detects Enclosed overlap (entirely inside booking) and rejects', async () => {
      setupBookingQuery(true);
      const res = await blockDatesAction(LISTING_ID, futureISTDate(21), futureISTDate(23));
      expect(res.error).toBe('INVALID_DATE_RANGE');
    });

    it('detects Start overlap (starts before, ends inside) and rejects', async () => {
      setupBookingQuery(true);
      const res = await blockDatesAction(LISTING_ID, futureISTDate(18), futureISTDate(22));
      expect(res.error).toBe('INVALID_DATE_RANGE');
    });

    it('detects End overlap (starts inside, ends after) and rejects', async () => {
      setupBookingQuery(true);
      const res = await blockDatesAction(LISTING_ID, futureISTDate(23), futureISTDate(28));
      expect(res.error).toBe('INVALID_DATE_RANGE');
    });

    it('allows non-overlapping disjoint dates before booking window', async () => {
      setupBookingQuery(false);
      const res = await blockDatesAction(LISTING_ID, futureISTDate(10), futureISTDate(18));
      expect(res.success).toBe(true);
    });

    it('allows non-overlapping disjoint dates after booking window', async () => {
      setupBookingQuery(false);
      const res = await blockDatesAction(LISTING_ID, futureISTDate(28), futureISTDate(35));
      expect(res.success).toBe(true);
    });
  });

  describe('3.1.2 Dual-Cookie Fallback Resolution', () => {
    it('authenticates successfully with primary gorentals_token cookie', async () => {
      setupAuth(OWNER_ID, 'gorentals_token');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'users') return mockActiveUser(OWNER_ID);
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
        if (table === 'blocked_dates' || table === 'bookings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            or: vi.fn().mockResolvedValue({ data: [], error: null }),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
        }
        return {};
      });

      const res = await getAvailabilityAction(LISTING_ID);
      expect(res.success).toBe(true);
      expect(res.data?.blockedRanges).toEqual([]);
    });

    it('authenticates successfully with legacy token cookie when gorentals_token is missing', async () => {
      setupAuth(OWNER_ID, 'token');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'users') return mockActiveUser(OWNER_ID);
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
        if (table === 'blocked_dates' || table === 'bookings') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            or: vi.fn().mockResolvedValue({ data: [], error: null }),
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
        }
        return {};
      });

      const res = await getAvailabilityAction(LISTING_ID);
      expect(res.success).toBe(true);
    });

    it('rejects with SESSION_EXPIRED when both auth cookies are missing', async () => {
      setupAuth(OWNER_ID, 'none');
      const res = await getAvailabilityAction(LISTING_ID);
      expect(res.error).toBe('SESSION_EXPIRED');
    });
  });

  describe('3.1.3 Tamper Protection & Locked Bookings', () => {
    it('rejects synthetic booking blockId (booking-*) with PERMISSION_DENIED', async () => {
      setupAuth(OWNER_ID, 'gorentals_token');
      const res = await unblockDatesAction(LISTING_ID, 'booking-some-reservation-id');
      expect(res.error).toBe('PERMISSION_DENIED');
      expect(res.message).toBe(
        'Cannot manually unblock dates reserved by an active customer booking.'
      );
    });

    it('rejects unblocking a database record where reason === BOOKING with PERMISSION_DENIED', async () => {
      setupAuth(OWNER_ID, 'gorentals_token');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'users') return mockActiveUser(OWNER_ID);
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
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: BOOKING_BLOCK_ID, reason: 'BOOKING' },
              error: null,
            }),
          };
        }
        return {};
      });

      const res = await unblockDatesAction(LISTING_ID, BOOKING_BLOCK_ID);
      expect(res.error).toBe('PERMISSION_DENIED');
      expect(res.message).toContain('Cannot manually unblock dates reserved by an active customer booking');
    });
  });

  describe('3.1.4 Cross-Owner Isolation', () => {
    it('rejects blocking dates on a listing owned by another user with PERMISSION_DENIED', async () => {
      setupAuth(OTHER_OWNER_ID, 'gorentals_token');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'users') return mockActiveUser(OTHER_OWNER_ID);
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
        return {};
      });

      const res = await blockDatesAction(LISTING_ID, futureISTDate(10), futureISTDate(14));
      expect(res.error).toBe('PERMISSION_DENIED');
      expect(res.message).toBe('You are not authorized to block dates on this listing.');
    });

    it('rejects unblocking dates on a listing owned by another user with PERMISSION_DENIED', async () => {
      setupAuth(OTHER_OWNER_ID, 'gorentals_token');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'users') return mockActiveUser(OTHER_OWNER_ID);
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
        return {};
      });

      const res = await unblockDatesAction(LISTING_ID, MANUAL_BLOCK_ID);
      expect(res.error).toBe('PERMISSION_DENIED');
      expect(res.message).toBe('You are not authorized to unblock dates on this listing.');
    });
  });

  describe('3.1.5 PostgREST RLS Error Containment & SQL Safety', () => {
    it('catches database error and returns clean structured error without leaking SQL', async () => {
      setupAuth(OWNER_ID, 'gorentals_token');

      mockFromHandler.mockImplementation((table: string) => {
        if (table === 'users') return mockActiveUser(OWNER_ID);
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
                  data: null,
                  error: {
                    code: 'PGRST301',
                    message: 'permission denied for table blocked_dates',
                    details: 'SELECT * FROM public.blocked_dates WHERE id = ...',
                  },
                }),
              }),
            }),
          };
        }
        return {};
      });

      const res = await blockDatesAction(LISTING_ID, futureISTDate(10), futureISTDate(14));

      expect(res.error).toBe('AVAILABILITY_UPDATE_FAILED');
      expect(res.message).toBe('Unable to block selected dates. Retry available.');

      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain('PGRST301');
      expect(serialized).not.toContain('SELECT * FROM');
    });
  });
});
