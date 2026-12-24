import { describe, it, expect, vi, beforeEach } from 'vitest';
import { safeJsonLd } from '@/lib/utils';

const { mockFrom, mockRpc, mockRazorpayRefund } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockRazorpayRefund: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: mockFrom,
    rpc: mockRpc,
  }),
}));

vi.mock('@/lib/validateEnv', () => ({
  validateEnv: vi.fn(),
}));

vi.mock('@/lib/razorpay', () => ({
  getRazorpayKeys: () => ({ keyId: 'rzp_live_testkey', keySecret: 'secret_123' }),
}));

vi.mock('razorpay', () => ({
  default: class MockRazorpay {
    payments = { refund: mockRazorpayRefund };
    refunds = {
      fetch: vi.fn(async (id: string) => ({
        id,
        status: 'processed',
        payment_id: 'pay_456',
        currency: 'INR',
        amount: 150000,
      })),
    };
  },
}));

import { POST as refundRetryPost } from '@/app/api/jobs/refund-retry/route';

describe('PR A Launch Blockers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CRON_SECRET', 'test-cron-secret-12345');
    vi.stubEnv('ENABLE_REFUNDS', 'true');
  });

  it('safeJsonLd escapes </script> and HTML-significant characters to prevent stored XSS', () => {
    const payload = {
      name: 'Royal Enfield </script><script>alert("xss")</script> & More',
      description: 'Line\u2028Break\u2029End',
    };
    const serialized = safeJsonLd(payload);
    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('>');
    expect(serialized).not.toContain('&');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(serialized)).toEqual(payload);
  });

  it('refund-retry skips Razorpay when CAS lock returns 0 rows (concurrent worker already claimed)', async () => {
    const outboxRow = {
      id: 'outbox-1',
      booking_id: 'booking-1',
      payment_id: 'pay_123',
      amount: 1000,
      reason: 'Cancelled',
      retry_count: 0,
      rp_refund_id: null,
    };

    const makeSelectChain = (rows: any[]) => ({
      eq: vi.fn().mockImplementation((_col: string, val: string) => {
        if (val === 'PROCESSING') {
          return {
            or: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                order: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        return {
          or: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: rows, error: null }),
              }),
            }),
          }),
        };
      }),
    });

    mockFrom.mockImplementation(() => ({
      select: vi.fn().mockImplementation(() => makeSelectChain([outboxRow])),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            or: vi.fn().mockReturnValue({
              select: vi.fn().mockResolvedValue({ data: [], error: null }), // 0-row CAS miss!
            }),
          }),
        }),
      }),
    }));

    const req = new Request('http://localhost/api/jobs/refund-retry', {
      method: 'POST',
      headers: { 'x-cron-secret': 'test-cron-secret-12345' },
    });

    const res = await refundRetryPost(req);
    expect(res.status).toBe(200);
    expect(mockRazorpayRefund).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('refund-retry reuses persisted rp_refund_id without calling Razorpay a second time', async () => {
    const outboxRow = {
      id: 'outbox-2',
      booking_id: 'booking-2',
      payment_id: 'pay_456',
      amount: 1500,
      reason: 'Cancelled',
      retry_count: 1,
      rp_refund_id: 'rfnd_already_created',
    };

    mockRpc.mockResolvedValueOnce({ data: [{ applied: true, reason: 'COMPLETED' }], error: null });

    const makeSelectChain = (rows: any[]) => ({
      eq: vi.fn().mockImplementation((_col: string, val: string) => {
        if (val === 'PROCESSING') {
          return {
            or: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                order: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        return {
          or: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: rows, error: null }),
              }),
            }),
          }),
        };
      }),
    });

    let updateCalls = 0;
    mockFrom.mockImplementation(() => ({
      select: vi.fn().mockImplementation(() => makeSelectChain([outboxRow])),
      update: vi.fn().mockImplementation(() => {
        updateCalls += 1;
        if (updateCalls === 1) {
          // CAS lock succeeds with 1 row
          return {
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                or: vi.fn().mockReturnValue({
                  select: vi.fn().mockResolvedValue({ data: [{ id: outboxRow.id }], error: null }),
                }),
              }),
            }),
          };
        }
        // Final COMPLETED update (guarded by status=PROCESSING and claim_token)
        return {
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockResolvedValue({ data: [{ id: outboxRow.id }], error: null }),
              }),
            }),
          }),
        };
      }),
    }));

    const req = new Request('http://localhost/api/jobs/refund-retry', {
      method: 'POST',
      headers: { 'x-cron-secret': 'test-cron-secret-12345' },
    });

    const res = await refundRetryPost(req);
    expect(res.status).toBe(200);
    expect(mockRazorpayRefund).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('finalize_refund_claim_and_split', expect.objectContaining({
      p_rp_refund_id: 'rfnd_already_created',
    }));
  });
});
