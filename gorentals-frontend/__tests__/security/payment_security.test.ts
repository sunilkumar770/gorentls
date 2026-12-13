// gorentals-frontend/__tests__/security/payment_security.test.ts
// Comprehensive Security Regression Suite for Milestone 3: Payment Gateway & Financial Invariants
// Verifies:
// 1. Static Fallback Webhook Secret Removal (VULN-03)
// 2. Payment Order Substitution & Amount Verification Bypass Prevention (VULN-08)
// 3. Webhook Idempotency with Deterministic SHA-256 Event Hashing (VULN-08)
// 4. Vehicle Return Deposit Refund Payment ID Resolution & Fail-Closed Invariant (VULN-09 & R3.1)
// 5. Owner Turnover Calculation Status Invariant & Fail-Closed Error Handling (VULN-24 & VULN-20)
// 6. Fail-Closed Payout and Refund Cron Feature Flags (VULN-19 & R3.6)

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'crypto';

const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';


function createTestToken(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', TEST_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

// Mock next/headers
const mockCookieMap = new Map<string, string>();
const mockHeaderMap = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (mockCookieMap.has(name) ? { value: mockCookieMap.get(name)! } : undefined),
    set: (name: string, value: string) => mockCookieMap.set(name, value),
    delete: (name: string) => mockCookieMap.delete(name),
    getAll: () => Array.from(mockCookieMap.entries()).map(([name, value]) => ({ name, value })),
  })),
  headers: vi.fn(async () => ({
    get: (name: string) => mockHeaderMap.get(name.toLowerCase()) || null,
  })),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

// Mock database state
let mockBookingsTable: Record<string, any> = {};
let mockVehicleBookingsTable: Record<string, any> = {};
let mockPaymentsTable: any[] = [];
let mockProcessedEventsTable: any[] = [];
let mockWebhookEventsTable: any[] = [];
let mockTransactionalOutboxTable: any[] = [];
let mockLedgerJournalsTable: any[] = [];
let mockLedgerPostingsTable: any[] = [];
let mockOwnerTaxProfileTable: Record<string, any> = {};
let mockPayoutsTable: any[] = [];
let mockRefundOutboxTable: any[] = [];
let mockUserSettingsTable: Record<string, any> = {};

export let mockPayoutsError: any = null;
export let mockTaxProfileError: any = null;
export let mockRpcCalls: { procedure: string; params: any }[] = [];

function createMockSupabaseAdmin() {
  return {
    from: (table: string) => {
      const queryState: any = {
        filters: {} as Record<string, any>,
        inFilters: {} as Record<string, any[]>,
        gteFilters: {} as Record<string, any>,
        lteFilters: {} as Record<string, any>,
        selectFields: '*',
      };

      const builder: any = {
        select: vi.fn((fields?: string) => {
          queryState.selectFields = fields || '*';
          return builder;
        }),
        eq: vi.fn((col: string, val: any) => {
          queryState.filters[col] = val;
          return builder;
        }),
        in: vi.fn((col: string, vals: any[]) => {
          queryState.inFilters[col] = vals;
          return builder;
        }),
        gte: vi.fn((col: string, val: any) => {
          queryState.gteFilters[col] = val;
          return builder;
        }),
        lte: vi.fn((col: string, val: any) => {
          queryState.lteFilters[col] = val;
          return builder;
        }),
        lt: vi.fn((col: string, val: any) => {
          return builder;
        }),
        order: vi.fn(() => builder),
        limit: vi.fn(() => builder),
        maybeSingle: vi.fn(async () => {
          if (table === 'bookings') {
            const id = queryState.filters.id || queryState.filters.razorpay_order_id;
            const booking = id ? (mockBookingsTable[id] || Object.values(mockBookingsTable).find((b: any) => b.razorpay_order_id === id || b.id === id)) : null;
            return { data: booking || null, error: null };
          }
          if (table === 'vehicle_bookings') {
            const booking = mockVehicleBookingsTable[queryState.filters.id];
            return { data: booking || null, error: null };
          }
          if (table === 'payments') {
            const p = mockPaymentsTable.find((pay) => {
              if (queryState.filters.razorpay_payment_id && pay.razorpay_payment_id !== queryState.filters.razorpay_payment_id) return false;
              if (queryState.filters.booking_id && pay.booking_id !== queryState.filters.booking_id) return false;
              return true;
            });
            return { data: p || null, error: null };
          }
          if (table === 'owner_tax_profile') {
            if (mockTaxProfileError) return { data: null, error: mockTaxProfileError };
            const profile = mockOwnerTaxProfileTable[queryState.filters.user_id];
            return { data: profile || null, error: null };
          }
          if (table === 'user_settings') {
            const s = mockUserSettingsTable[queryState.filters.user_id];
            return { data: s || { auto_approve_bookings: false }, error: null };
          }
          if (table === 'users') {
            return { data: { id: queryState.filters.id, user_type: 'OWNER', is_active: true }, error: null };
          }
          return { data: null, error: null };
        }),
        single: vi.fn(async () => {
          if (table === 'ledger_journals' && mockLedgerJournalsTable.length > 0) {
            return { data: mockLedgerJournalsTable[mockLedgerJournalsTable.length - 1], error: null };
          }
          if (table === 'transactional_outbox' && mockTransactionalOutboxTable.length > 0) {
            return { data: mockTransactionalOutboxTable[mockTransactionalOutboxTable.length - 1], error: null };
          }
          return { data: { id: 'single_mock_id' }, error: null };
        }),
        insert: vi.fn((record: any) => {
          const records = Array.isArray(record) ? record : [record];
          if (table === 'processed_events') {
            for (const r of records) {
              const duplicate = mockProcessedEventsTable.find((p) => p.razorpay_payment_id === r.razorpay_payment_id);
              if (duplicate) {
                return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
              }
              mockProcessedEventsTable.push(r);
            }
            return { data: record, error: null };
          }
          if (table === 'webhook_events') {
            for (const r of records) {
              const duplicate = mockWebhookEventsTable.find((w) => w.event_id === r.event_id);
              if (duplicate) {
                return { error: { code: '23505', message: 'duplicate key' } };
              }
              mockWebhookEventsTable.push(r);
            }
            return { data: record, error: null };
          }
          if (table === 'transactional_outbox') {
            for (const r of records) {
              const duplicate = mockTransactionalOutboxTable.find((o) => o.idempotency_key === r.idempotency_key);
              if (duplicate) {
                return {
                  select: vi.fn(() => ({
                    single: vi.fn(async () => ({ data: null, error: { code: '23505', message: 'duplicate idempotency_key' } })),
                  })),
                  error: { code: '23505', message: 'duplicate idempotency_key' },
                };
              }
              const newEntry = { id: `outbox_${mockTransactionalOutboxTable.length + 1}`, ...r };
              mockTransactionalOutboxTable.push(newEntry);
            }
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: mockTransactionalOutboxTable[mockTransactionalOutboxTable.length - 1], error: null })),
              })),
              error: null,
            };
          }
          if (table === 'ledger_journals') {
            for (const r of records) {
              mockLedgerJournalsTable.push({ id: `journal_${mockLedgerJournalsTable.length + 1}`, ...r });
            }
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: mockLedgerJournalsTable[mockLedgerJournalsTable.length - 1], error: null })),
              })),
              error: null,
            };
          }
          if (table === 'ledger_postings') {
            for (const r of records) {
              mockLedgerPostingsTable.push(r);
            }
            return { data: record, error: null };
          }
          return {
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: { id: 'mock_ins_id' }, error: null })),
            })),
            error: null,
          };
        }),
        update: vi.fn((patch: any) => {
          if (table === 'vehicle_bookings' && queryState.filters.id) {
            const b = mockVehicleBookingsTable[queryState.filters.id];
            if (b) Object.assign(b, patch);
          }
          if (table === 'bookings' && queryState.filters.id) {
            const b = mockBookingsTable[queryState.filters.id];
            if (b) Object.assign(b, patch);
          }
          return { data: patch, error: null };
        }),
        then: vi.fn((resolve: any) => {
          if (table === 'payouts') {
            if (mockPayoutsError) {
              return resolve({ data: null, error: mockPayoutsError });
            }
            let list = [...mockPayoutsTable];
            if (queryState.filters.owner_id) {
              list = list.filter((p) => p.owner_id === queryState.filters.owner_id);
            }
            if (queryState.inFilters.status) {
              list = list.filter((p) => queryState.inFilters.status.includes(p.status));
            }
            return resolve({ data: list, error: null });
          }
          return resolve({ data: [], error: null });
        }),
      };
      return builder;
    },
    rpc: vi.fn(async (procedure: string, params: any) => {
      mockRpcCalls.push({ procedure, params });
      return { data: { success: true }, error: null };
    }),
  };
}

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => createMockSupabaseAdmin(),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => createMockSupabaseAdmin(),
}));

// Mock Razorpay instance for payments.fetch / orders.create
export const mockRzpPaymentsFetch = vi.fn().mockImplementation(async (paymentId: string) => ({
  id: paymentId,
  status: 'captured',
  amount: 50000, // 500.00 INR = 50,000 paise
  currency: 'INR',
  order_id: 'order_correct_123',
}));

vi.mock('razorpay', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      payments: {
        fetch: mockRzpPaymentsFetch,
        refund: vi.fn().mockResolvedValue({ id: 'rfnd_rzp_mock', status: 'processed' }),
      },
      orders: {
        create: vi.fn().mockImplementation(async (payload) => ({
          id: 'order_rzp_mock',
          amount: payload.amount,
          currency: 'INR',
        })),
      },
    })),
  };
});

// Mock getCurrentUser from '@/lib/auth'
export let mockCurrentUser: any = null;
vi.mock('@/lib/auth', () => ({
  getCurrentUser: vi.fn(async () => mockCurrentUser),
  clearAuthCache: vi.fn(),
}));

// Mock compliance gate service
vi.mock('@/services/complianceGate', () => ({
  ComplianceGateService: {
    getActiveMode: vi.fn(async () => 'active'),
  },
}));

// Mock outboxWorker
vi.mock('@/lib/payments/outboxWorker', () => ({
  processPaymentCapturedEvent: vi.fn(async () => ({ success: true })),
}));

// Mock cronAuth
vi.mock('@/lib/cronAuth', () => ({
  verifyCronSecret: vi.fn(() => true),
}));

// Mock validateEnv
vi.mock('@/lib/validateEnv', () => ({
  validateEnv: vi.fn(),
}));


beforeEach(() => {
  vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-m3-sec.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key-m3-sec');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-m3-sec');
  vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_demo');
  vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_demo');
  vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');
  vi.stubEnv('CRON_SECRET', 'mock_cron_secret');
});

describe('Milestone 3: Payment Gateway & Financial Invariants Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBookingsTable = {};
    mockVehicleBookingsTable = {};
    mockPaymentsTable = [];
    mockProcessedEventsTable = [];
    mockWebhookEventsTable = [];
    mockTransactionalOutboxTable = [];
    mockLedgerJournalsTable = [];
    mockLedgerPostingsTable = [];
    mockOwnerTaxProfileTable = {};
    mockPayoutsTable = [];
    mockRefundOutboxTable = [];
    mockUserSettingsTable = {};
    mockPayoutsError = null;
    mockTaxProfileError = null;
    mockRpcCalls = [];
    mockCurrentUser = null;
    delete process.env.ENABLE_PAYOUTS;
    delete process.env.ENABLE_REFUNDS;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET_PRIMARY;
    delete process.env.RAZORPAY_WEBHOOK_SECRET_SECONDARY;
    delete process.env.RAZORPAY_WEBHOOK_SECRET_CURRENT;
    delete process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS;
  });

  describe('1. Static Fallback Webhook Secret Removal (VULN-03)', () => {
    it('1.1 verifyWebhookSignature throws an Error if no webhook secret is configured', async () => {
      const { RazorpayRouteClient } = await import('@/lib/payments/razorpayClient');
      const client = new RazorpayRouteClient();

      // Ensure all webhook secret env vars are unset
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
      delete process.env.RAZORPAY_WEBHOOK_SECRET_CURRENT;
      delete process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS;

      expect(() => {
        client.verifyWebhookSignature('{"event":"payment.captured"}', 'dummy_signature');
      }).toThrow(/Razorpay webhook secret is not configured/i);
    });

    it('1.2 verifyWebhookSignature rejects signatures signed with sandbox fallback secret', async () => {
      const { RazorpayRouteClient } = await import('@/lib/payments/razorpayClient');
      const client = new RazorpayRouteClient();

      const rawBody = JSON.stringify({ event: 'payment.captured', id: 'pay_123' });
      // Attacker calculates HMAC signature using the removed static fallback secret
      const forgedSignature = crypto
        .createHmac('sha256', 'sandbox_test_webhook_secret_key_123')
        .update(rawBody)
        .digest('hex');

      // Set a genuine production secret in env
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'actual_production_secret_key_99999');

      const isValid = client.verifyWebhookSignature(rawBody, forgedSignature);
      expect(isValid).toBe(false);
    });

    it('1.3 verifyWebhookSignature accepts valid signature with configured secret', async () => {
      const { RazorpayRouteClient } = await import('@/lib/payments/razorpayClient');
      const client = new RazorpayRouteClient();

      const secret = 'valid_production_webhook_secret_abc123';
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', secret);

      const rawBody = JSON.stringify({ event: 'payment.captured', id: 'pay_legit_456' });
      const validSignature = crypto
        .createHmac('sha256', secret)
        .update(rawBody)
        .digest('hex');

      const isValid = client.verifyWebhookSignature(rawBody, validSignature);
      expect(isValid).toBe(true);
    });
  });

  describe('2. Payment Order Substitution & Idempotency in confirmPaymentAction (VULN-08)', () => {
    it('2.1 rejects payment confirmation when order ID does not match booking.razorpay_order_id', async () => {
      const { confirmPaymentAction } = await import('@/app/actions/payments');

      const renterId = 'renter-uuid-1111';
      mockCurrentUser = { id: renterId, role: 'RENTER' };

      const bookingId = 'booking-uuid-2222';
      mockBookingsTable[bookingId] = {
        id: bookingId,
        renter_id: renterId,
        razorpay_order_id: 'order_legit_original_111',
        advance_amount: 500,
        booking_status: 'PENDING_PAYMENT',
        listing: { owner_id: 'owner-uuid-999' },
      };

      vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');

      // Attacker provides an order ID that was created for a different booking
      const substitutedOrderId = 'order_attacker_substituted_999';
      const paymentId = 'pay_test_123';
      const sig = crypto
        .createHmac('sha256', 'mock_key_secret')
        .update(`${substitutedOrderId}|${paymentId}`)
        .digest('hex');

      await expect(
        confirmPaymentAction({
          bookingId,
          paymentKind: 'ADVANCE',
          razorpayOrderId: substitutedOrderId, // TAMPERED ORDER ID
          razorpayPaymentId: paymentId,
          razorpaySignature: sig,
        })
      ).rejects.toThrow(/order/i);

      // Verify stored procedure was NOT called
      expect(mockRpcCalls.length).toBe(0);
    });

    it('2.2 records idempotency into processed_events and prevents duplicate processing', async () => {
      const { confirmPaymentAction } = await import('@/app/actions/payments');

      const renterId = 'renter-uuid-1111';
      mockCurrentUser = { id: renterId, role: 'RENTER' };

      const bookingId = 'booking-uuid-3333';
      const legitOrderId = 'order_legit_333';
      mockBookingsTable[bookingId] = {
        id: bookingId,
        renter_id: renterId,
        razorpay_order_id: legitOrderId,
        advance_amount: 500,
        booking_status: 'PENDING_PAYMENT',
        listing: { owner_id: 'owner-uuid-999' },
      };

      vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');

      const paymentId = 'pay_idempotent_test_456';
      const sig = crypto
        .createHmac('sha256', 'mock_key_secret')
        .update(`${legitOrderId}|${paymentId}`)
        .digest('hex');

      // First run succeeds
      const res1 = await confirmPaymentAction({
        bookingId,
        paymentKind: 'ADVANCE',
        razorpayOrderId: legitOrderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: sig,
      });

      expect(res1.error).toBeUndefined();
      expect(mockProcessedEventsTable.some((p) => p.razorpay_payment_id === paymentId)).toBe(true);

      // Second run detects duplicate in processed_events
      const res2 = await confirmPaymentAction({
        bookingId,
        paymentKind: 'ADVANCE',
        razorpayOrderId: legitOrderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: sig,
      });

      // Should handle duplicate gracefully without re-invoking RPC
      expect(mockRpcCalls.filter((c) => c.procedure === 'confirm_payment_and_booking').length).toBe(1);
    });
  });

  describe('3. Webhook Order ID & Amount Verification in webhooks/razorpay/route.ts (VULN-08)', () => {
    it('3.1 rejects webhook with 400 when paymentEntity.order_id does not match booking.razorpay_order_id', async () => {
      const { POST: razorpayWebhookHandler } = await import('@/app/api/webhooks/razorpay/route');

      const webhookSecret = 'test_webhook_secret_key_route';
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', webhookSecret);

      const bookingId = 'booking-webhook-order-test';
      mockBookingsTable[bookingId] = {
        id: bookingId,
        razorpay_order_id: 'order_authoritative_in_db_123',
        advance_amount: 500,
        booking_status: 'PENDING_PAYMENT',
      };

      // Attacker attempts to apply payment from a different order
      const payload = {
        event: 'payment.captured',
        created_at: 1700000000,
        payload: {
          payment: {
            entity: {
              id: 'pay_sub_order_999',
              order_id: 'order_attacker_fake_456', // MISMATCHED ORDER ID
              amount: 50000, // 500 INR in paise
              notes: {
                booking_id: bookingId,
                payment_kind: 'ADVANCE',
              },
            },
          },
        },
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');

      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_order_mismatch_1',
        },
        body: rawBody,
      });

      const res = await razorpayWebhookHandler(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/order/i);

      // Invariant: confirm_payment_and_booking RPC MUST NOT be called
      expect(mockRpcCalls.filter((c) => c.procedure === 'confirm_payment_and_booking').length).toBe(0);
    });

    it('3.2 rejects webhook with 400 when paid amount in paise is less than expected advance amount', async () => {
      const { POST: razorpayWebhookHandler } = await import('@/app/api/webhooks/razorpay/route');

      const webhookSecret = 'test_webhook_secret_key_route';
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', webhookSecret);

      const bookingId = 'booking-webhook-amount-test';
      const orderId = 'order_authoritative_match_789';
      mockBookingsTable[bookingId] = {
        id: bookingId,
        razorpay_order_id: orderId,
        advance_amount: 500, // 500 INR = 50,000 paise
        booking_status: 'PENDING_PAYMENT',
      };

      // Attacker paid ₹1 (100 paise) instead of ₹500 (50,000 paise)
      const payload = {
        event: 'payment.captured',
        created_at: 1700000001,
        payload: {
          payment: {
            entity: {
              id: 'pay_underpaid_111',
              order_id: orderId, // Matching order ID
              amount: 100, // UNDERPAID: 100 paise instead of 50,000
              notes: {
                booking_id: bookingId,
                payment_kind: 'ADVANCE',
              },
            },
          },
        },
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');

      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_underpay_1',
        },
        body: rawBody,
      });

      const res = await razorpayWebhookHandler(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/amount/i);

      // Invariant: confirm_payment_and_booking RPC MUST NOT be called
      expect(mockRpcCalls.filter((c) => c.procedure === 'confirm_payment_and_booking').length).toBe(0);
    });
  });

  describe('4. Deterministic Webhook Idempotency in razorpay-vehicle/route.ts (VULN-08)', () => {
    it('4.1 computes deterministic SHA-256 hash when event ID is absent and deduplicates replays', async () => {
      const { POST: vehicleWebhookHandler } = await import('@/app/api/webhooks/razorpay-vehicle/route');

      const secret = 'valid_vehicle_webhook_secret';
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', secret);

      // Payload missing both 'x-razorpay-event-id' header and payload.id
      const payload = {
        event: 'payment.captured',
        entity: { id: 'pay_vehicle_captured_1' },
      };
      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

      // First webhook post
      const req1 = new NextRequest('http://localhost:3000/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          // Omitting x-razorpay-event-id
        },
        body: rawBody,
      });

      const res1 = await vehicleWebhookHandler(req1);
      const data1 = await res1.json();
      expect(res1.status).toBe(200);
      expect(data1.eventId).toBeDefined();
      expect(data1.eventId).not.toMatch(/^evt_[0-9a-f]{16}$/); // Not random 8 bytes

      // Expected deterministic SHA-256 hash of rawBody
      const expectedSha256 = crypto.createHash('sha256').update(rawBody).digest('hex');
      expect(data1.eventId).toBe(`evt_${expectedSha256}`);

      // Second webhook post with identical body (replay attack or gateway retry)
      const req2 = new NextRequest('http://localhost:3000/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
        },
        body: rawBody,
      });

      const res2 = await vehicleWebhookHandler(req2);
      const data2 = await res2.json();
      expect(res2.status).toBe(200);
      expect(data2.duplicate).toBe(true);
      expect(data2.eventId).toBe(`evt_${expectedSha256}`);
    });
  });

  describe('5. Vehicle Return Deposit Refund & Fail-Closed Invariants (VULN-09 & R3.1)', () => {
    it('5.1 passes valid payment ID (not payment_order_id) to initiateRefund and fails closed on error', async () => {
      const { POST: vehicleReturnHandler } = await import('@/app/api/payments/vehicle/return/route');
      const { razorpayRouteClient } = await import('@/lib/payments/razorpayClient');

      const ownerId = 'owner-uuid-4444';
      const token = createTestToken({ sub: ownerId, role: 'OWNER' });

      const bookingId = 'vehicle-booking-uuid-5555';
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'HANDED_OVER',
        security_deposit_paise: 100000, // Rs 1,000 deposit
        payment_order_id: 'order_vehicle_test_999', // Order ID (starts with order_)
        payment_id: 'pay_vehicle_real_valid_888', // Real Payment ID (starts with pay_)
      };

      let capturedPaymentIdPassed = '';
      vi.spyOn(razorpayRouteClient, 'initiateRefund').mockImplementation(async (params) => {
        capturedPaymentIdPassed = params.paymentId;
        // Simulate gateway network error or timeout
        throw new Error('Razorpay refund gateway timeout');
      });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/return', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId,
          claimRaised: false,
        }),
      });

      const res = await vehicleReturnHandler(req);

      // Invariant R3.1: Must FAIL CLOSED with status 500 when gateway refund fails
      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toMatch(/refund/i);

      // Verify that initiateRefund received the genuine payment_id ('pay_...'), NOT 'order_...'
      expect(capturedPaymentIdPassed).toBe('pay_vehicle_real_valid_888');
      expect(capturedPaymentIdPassed).not.toMatch(/^order_/);

      // Invariant R3.1: NO ledger journals should be created on failure
      expect(mockLedgerJournalsTable.length).toBe(0);

      // Invariant R3.1: Booking status must NOT transition to COMPLETED
      expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('HANDED_OVER');
    });

    it('5.2 fails closed when undisputed partial refund fails in damage claim scenario', async () => {
      const { POST: vehicleReturnHandler } = await import('@/app/api/payments/vehicle/return/route');
      const { razorpayRouteClient } = await import('@/lib/payments/razorpayClient');

      const ownerId = 'owner-uuid-4444';
      const token = createTestToken({ sub: ownerId, role: 'OWNER' });

      const bookingId = 'vehicle-booking-uuid-claim-6666';
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'HANDED_OVER',
        security_deposit_paise: 100000, // Rs 1,000 deposit
        payment_order_id: 'order_vehicle_claim_777',
        payment_id: 'pay_vehicle_claim_real_666',
      };

      vi.spyOn(razorpayRouteClient, 'initiateRefund').mockImplementation(async () => {
        throw new Error('Partial refund rejected by bank');
      });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/return', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId,
          claimRaised: true,
          damageClaimPaise: 40000, // Rs 400 claim, Rs 600 undisputed refund
        }),
      });

      const res = await vehicleReturnHandler(req);
      expect(res.status).toBe(500);

      // Invariant: No damage claim journal posted, status remains HANDED_OVER
      expect(mockLedgerJournalsTable.length).toBe(0);
      expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('HANDED_OVER');
    });
  });

  describe('6. Owner Turnover Calculation Status Invariant & Fail-Closed (VULN-24 & VULN-20)', () => {
    it('6.1 includes SUCCESS status in payouts query and aggregates correctly', async () => {
      const { GET: turnoverHandler } = await import('@/app/api/owner/kyc/turnover/route');

      const ownerId = 'owner-uuid-turnover-1';
      mockCurrentUser = { id: ownerId, role: 'OWNER' };

      mockOwnerTaxProfileTable[ownerId] = {
        gst_status: 'unregistered',
        gstin: null,
      };

      // Seed payouts including 'SUCCESS'
      mockPayoutsTable = [
        { owner_id: ownerId, gross_amount: 50000, status: 'COMPLETED', created_at: new Date().toISOString() },
        { owner_id: ownerId, gross_amount: 150000, status: 'SUCCESS', created_at: new Date().toISOString() },
        { owner_id: ownerId, gross_amount: 30000, status: 'PAID', created_at: new Date().toISOString() },
      ];

      const res = await turnoverHandler();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      // Cumulative turnover must include the 150,000 from 'SUCCESS' status: 50,000 + 150,000 + 30,000 = 230,000
      expect(data.totalTurnover).toBe(230000);
    });

    it('6.2 fails closed with 500 when payouts query encounters database error', async () => {
      const { GET: turnoverHandler } = await import('@/app/api/owner/kyc/turnover/route');

      const ownerId = 'owner-uuid-turnover-2';
      mockCurrentUser = { id: ownerId, role: 'OWNER' };

      mockOwnerTaxProfileTable[ownerId] = {
        gst_status: 'unregistered',
      };

      // Simulate database error
      mockPayoutsError = { message: 'Connection to postgres failed', code: 'ECONNREFUSED' };

      const res = await turnoverHandler();

      // Invariant R3.1 & VULN-20: Must fail closed with 500, never return synthetic zero turnover
      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.success).toBe(false);
      expect(data.error).toBeDefined();
    });
  });

  describe('7. Fail-Closed Feature Flags in Background Cron Engines (VULN-19 & R3.6)', () => {
    it('7.1 payout-engine fails closed when ENABLE_PAYOUTS is unset or !== true', async () => {
      const { POST: payoutEngineHandler } = await import('@/app/api/jobs/payout-engine/route');

      delete process.env.ENABLE_PAYOUTS; // Unset in production

      const req = new NextRequest('http://localhost:3000/api/jobs/payout-engine', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer mock_cron_secret',
        },
      });

      const res = await payoutEngineHandler(req);
      const data = await res.json();

      // Invariant R3.6: Must be disabled by default when unset
      expect(data.message).toMatch(/disabled/i);
    });

    it('7.2 refund-retry fails closed when ENABLE_REFUNDS is unset or !== true', async () => {
      const { POST: refundRetryHandler } = await import('@/app/api/jobs/refund-retry/route');

      delete process.env.ENABLE_REFUNDS; // Unset in production

      const req = new NextRequest('http://localhost:3000/api/jobs/refund-retry', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer mock_cron_secret',
        },
      });

      const res = await refundRetryHandler(req);
      const data = await res.json();

      // Invariant R3.6: Must be disabled by default when unset
      expect(data.message).toMatch(/disabled/i);
    });
  });
});
