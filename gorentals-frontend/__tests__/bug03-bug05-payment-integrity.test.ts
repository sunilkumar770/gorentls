import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST as webhookPost } from '../src/app/api/webhooks/razorpay/route';
import { POST as callbackPost } from '../src/app/api/razorpay/callback/route';
import { getSupabaseAdminClient } from '../src/lib/supabase';
import crypto from 'crypto';

vi.mock('../src/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn(),
}));

vi.mock('../src/lib/razorpay', () => ({
  getRazorpayKeys: vi.fn().mockReturnValue({
    keyId: 'rzp_test_123',
    keySecret: 'test_secret_456'
  })
}));

describe('Batch 1: BUG-03 & BUG-05 Payment Integrity Tests', () => {
  const secret = 'test_secret_456';
  let mockSupabase: any;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', secret);
    vi.stubEnv('RAZORPAY_KEY_SECRET', secret);

    mockSupabase = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      insert: vi.fn().mockResolvedValue({ error: null }),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      rpc: vi.fn().mockResolvedValue({ data: { success: true }, error: null })
    };

    (getSupabaseAdminClient as any).mockReturnValue(mockSupabase);
  });

  describe('BUG-03: Webhook Invoice Offload', () => {
    it('enqueues invoice generation to invoice_generation_jobs table instead of blocking synchronous generation', async () => {
      const payload = {
        event: 'payment.captured',
        created_at: 1720000000,
        payload: {
          payment: {
            entity: {
              id: 'pay_capture_123',
              order_id: 'order_123',
              amount: 50000,
              notes: {
                booking_id: 'booking-999',
                payment_kind: 'ADVANCE'
              }
            }
          }
        }
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

      let currentTable = '';
      mockSupabase.from.mockImplementation((tableName: string) => {
        currentTable = tableName;
        return mockSupabase;
      });

      // Setup lookup based on table
      mockSupabase.maybeSingle.mockImplementation(() => {
        if (currentTable === 'payments') {
          return Promise.resolve({ data: null, error: null });
        }
        if (currentTable === 'bookings') {
          return Promise.resolve({
            data: {
              id: 'booking-999',
              booking_status: 'PENDING_PAYMENT',
              status: 'PENDING_PAYMENT',
              remaining_amount: 0,
              listing: { owner_id: 'owner-1', title: 'Test Item' }
            },
            error: null
          });
        }
        return Promise.resolve({ data: null, error: null });
      });

      const req = new Request('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_unique_1'
        },
        body: rawBody
      });

      const res = await webhookPost(req);
      const resJson = await res.json();

      expect(res.status).toBe(200);
      expect(resJson.success).toBe(true);

      // Verify invoice_generation_jobs was inserted into
      expect(mockSupabase.from).toHaveBeenCalledWith('invoice_generation_jobs');
      expect(mockSupabase.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          booking_id: 'booking-999',
          status: 'PENDING'
        })
      );
    });
  });

  describe('BUG-05: Atomic Deduplication via processed_events', () => {
    it('webhook skips confirm_payment_and_booking if processed_events unique violation (code 23505) occurs', async () => {
      const payload = {
        event: 'payment.captured',
        created_at: 1720000000,
        payload: {
          payment: {
            entity: {
              id: 'pay_duplicate_456',
              order_id: 'order_456',
              amount: 50000,
              notes: {
                booking_id: 'booking-888',
                payment_kind: 'ADVANCE'
              }
            }
          }
        }
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

      mockSupabase.maybeSingle.mockResolvedValue({
        data: {
          id: 'booking-888',
          booking_status: 'PENDING_PAYMENT',
          status: 'PENDING_PAYMENT',
          listing: { owner_id: 'owner-1' }
        },
        error: null
      });

      // Simulate processed_events unique violation (concurrent execution from callback route)
      mockSupabase.insert.mockImplementation((record: any) => {
        if (record && record.event_id) {
          // webhook_events table succeeds
          return Promise.resolve({ error: null });
        }
        if (record && record.razorpay_payment_id === 'pay_duplicate_456') {
          // processed_events table detects race condition
          return Promise.resolve({ error: { code: '23505', message: 'duplicate key' } });
        }
        return Promise.resolve({ error: null });
      });

      const req = new Request('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_unique_2'
        },
        body: rawBody
      });

      const res = await webhookPost(req);
      expect(res.status).toBe(200);

      // RPC confirm_payment_and_booking MUST NOT be called because it was deduplicated
      expect(mockSupabase.rpc).not.toHaveBeenCalledWith(
        'confirm_payment_and_booking',
        expect.anything()
      );
    });

    it('callback route skips confirm_payment_and_booking if processed_events unique violation occurs', async () => {
      const orderId = 'order_callback_789';
      const paymentId = 'pay_callback_789';
      const signature = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

      const params = new URLSearchParams({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });

      mockSupabase.maybeSingle.mockResolvedValue({
        data: {
          id: 'booking-789',
          status: 'PENDING_PAYMENT',
          listing: { owner_id: 'owner-2' }
        },
        error: null
      });

      // Simulate processed_events already recorded by webhook
      mockSupabase.insert.mockImplementation((record: any) => {
        if (record && record.razorpay_payment_id === paymentId) {
          return Promise.resolve({ error: { code: '23505', message: 'duplicate key' } });
        }
        return Promise.resolve({ error: null });
      });

      const req = new Request('http://localhost:3000/api/razorpay/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });

      const res = await callbackPost(req as any);
      // Callback redirects to payment success with 303
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toContain('/payment/success?bookingId=booking-789');

      // RPC confirm_payment_and_booking MUST NOT be called a second time
      expect(mockSupabase.rpc).not.toHaveBeenCalledWith(
        'confirm_payment_and_booking',
        expect.anything()
      );
    });
  });
});
