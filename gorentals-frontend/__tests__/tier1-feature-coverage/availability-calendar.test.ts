import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from '../helpers/mockHarness';
import { 
  getAvailabilityAction, 
  blockDatesAction, 
  unblockDatesAction 
} from '@/app/actions/availability';
import { getAvailability, blockDates, unblockDates } from '@/services/availability';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_OWNER_ID = '22222222-2222-4222-a222-222222222222';
const RENTER_ID = '33333333-3333-4333-a333-333333333333';
const LISTING_ID = '44444444-4444-4444-a444-444444444444';
const BLOCK_ID = '55555555-5555-4555-a555-555555555555';

// Mock cookies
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

// Query builder mock
const mockFromHandler = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: (...args: any[]) => mockFromHandler(...args),
  })),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseServerClient: vi.fn(() => ({
    from: (...args: any[]) => mockFromHandler(...args),
  })),
  supabase: {
    from: (...args: any[]) => mockFromHandler(...args),
  },
}));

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

    mockFromHandler.mockImplementation((table: string) => {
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
            data: [
              { id: BLOCK_ID, start_date: '2027-10-01', end_date: '2027-10-05', reason: 'MANUAL' }
            ],
            error: null
          }),
        };
      }
      if (table === 'bookings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          in: vi.fn().mockResolvedValue({
            data: [
              { id: 'bkg-1', start_date: '2027-10-10', end_date: '2027-10-15', booking_status: 'CONFIRMED' }
            ],
            error: null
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
      startDate: '2027-10-01',
      endDate: '2027-10-05',
      reason: 'MANUAL',
    });
    expect(res.data?.blockedRanges[1]).toEqual({
      id: 'booking-bkg-1',
      startDate: '2027-10-10',
      endDate: '2027-10-15',
      reason: 'BOOKING',
    });
  });

  it('2. Owner success: should block valid date range when no conflicting bookings exist', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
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
          in: vi.fn().mockReturnThis(),
          lte: vi.fn().mockReturnThis(),
          gte: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }
      if (table === 'blocked_dates') {
        return {
          insert: vi.fn().mockReturnThis(),
          select: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({
            data: { id: BLOCK_ID, listing_id: LISTING_ID, start_date: '2027-01-10', end_date: '2027-01-15', reason: 'MANUAL' },
            error: null
          }),
        };
      }
      return {};
    });

    const res = await blockDatesAction(LISTING_ID, '2027-01-10', '2027-01-15');
    expect(res.success).toBe(true);
    expect(res.data?.id).toBe(BLOCK_ID);
  });

  it('3. Owner success: should unblock manual date block', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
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
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      return {};
    });

    const res = await blockDatesAction(LISTING_ID, '2026-12-01', '2026-12-05');
    expect(res.error).toBe('PERMISSION_DENIED');
  });

  it('6. Expired session: should reject request when token is expired or missing', async () => {
    const expiredPast = Math.floor(Date.now() / 1000) - 3600;
    setupAuthCookie(OWNER_ID, 'OWNER', expiredPast);

    const res = await getAvailabilityAction(LISTING_ID);
    expect(res.error).toBe('SESSION_EXPIRED');

    // Missing cookie
    mockCookieStore.get.mockReturnValue(undefined);
    const missingRes = await blockDatesAction(LISTING_ID, '2026-12-01', '2026-12-05');
    expect(missingRes.error).toBe('SESSION_EXPIRED');
  });

  it('7. Invalid listing ID: should reject malformed or non-existent listing ID', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    const malformedRes = await getAvailabilityAction('invalid-uuid-123');
    expect(malformedRes.error).toBe('LISTING_NOT_FOUND');

    mockFromHandler.mockImplementation((table: string) => {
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
      if (table === 'listings') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { owner_id: OWNER_ID }, error: null }),
        };
      }
      return {};
    });

    // End date before start date
    const invertedRes = await blockDatesAction(LISTING_ID, '2027-01-15', '2027-01-10');
    expect(invertedRes.error).toBe('INVALID_DATE_RANGE');

    // Past dates
    const pastRes = await blockDatesAction(LISTING_ID, '2020-01-01', '2020-01-05');
    expect(pastRes.error).toBe('INVALID_DATE_RANGE');
  });

  it('9. Booking conflict: should reject blocking range that conflicts with confirmed booking', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    mockFromHandler.mockImplementation((table: string) => {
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
          in: vi.fn().mockReturnThis(),
          lte: vi.fn().mockReturnThis(),
          gte: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue({
            data: [{ id: 'bkg-conflict-1' }],
            error: null
          }),
        };
      }
      return {};
    });

    const conflictRes = await blockDatesAction(LISTING_ID, '2027-01-10', '2027-01-15');
    expect(conflictRes.error).toBe('INVALID_DATE_RANGE');
    expect(conflictRes.message).toContain('conflicts with an existing confirmed booking');
  });

  it('10. Booking block protection: owner cannot manually unblock a booking block', async () => {
    setupAuthCookie(OWNER_ID, 'OWNER');

    // Attempting to unblock synthetic booking ID
    const bookingIdRes = await unblockDatesAction(LISTING_ID, 'booking-some-id');
    expect(bookingIdRes.error).toBe('PERMISSION_DENIED');

    // Attempting to unblock a block with reason BOOKING in database
    mockFromHandler.mockImplementation((table: string) => {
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
          in: vi.fn().mockResolvedValue({ data: [], error: null }),
        };
      }
      return {};
    });

    const data = await getAvailability(LISTING_ID);
    expect(data.blockedRanges).toEqual([]);

    // Error case
    mockFromHandler.mockImplementation((table: string) => {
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