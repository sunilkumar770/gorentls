// __tests__/track2-resilience-payment-hydration.test.ts
import React from 'react';
import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { render, screen, cleanup, act } from '@testing-library/react';

const TEST_RZP_KEY_ID = 'rzp_test_track2';
const TEST_RZP_SECRET = 'track2_secret_key_for_hmac_12345';

const mockRedirect = vi.fn((url: string) => {
  const err = new Error(`NEXT_REDIRECT:${url}`);
  (err as any).digest = `NEXT_REDIRECT;replace;${url};307`;
  throw err;
});

const mockRouterRefresh = vi.fn();
let mockSearchParamsString = '';

const mockSupabaseFrom = vi.fn();
const mockSupabaseRpc = vi.fn();
const mockGetLightweightUser = vi.fn();
const mockInvalidateSwrCache = vi.fn();
const mockRzpPaymentsFetch = vi.fn();

vi.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
  useRouter: () => ({
    refresh: mockRouterRefresh,
    push: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(mockSearchParamsString),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: any) =>
    React.createElement('a', { href, ...props }, children),
}));

vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
}));

vi.mock('@/components/ui/Logo', () => ({
  LogoMark: () => React.createElement('span', { 'data-testid': 'logo-mark' }),
}));

vi.mock('@/components/layout/Navbar', () => ({
  Navbar: () => React.createElement('nav'),
}));

vi.mock('@/components/layout/MobileTopBar', () => ({
  MobileTopBar: () => React.createElement('div'),
}));

vi.mock('@/components/layout/BottomNav', () => ({
  BottomNav: () => React.createElement('div'),
}));

vi.mock('@/components/ui/ErrorBoundary', () => ({
  ErrorBoundary: ({ children }: any) => React.createElement(React.Fragment, null, children),
}));

vi.mock('@/lib/swrCache', () => ({
  invalidateSwrCache: (...args: any[]) => mockInvalidateSwrCache(...args),
}));

vi.mock('@/lib/auth', () => ({
  getLightweightUser: (...args: any[]) => mockGetLightweightUser(...args),
}));

vi.mock('@/lib/razorpay', () => ({
  getRazorpayKeys: () => ({ keyId: TEST_RZP_KEY_ID, keySecret: TEST_RZP_SECRET }),
}));

vi.mock('razorpay', () => ({
  default: class MockRazorpay {
    payments = {
      fetch: (...args: any[]) => mockRzpPaymentsFetch(...args),
    };
  },
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: (...args: any[]) => mockSupabaseFrom(...args),
    rpc: (...args: any[]) => mockSupabaseRpc(...args),
  })),
}));

describe('Track 2: Frontend Resilience, /payment/failed, 3DS Race & IST Hydration', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.gorentls.com');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    mockSearchParamsString = '';
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  describe('1. Canonical IST Display Formatters (src/utils/dateIST.ts)', () => {
    it('formats UTC midnight-crossing ISO timestamps cleanly in IST and handles plain YYYY-MM-DD & invalid inputs', async () => {
      const dateMod = await import('@/utils/dateIST');
      const {
        formatISTDisplayDate,
        formatISTDisplayDateShort,
        formatISTTime,
        formatISTDateTime,
      } = dateMod as any;

      expect(typeof formatISTDisplayDate).toBe('function');
      expect(typeof formatISTDisplayDateShort).toBe('function');
      expect(typeof formatISTTime).toBe('function');
      expect(typeof formatISTDateTime).toBe('function');

      // 2026-12-13T19:00:00.000Z === 2026-12-14 00:30 IST (+05:30)
      const utcCrossIso = '2026-12-13T19:00:00.000Z';
      expect(formatISTDisplayDate(utcCrossIso)).toBe('14 Dec 2026');
      expect(formatISTDisplayDateShort(utcCrossIso)).toBe('14 Dec');
      expect(formatISTTime(utcCrossIso).toLowerCase()).toBe('12:30 am');
      expect(formatISTDateTime(utcCrossIso).toLowerCase()).toContain('14 dec 2026');
      expect(formatISTDateTime(utcCrossIso).toLowerCase()).toContain('12:30 am');

      // Plain calendar YYYY-MM-DD must not shift across timezones
      expect(formatISTDisplayDate('2026-12-14')).toBe('14 Dec 2026');
      expect(formatISTDisplayDateShort('2026-12-14')).toBe('14 Dec');

      // Null / undefined / invalid
      expect(formatISTDisplayDate(null)).toBe('—');
      expect(formatISTDisplayDate(undefined)).toBe('—');
      expect(formatISTDisplayDate('not-a-date')).toBe('—');
      expect(formatISTDisplayDateShort('')).toBe('—');
      expect(formatISTTime(null)).toBe('');
      expect(formatISTTime('invalid')).toBe('');
      expect(formatISTDateTime(undefined)).toBe('—');
    });
  });

  describe('2. Razorpay 3DS Callback Race, Array.isArray Guard & db_error bookingId', () => {
    function buildSignedCallbackReq(orderId: string, paymentId: string) {
      const signature = crypto
        .createHmac('sha256', TEST_RZP_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      const params = new URLSearchParams({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });

      return new NextRequest('https://www.gorentls.com/api/razorpay/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
    }

    it('redirects 303 to /payment/success when webhook already moved booking to PENDING or PENDING_OWNER_REVIEW', async () => {
      const { POST } = await import('@/app/api/razorpay/callback/route');

      for (const status of ['PENDING', 'PENDING_OWNER_REVIEW']) {
        mockSupabaseFrom.mockImplementation((table: string) => {
          if (table === 'bookings') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: `bkg-${status}`, status, listing: { owner_id: 'own-1' } },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {};
        });

        const res = await POST(buildSignedCallbackReq(`ord_${status}`, `pay_${status}`));
        expect(res.status).toBe(303);
        expect(res.headers.get('location')).toBe(
          `https://www.gorentls.com/payment/success?bookingId=bkg-${status}`
        );
      }
    });

    it('handles single-element array booking.listing without throwing and preserves bookingId on db_error', async () => {
      const { POST } = await import('@/app/api/razorpay/callback/route');

      mockRzpPaymentsFetch.mockResolvedValue({
        id: 'pay_arr_1',
        status: 'captured',
        amount: 250000,
      });

      mockSupabaseRpc.mockResolvedValue({
        data: null,
        error: { message: 'RPC timeout' },
      });

      const userSettingsEqSpy = vi.fn(() => ({
        maybeSingle: async () => ({ data: { auto_approve_bookings: false }, error: null }),
      }));

      mockSupabaseFrom.mockImplementation((table: string) => {
        if (table === 'bookings') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'bkg-arr-42',
                    status: 'PENDING_PAYMENT',
                    advance_amount: 2500,
                    remaining_amount: 0,
                    listing: [{ id: 'lst-1', owner_id: 'owner-from-array', title: 'Innova' }],
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'processed_events') {
          return {
            insert: async () => ({ error: null }),
            delete: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        if (table === 'payments') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        }
        if (table === 'user_settings') {
          return {
            select: () => ({ eq: userSettingsEqSpy }),
          };
        }
        return {};
      });

      const res = await POST(buildSignedCallbackReq('ord_arr_1', 'pay_arr_1'));
      expect(userSettingsEqSpy).toHaveBeenCalledWith('user_id', 'owner-from-array');
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(
        'https://www.gorentls.com/payment/failed?bookingId=bkg-arr-42&reason=db_error'
      );
    });
  });

  describe('3. Dedicated /payment/failed Page', () => {
    it('renders tailored copy & Retry Payment CTA for payment_failed with bookingId', async () => {
      mockSearchParamsString = 'bookingId=bkg-fail-99&reason=payment_failed';
      const { default: PaymentFailedPage } = await import('@/app/payment/failed/page');
      render(React.createElement(PaymentFailedPage));

      expect(screen.getByText('Payment Unsuccessful')).toBeTruthy();
      expect(screen.getByText('bkg-fail-99')).toBeTruthy();
      const retryLink = screen.getByRole('link', { name: /Retry Payment/i });
      expect(retryLink.getAttribute('href')).toBe('/checkout?booking_id=bkg-fail-99');
      expect(mockInvalidateSwrCache).toHaveBeenCalledWith('renter-bookings:');
    });

    it('renders db_error copy with Booking Reference and no blind Retry Payment CTA', async () => {
      mockSearchParamsString = 'bookingId=bkg-db-55&reason=db_error';
      const { default: PaymentFailedPage } = await import('@/app/payment/failed/page');
      render(React.createElement(PaymentFailedPage));

      expect(screen.getByText('Booking Confirmation Delayed')).toBeTruthy();
      expect(screen.getByText('bkg-db-55')).toBeTruthy();
      expect(screen.queryByRole('link', { name: /Retry Payment/i })).toBeNull();
    });

    it('renders signature_mismatch copy cleanly', async () => {
      mockSearchParamsString = 'reason=signature_mismatch';
      const { default: PaymentFailedPage } = await import('@/app/payment/failed/page');
      render(React.createElement(PaymentFailedPage));

      expect(screen.getByText('Payment Verification Failed')).toBeTruthy();
    });
  });

  describe('4. Root Error Boundary (src/app/error.tsx)', () => {
    it('renders role="alert" immediately with Try Again & Return Home (/), with zero auto-retry timer', async () => {
      vi.useFakeTimers();
      const mockReset = vi.fn();
      const { default: GlobalErrorBoundary } = await import('@/app/error');

      const err = Object.assign(new Error('Boom internal secret'), { digest: 'DIGEST-123' });
      render(React.createElement(GlobalErrorBoundary, { error: err, reset: mockReset }));

      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByRole('button', { name: /Try Again/i })).toBeTruthy();
      const homeLink = screen.getByRole('link', { name: /Return Home/i });
      expect(homeLink.getAttribute('href')).toBe('/');
      expect(screen.queryByRole('link', { name: /Return Dashboard/i })).toBeNull();

      await act(async () => {
        vi.advanceTimersByTime(10_000);
      });
      expect(mockReset).not.toHaveBeenCalled();
    });
  });

  describe('5. Dashboard Error Boundary (src/app/(dashboard)/error.tsx)', () => {
    it('hides raw error.message and safely renders error.digest', async () => {
      const { default: DashboardErrorBoundary } = await import('@/app/(dashboard)/error');
      const err = Object.assign(new Error('relation "secret_table" does not exist'), {
        digest: 'DASH-REF-999',
      });
      render(React.createElement(DashboardErrorBoundary, { error: err, reset: vi.fn() }));

      expect(screen.queryByText(/secret_table/i)).toBeNull();
      expect(screen.getByText(/DASH-REF-999/)).toBeTruthy();
      expect(screen.getByRole('alert')).toBeTruthy();
    });
  });

  describe('6. Protected Layout Redirect (src/app/(protected)/layout.tsx)', () => {
    it('redirects unauthenticated users to /login?clear=true without from=/protected', async () => {
      mockGetLightweightUser.mockResolvedValue(null);
      const { default: ProtectedLayout } = await import('@/app/(protected)/layout');

      await expect(
        ProtectedLayout({ children: React.createElement('div', null, 'child') })
      ).rejects.toThrow('NEXT_REDIRECT:/login?clear=true');

      expect(mockRedirect).toHaveBeenCalledWith('/login?clear=true');
      expect(mockRedirect).not.toHaveBeenCalledWith(expect.stringContaining('from=/protected'));
    });
  });
});
