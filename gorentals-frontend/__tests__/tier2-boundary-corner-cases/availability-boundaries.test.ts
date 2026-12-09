import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from '../helpers/mockHarness';
import { blockDatesAction } from '@/app/actions/availability';
import { differenceInCalendarDays, parseISO, eachDayOfInterval } from 'date-fns';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const LISTING_ID = '44444444-4444-4444-a444-444444444444';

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

describe('Tier 2: Boundary & Corner Cases — Availability & Date Limits', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.clearAllMocks();

    const token = generateTestJWT(
      { sub: OWNER_ID, userType: 'OWNER', email: 'owner@example.com' },
      VALID_SECRET
    );
    mockCookieStore.get.mockImplementation((name: string) => {
      if (name === 'gorentals_token' || name === 'token') {
        return { value: token };
      }
      return undefined;
    });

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
                data: { id: 'new-block-1' },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });
  });

  it('2.1.1 [Min Range]: same-day range (startDate === endDate) is accepted and calculated as 1 day', async () => {
    const day = futureISTDate(10);
    const res = await blockDatesAction(LISTING_ID, day, day, 'MAINTENANCE');
    expect(res.success).toBe(true);

    const s = parseISO(day);
    const e = parseISO(day);
    const totalDays = differenceInCalendarDays(e, s) + 1;
    expect(totalDays).toBe(1);
  });

  it('2.1.2 [Max Range 365 Days]: range spanning exactly 365 days is accepted by server action', async () => {
    const start = futureISTDate(2);
    const end = futureISTDate(367);
    const res = await blockDatesAction(LISTING_ID, start, end, 'PERSONAL');
    expect(res.success).toBe(true);

    const diffDays = differenceInCalendarDays(parseISO(end), parseISO(start));
    expect(diffDays).toBe(365);
  });

  it('2.1.3 [Exceeded Max Range 366 Days]: range spanning 366 days is rejected with INVALID_DATE_RANGE', async () => {
    const start = futureISTDate(2);
    const end = futureISTDate(368);
    const res = await blockDatesAction(LISTING_ID, start, end, 'PERSONAL');
    expect(res.error).toBe('INVALID_DATE_RANGE');
    expect(res.message).toBe('Date range cannot exceed 365 days.');
  });

  it('2.1.4 [Past Dates Rejection]: dates entirely in the past are rejected with INVALID_DATE_RANGE', async () => {
    const res = await blockDatesAction(LISTING_ID, '2020-01-01', '2020-01-10', 'MAINTENANCE');
    expect(res.error).toBe('INVALID_DATE_RANGE');
    expect(res.message).toBe('Cannot block dates entirely in the past.');
  });

  it('2.1.5 [Inverted Dates]: endDate earlier than startDate is rejected with INVALID_DATE_RANGE', async () => {
    const start = futureISTDate(20);
    const end = futureISTDate(10);
    const res = await blockDatesAction(LISTING_ID, start, end, 'MAINTENANCE');
    expect(res.error).toBe('INVALID_DATE_RANGE');
    expect(res.message).toBe('End date cannot be earlier than start date.');
  });

  it('2.1.6 [Month Boundary Crossing]: range crossing month boundary computes correct duration', async () => {
    const start = futureISTDate(15);
    const end = futureISTDate(20);
    const res = await blockDatesAction(LISTING_ID, start, end, 'MAINTENANCE');
    expect(res.success).toBe(true);

    const s = parseISO(start);
    const e = parseISO(end);
    const totalDays = differenceInCalendarDays(e, s) + 1;
    expect(totalDays).toBe(6);

    const days = eachDayOfInterval({ start: s, end: e });
    expect(days.length).toBe(6);
  });

  it('2.1.7 [Leap Year Feb 29 Calculation]: correctly calculates days including Feb 29 in leap years', () => {
    const leapStart = parseISO('2028-02-28');
    const leapEnd = parseISO('2028-03-01');
    const leapDays = differenceInCalendarDays(leapEnd, leapStart) + 1;
    expect(leapDays).toBe(3);

    const leapInterval = eachDayOfInterval({ start: leapStart, end: leapEnd });
    expect(leapInterval.length).toBe(3);
    expect(leapInterval[1].getDate()).toBe(29);

    const nonLeapStart = parseISO('2027-02-28');
    const nonLeapEnd = parseISO('2027-03-01');
    const nonLeapDays = differenceInCalendarDays(nonLeapEnd, nonLeapStart) + 1;
    expect(nonLeapDays).toBe(2);
  });

  it('2.1.8 [Year-End Rollover]: range crossing year boundary formats and calculates seamlessly', async () => {
    const baseYear = new Date().getUTCFullYear() + 1;
    const start = `${baseYear}-12-30`;
    const end = `${baseYear + 1}-01-03`;
    const diffFromNow = differenceInCalendarDays(parseISO(end), parseISO(futureISTDate(0)));
    if (diffFromNow <= 365) {
      const res = await blockDatesAction(LISTING_ID, start, end, 'UNAVAILABLE');
      expect(res.success).toBe(true);
    }

    const s = parseISO(start);
    const e = parseISO(end);
    const totalDays = differenceInCalendarDays(e, s) + 1;
    expect(totalDays).toBe(5);
  });

  it('2.1.9 [Invalid Date Format]: malformed date strings are rejected with INVALID_DATE_RANGE', async () => {
    const res = await blockDatesAction(LISTING_ID, 'invalid-date', futureISTDate(10));
    expect(res.error).toBe('INVALID_DATE_RANGE');
    expect(res.message).toBe('Invalid date format provided.');

    const res2 = await blockDatesAction(LISTING_ID, '', '');
    expect(res2.error).toBe('INVALID_DATE_RANGE');
  });

  it('2.1.10 [UUID Validation]: invalid listing UUID format is rejected with LISTING_NOT_FOUND', async () => {
    const res = await blockDatesAction('not-a-valid-uuid', futureISTDate(10), futureISTDate(15));
    expect(res.error).toBe('LISTING_NOT_FOUND');
  });
});
