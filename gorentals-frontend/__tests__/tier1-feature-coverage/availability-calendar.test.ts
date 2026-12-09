import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from '../helpers/mockHarness';
import {
  getAvailabilityAction,
  blockDatesAction,
  unblockDatesAction,
} from '@/app/actions/availability';
import { getAvailability } from '@/services/availability';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_OWNER_ID = '22222222-2222-4222-a222-222222222222';
const RENTER_ID = '33333333-3333-4333-a333-333333333333';
const LISTING_ID = '44444444-4444-4444-a444-444444444444';
const BLOCK_ID = '55555555-5555-4555-a555-555555555555';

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

function mockActiveUser(sub: string, userType: string) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { id: sub, user_type: userType, is_active: true },
      error: null,
    }),
  };
}

describe('Tier 1: Feature Coverage — Availability Calendar & Blocked Dates RBAC', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();
  });

  const setupAuthCookie = (sub: string, userType: 'OWNER' | 'RENTER' | 'ADMIN', expSeconds?: number) => {
    const token = generateTestJWT({ sub, userType, email: `${sub}@example.com`, expSeconds }, VALID_SECRET);
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token' || name === 'token') {
        return { value: token };
      }
      return undefined;
    });
    return token;
  };

  it('1. Owner success: should fetch availability with merged blocked dates and active bookings', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');
    const blockStart = futureISTDate(10);
    const blockEnd = futureISTDate(14);
    const bkgStart = futureISTDate(20);
    const bkgEnd = futureISTDate(25);

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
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
          eq: vi.fn().mockResolvedValue({
            data: [{ id: BLOCK_ID, start_date: blockStart, end_date: blockEnd, reason: 'MANUAL' }],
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
              data: [{ id: 'bkg-1', start_date: bkgStart, end_date: bkgEnd, booking_status: 'CONFIRMED' }],
              error: null,
            });
          }),
        };
      }
      return {};
    });

    const res = await getAvailabilityAction(LISTING_ID);
    expect(res.success).toBe(true);
    expect(res.data?.blockedRanges).toHaveLength(2);
    expect(res.data?.blockedRanges[0]).toEqual({
      id: BLOCK_ID,
      startDate: blockStart,
      endDate: blockEnd,
      reason: 'MANUAL',
    });
    expect(res.data?.blockedRanges[1]).toEqual({
      id: 'booking-bkg-1',
      startDate: bkgStart,
      endDate: bkgEnd,
      reason: 'BOOKING',
    });
  });

  it('2. Owner success: should block valid date range when no conflicting bookings exist', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');
    const start = futureISTDate(15);
    const end = futureISTDate(19);

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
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
          limit: vi.fn().mockResolvedValue({ data: [], error: null }),
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: BLOCK_ID, listing_id: LISTING_ID, start_date: start, end_date: end, reason: 'MANUAL' },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await blockDatesAction(LISTING_ID, start, end);
    expect(res.success).toBe(true);
    expect(res.data?.id).toBe(BLOCK_ID);
  });

  it('3. Owner success: should unblock manual date block', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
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
          neq: vi.fn().mockResolvedValue({ error: null }),
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: BLOCK_ID, reason: 'MANUAL' }, error: null }),
          delete: vi.fn().mockReturnThis(),
        };
      }
      return {};
    });

    const res = await unblockDatesAction(LISTING_ID, BLOCK_ID);
    expect(res.success).toBe(true);
  });

  it('4. Renter denial: renter cannot fetch availability via owner action', async () => {
    setupAuthCookie(RENTER_ID, 'RENTER');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(RENTER_ID, 'RENTER');
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      return {};
    });

    const res = await getAvailabilityAction(LISTING_ID);
    expect(res.error).toBe('PERMISSION_DENIED');
  });

  it('5. Cross-owner denial: owner A cannot block dates on owner B listing', async () => {
    setupAuthCookie(OTHER_OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OTHER_OWNER_ID, 'OWNER');
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      return {};
    });

    const res = await blockDatesAction(LISTING_ID, futureISTDate(5), futureISTDate(9));
    expect(res.error).toBe('PERMISSION_DENIED');
  });

  it('6. Expired session: should reject request when token is expired or missing', async () => {
    const expiredPast = Math.floor(Date.now() / 1000) - 3600;
    setupAuthCookie(OWNER_ID, 'OWNER', expiredPast);

    const res = await getAvailabilityAction(LISTING_ID);
    expect(res.error).toBe('SESSION_EXPIRED');

    mockCookieStore.get.mockReturnValue(undefined);
    const missingRes = await blockDatesAction(LISTING_ID, futureISTDate(5), futureISTDate(9));
    expect(missingRes.error).toBe('SESSION_EXPIRED');
  });

  it('7. Invalid listing ID: should reject malformed or non-existent listing ID', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    const malformedRes = await getAvailabilityAction('invalid-uuid-123');
    expect(malformedRes.error).toBe('LISTING_NOT_FOUND');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        };
      }
      return {};
    });

    const nonExistentRes = await getAvailabilityAction(LISTING_ID);
    expect(nonExistentRes.error).toBe('LISTING_NOT_FOUND');
  });

  it('8. Invalid date range: should reject end date before start date or past dates', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      return {};
    });

    const invertedRes = await blockDatesAction(LISTING_ID, futureISTDate(15), futureISTDate(10));
    expect(invertedRes.error).toBe('INVALID_DATE_RANGE');

    const pastRes = await blockDatesAction(LISTING_ID, '2020-01-01', '2020-01-05');
    expect(pastRes.error).toBe('INVALID_DATE_RANGE');
  });

  it('9. Booking conflict: should reject blocking range that conflicts with confirmed booking', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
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
          limit: vi.fn().mockResolvedValue({
            data: [{ id: 'bkg-conflict-1' }],
            error: null,
          }),
        };
      }
      return {};
    });

    const conflictRes = await blockDatesAction(LISTING_ID, futureISTDate(10), futureISTDate(14));
    expect(conflictRes.error).toBe('INVALID_DATE_RANGE');
    expect(conflictRes.message).toContain('conflicts with an existing confirmed booking');
  });

  it('10. Booking block protection: owner cannot manually unblock a booking block', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    const bookingIdRes = await unblockDatesAction(LISTING_ID, 'booking-some-id');
    expect(bookingIdRes.error).toBe('PERMISSION_DENIED');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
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
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: BLOCK_ID, reason: 'BOOKING' }, error: null }),
        };
      }
      return {};
    });

    const bookingReasonRes = await unblockDatesAction(LISTING_ID, BLOCK_ID);
    expect(bookingReasonRes.error).toBe('PERMISSION_DENIED');
  });

  it('11. RLS failure / DB error containment: never exposes raw SQL error to user', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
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
          eq: vi.fn().mockRejectedValue(new Error('PGRST301: permission denied for relation blocked_dates')),
        };
      }
      return {};
    });

    const res = await getAvailabilityAction(LISTING_ID);
    expect(res.error).toBe('AVAILABILITY_LOAD_FAILED');
    expect(res.message).not.toContain('PGRST301');
    expect(res.message).toBe('Unable to load availability schedule. Retry available.');
  });

  it('12. Client service: getAvailability unwraps data or throws structured AvailabilityError', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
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
          eq: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }
      if (table === 'bookings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          or: vi.fn().mockResolvedValue({ data: [], error: null }),
          in: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }
      return {};
    });

    const data = await getAvailability(LISTING_ID);
    expect(data.blockedRanges).toEqual([]);

    mockFromHandler.mockImplementation((table: string) => {
      if (table === 'users') return mockActiveUser(OWNER_ID, 'OWNER');
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: 'someone-else' }, error: null }),
        };
      }
      return {};
    });

    await expect(getAvailability(LISTING_ID)).rejects.toThrow('You are not authorized to view availability for this listing.');
  });
});
