import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { futureISTDate } from '../helpers/ist-dates';

// Mock cookies for Server Actions
vi.mock('next/headers', () => ({
  cookies: vi.fn().mockImplementation(async () => ({
    get: vi.fn().mockReturnValue({ value: 'dummy-token' }),
  })),
}));

// Mock verifyAndParseToken for Server Actions
vi.mock('@/utils/jwt', () => ({
  verifyAndParseToken: vi.fn().mockResolvedValue({ sub: 'user-123', email: 'test@example.com' }),
}));

// Import endpoints under test
import { createBookingAction } from '@/app/actions/bookings';
import { GET as getQuoteHandler } from '@/app/api/payments/quote/route';
import { POST as postCheckoutHandler } from '@/app/api/payments/vehicle/checkout/route';

describe('Launch Mode Security Gate (Fail-Closed Enforcement)', () => {
  const originalEnv = process.env.LAUNCH_MODE;

  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    if (originalEnv !== undefined) {
      vi.stubEnv('LAUNCH_MODE', originalEnv);
    } else {
      delete process.env.LAUNCH_MODE;
    }
  });

  describe('1. createBookingAction Server Action', () => {
    it('rejects when LAUNCH_MODE is unset', async () => {
      vi.stubEnv('LAUNCH_MODE', undefined as unknown as string);
      delete process.env.LAUNCH_MODE;

      const res = await createBookingAction({
        listingId: 'test-listing-id',
        startDate: futureISTDate(10),
        endDate: futureISTDate(14),
      });

      expect(res).toEqual({
        error: 'Direct online checkout is disabled. Please submit a booking enquiry.',
        code: 'CHECKOUT_DISABLED',
      });
    });

    it('rejects when LAUNCH_MODE is empty string', async () => {
      vi.stubEnv('LAUNCH_MODE', '');

      const res = await createBookingAction({
        listingId: 'test-listing-id',
        startDate: futureISTDate(10),
        endDate: futureISTDate(14),
      });

      expect(res).toEqual({
        error: 'Direct online checkout is disabled. Please submit a booking enquiry.',
        code: 'CHECKOUT_DISABLED',
      });
    });

    it('rejects when LAUNCH_MODE is ENQUIRY_ONLY', async () => {
      vi.stubEnv('LAUNCH_MODE', 'ENQUIRY_ONLY');

      const res = await createBookingAction({
        listingId: 'test-listing-id',
        startDate: futureISTDate(10),
        endDate: futureISTDate(14),
      });

      expect(res).toEqual({
        error: 'Direct online checkout is disabled. Please submit a booking enquiry.',
        code: 'CHECKOUT_DISABLED',
      });
    });

    it('permits progression past gate when LAUNCH_MODE is ONLINE_CHECKOUT', async () => {
      vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');

      // Passes the gate check; hits next validation (payment model), proving gate let it through
      const res = await createBookingAction({
        listingId: 'test-listing-id',
        startDate: futureISTDate(10),
        endDate: futureISTDate(14),
        paymentModel: 'PLATFORM_ESCROW' as any,
      });

      expect(res.code).toBe('INVALID_PAYMENT_MODEL');
    });
  });

  describe('2. GET /api/payments/quote', () => {
    const dummyReq = new NextRequest('http://localhost:3000/api/payments/quote?listingId=123&startDate=2026-12-01&endDate=2026-12-05');

    it('rejects with 403 when LAUNCH_MODE is unset', async () => {
      vi.stubEnv('LAUNCH_MODE', undefined as unknown as string);
      delete process.env.LAUNCH_MODE;

      const res = await getQuoteHandler(dummyReq);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.code).toBe('CHECKOUT_DISABLED');
      expect(json.message).toContain('Direct online checkout is disabled in enquiry mode');
    });

    it('rejects with 403 when LAUNCH_MODE is empty string', async () => {
      vi.stubEnv('LAUNCH_MODE', '');

      const res = await getQuoteHandler(dummyReq);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.code).toBe('CHECKOUT_DISABLED');
    });

    it('rejects with 403 when LAUNCH_MODE is ENQUIRY_ONLY', async () => {
      vi.stubEnv('LAUNCH_MODE', 'ENQUIRY_ONLY');

      const res = await getQuoteHandler(dummyReq);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.code).toBe('CHECKOUT_DISABLED');
    });

    it('permits progression past gate when LAUNCH_MODE is ONLINE_CHECKOUT', async () => {
      vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');

      const res = await getQuoteHandler(dummyReq);
      // Moves past gate: will return 400 or downstream validation rather than 403 CHECKOUT_DISABLED
      expect(res.status).not.toBe(403);
    });
  });

  describe('3. POST /api/payments/vehicle/checkout', () => {
    const makeReq = () =>
      new NextRequest('http://localhost:3000/api/payments/vehicle/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicleId: 'veh-1' }),
      });

    it('rejects with 403 when LAUNCH_MODE is unset', async () => {
      vi.stubEnv('LAUNCH_MODE', undefined as unknown as string);
      delete process.env.LAUNCH_MODE;

      const res = await postCheckoutHandler(makeReq());
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.code).toBe('CHECKOUT_DISABLED');
    });

    it('rejects with 403 when LAUNCH_MODE is empty string', async () => {
      vi.stubEnv('LAUNCH_MODE', '');

      const res = await postCheckoutHandler(makeReq());
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.code).toBe('CHECKOUT_DISABLED');
    });

    it('rejects with 403 when LAUNCH_MODE is ENQUIRY_ONLY', async () => {
      vi.stubEnv('LAUNCH_MODE', 'ENQUIRY_ONLY');

      const res = await postCheckoutHandler(makeReq());
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.code).toBe('CHECKOUT_DISABLED');
    });

    it('permits progression past gate when LAUNCH_MODE is ONLINE_CHECKOUT', async () => {
      vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');

      const res = await postCheckoutHandler(makeReq());
      // Fails on downstream auth or kill switch or body validation, NOT on CHECKOUT_DISABLED
      const json = await res.json();
      expect(json.code).not.toBe('CHECKOUT_DISABLED');
    });
  });
});
