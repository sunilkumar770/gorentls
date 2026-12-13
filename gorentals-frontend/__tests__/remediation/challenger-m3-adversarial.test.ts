// gorentals-frontend/__tests__/remediation/challenger-m3-adversarial.test.ts
// ============================================================================
// Milestone 3 Adversarial Empirical Challenge Suite: Payment Gateway & Financial Invariants
// Author: Challenger M3 Sec 2 (teamwork_challenger)
//
// Verification Scope:
// 1. Concurrency Stress Testing: Race conditions on confirmPaymentAction processed_events deduplication
// 2. Financial Amount Boundary Testing: Zero, negative, fractional, off-by-one, overflow amounts (R3.4)
// 3. Order ID Substitution & Cross-Renter Spoofing Vectors (VULN-08)
// 4. Webhook Idempotency & Replay Attack Resiliency with Deterministic SHA-256 Hashing (VULN-08)
// 5. Fail-Closed Error Handling in Vehicle Return & Owner Turnover (VULN-09, VULN-20, VULN-24, R3.1)
// 6. Strict Fail-Closed Feature Flag Invariants (VULN-19, R3.6)
// ============================================================================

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

let mockPayoutsError: any = null;
let mockTaxProfileError: any = null;
let mockRpcCalls: { procedure: string; params: any }[] = [];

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
        lt: vi.fn(() => builder),
        order: vi.fn(() => builder),
        limit: vi.fn(() => builder),
        maybeSingle: vi.fn(async () => {
          if (table === 'bookings') {
            const id = queryState.filters.id || queryState.filters.razorpay_order_id;
            const booking = id
              ? mockBookingsTable[id] || Object.values(mockBookingsTable).find((b: any) => b.razorpay_order_id === id || b.id === id)
              : null;
            return { data: booking ? JSON.parse(JSON.stringify(booking)) : null, error: null };
          }
          if (table === 'vehicle_bookings') {
            const booking = mockVehicleBookingsTable[queryState.filters.id];
            return { data: booking ? JSON.parse(JSON.stringify(booking)) : null, error: null };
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
          const updateBuilder = {
            eq: vi.fn((field: string, val: any) => {
              if (table === 'vehicle_bookings' && field === 'id') {
                const b = mockVehicleBookingsTable[val];
                if (b) Object.assign(b, patch);
              }
              if (table === 'bookings' && field === 'id') {
                const b = mockBookingsTable[val];
                if (b) Object.assign(b, patch);
              }
              return Promise.resolve({ data: patch, error: null });
            }),
            then: (resolve: any) => resolve({ data: patch, error: null }),
          };
          return updateBuilder;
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

let mockRzpPaymentsFetch = vi.fn().mockImplementation(async (paymentId: string) => ({
  id: paymentId,
  status: 'captured',
  amount: 50000,
  currency: 'INR',
  order_id: 'order_correct_123',
}));

vi.mock('razorpay', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      payments: {
        fetch: (...args: any[]) => mockRzpPaymentsFetch(args[0]),
        refund: vi.fn().mockResolvedValue({ id: 'rfnd_rzp_mock', status: 'processed' }),
      },
      orders: {
        create: vi.fn().mockImplementation(async (payload: any) => ({
          id: 'order_rzp_mock',
          amount: payload.amount,
          currency: 'INR',
        })),
      },
    })),
  };
});

let mockCurrentUser: any = null;
vi.mock('@/lib/auth', () => ({
  getCurrentUser: vi.fn(async () => mockCurrentUser),
  clearAuthCache: vi.fn(),
}));

vi.mock('@/services/complianceGate', () => ({
  ComplianceGateService: {
    getActiveMode: vi.fn(async () => 'active'),
  },
}));

vi.mock('@/lib/payments/outboxWorker', () => ({
  processPaymentCapturedEvent: vi.fn(async () => ({ success: true })),
}));

vi.mock('@/lib/cronAuth', () => ({
  verifyCronSecret: vi.fn(() => true),
}));

vi.mock('@/lib/validateEnv', () => ({
  validateEnv: vi.fn(),
}));


beforeEach(() => {
  vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-m3-challenger2.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key-m3-challenger2');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-m3-challenger2');
  vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_demo');
  vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_demo');
  vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');
  vi.stubEnv('CRON_SECRET', 'mock_cron_secret');
});

describe('Milestone 3 Empirical Adversarial Stress Suite (Challenger M3 Sec 2)', () => {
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

  // ==========================================================================
  // Section 1: Concurrency Stress on confirmPaymentAction processed_events
  // ==========================================================================
  describe('1. Concurrency Stress on confirmPaymentAction processed_events Deduplication', () => {
    it('1.1 50 concurrent requests for same payment ID execute RPC exactly once and deduplicate 49 times', async () => {
      const { confirmPaymentAction } = await import('@/app/actions/payments');

      const renterId = 'renter-stress-concurrent-1';
      mockCurrentUser = { id: renterId, role: 'RENTER' };

      const bookingId = 'booking-stress-concurrent-1';
      const orderId = 'order_stress_concurrent_100';
      const paymentId = 'pay_stress_concurrent_200';

      mockBookingsTable[bookingId] = {
        id: bookingId,
        renter_id: renterId,
        razorpay_order_id: orderId,
        advance_amount: 500,
        booking_status: 'PENDING_PAYMENT',
        listing: { owner_id: 'owner-uuid-111', title: 'Stress Camera' },
      };

      vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');

      const validSig = crypto
        .createHmac('sha256', 'mock_key_secret')
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      mockRzpPaymentsFetch = vi.fn().mockResolvedValue({
        id: paymentId,
        status: 'captured',
        amount: 50000,
        currency: 'INR',
        order_id: orderId,
      });

      // Fire 50 concurrent payment confirmation calls simultaneously
      const concurrencyLevel = 50;
      const promises = Array.from({ length: concurrencyLevel }, () =>
        confirmPaymentAction({
          bookingId,
          paymentKind: 'ADVANCE',
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          razorpaySignature: validSig,
        })
      );

      const results = await Promise.all(promises);

      // Verify that every single request returned success
      for (const res of results) {
        expect(res.error).toBeUndefined();
      }

      // Exactly ONE request must execute confirm_payment_and_booking RPC
      const rpcConfirmations = mockRpcCalls.filter((c) => c.procedure === 'confirm_payment_and_booking');
      expect(rpcConfirmations.length).toBe(1);

      // processed_events table must contain exactly ONE deduplication record
      const eventEntries = mockProcessedEventsTable.filter((p) => p.razorpay_payment_id === paymentId);
      expect(eventEntries.length).toBe(1);
      expect(eventEntries[0].booking_id).toBe(bookingId);
      expect(eventEntries[0].source).toBe('callback');
    });

    it('1.2 50 concurrent requests mixing valid and substituted order IDs strictly reject all substitutions', async () => {
      const { confirmPaymentAction } = await import('@/app/actions/payments');

      const renterId = 'renter-stress-concurrent-2';
      mockCurrentUser = { id: renterId, role: 'RENTER' };

      const bookingId = 'booking-stress-concurrent-2';
      const legitimateOrderId = 'order_legit_555';
      const attackerOrderId = 'order_attacker_fake_666';
      const paymentId = 'pay_mixed_stress_777';

      mockBookingsTable[bookingId] = {
        id: bookingId,
        renter_id: renterId,
        razorpay_order_id: legitimateOrderId,
        advance_amount: 1000,
        booking_status: 'PENDING_PAYMENT',
        listing: { owner_id: 'owner-uuid-222' },
      };

      vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');

      const legitimateSig = crypto
        .createHmac('sha256', 'mock_key_secret')
        .update(`${legitimateOrderId}|${paymentId}`)
        .digest('hex');

      const attackerSig = crypto
        .createHmac('sha256', 'mock_key_secret')
        .update(`${attackerOrderId}|${paymentId}`)
        .digest('hex');

      mockRzpPaymentsFetch = vi.fn().mockImplementation(async (id: string) => ({
        id,
        status: 'captured',
        amount: 100000,
        currency: 'INR',
        order_id: legitimateOrderId,
      }));

      // Interleave 25 legitimate requests with 25 attacker requests
      const tasks: Promise<any>[] = [];
      for (let i = 0; i < 50; i++) {
        if (i % 2 === 0) {
          // Legitimate request
          tasks.push(
            confirmPaymentAction({
              bookingId,
              paymentKind: 'ADVANCE',
              razorpayOrderId: legitimateOrderId,
              razorpayPaymentId: paymentId,
              razorpaySignature: legitimateSig,
            })
          );
        } else {
          // Attacker substitute order request
          tasks.push(
            confirmPaymentAction({
              bookingId,
              paymentKind: 'ADVANCE',
              razorpayOrderId: attackerOrderId,
              razorpayPaymentId: paymentId,
              razorpaySignature: attackerSig,
            }).catch((err) => ({ caughtError: err.message }))
          );
        }
      }

      const results = await Promise.all(tasks);

      // All 25 attacker tasks must have thrown order substitution errors
      const attackerResults = results.filter((_, idx) => idx % 2 !== 0);
      for (const res of attackerResults) {
        expect(res.caughtError).toMatch(/Payment order substitution detected/i);
      }

      // Exactly ONE legitimate request executed the RPC
      const rpcConfirmations = mockRpcCalls.filter((c) => c.procedure === 'confirm_payment_and_booking');
      expect(rpcConfirmations.length).toBe(1);
    });
  });

  // ==========================================================================
  // Section 2: Edge-Case Financial Amount Validations (R3.4)
  // ==========================================================================
  describe('2. Edge-Case Financial Amount Validations (Zero, Negative, Fractional, Overflow)', () => {
    it('2.1 webhook rejects zero amount advance payment (0 paise) with HTTP 400', async () => {
      const { POST: razorpayWebhookHandler } = await import('@/app/api/webhooks/razorpay/route');

      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'secret_amount_edge_cases');
      const bookingId = 'booking-zero-amount';
      const orderId = 'order_zero_amount_123';

      mockBookingsTable[bookingId] = {
        id: bookingId,
        razorpay_order_id: orderId,
        advance_amount: 500, // Rs 500 = 50,000 paise
        booking_status: 'PENDING_PAYMENT',
      };

      const payload = {
        event: 'payment.captured',
        created_at: 1700000010,
        payload: {
          payment: {
            entity: {
              id: 'pay_zero_amount',
              order_id: orderId,
              amount: 0, // ZERO PAISE
              notes: { booking_id: bookingId, payment_kind: 'ADVANCE' },
            },
          },
        },
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', 'secret_amount_edge_cases').update(rawBody).digest('hex');

      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_zero_amount',
        },
        body: rawBody,
      });

      const res = await razorpayWebhookHandler(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/amount/i);
      expect(mockRpcCalls.length).toBe(0);
    });

    it('2.2 webhook rejects negative amount payment (-50000 paise) with HTTP 400', async () => {
      const { POST: razorpayWebhookHandler } = await import('@/app/api/webhooks/razorpay/route');

      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'secret_amount_edge_cases');
      const bookingId = 'booking-neg-amount';
      const orderId = 'order_neg_amount_123';

      mockBookingsTable[bookingId] = {
        id: bookingId,
        razorpay_order_id: orderId,
        advance_amount: 500, // Rs 500 = 50,000 paise
        booking_status: 'PENDING_PAYMENT',
      };

      const payload = {
        event: 'payment.captured',
        created_at: 1700000011,
        payload: {
          payment: {
            entity: {
              id: 'pay_neg_amount',
              order_id: orderId,
              amount: -50000, // NEGATIVE AMOUNT
              notes: { booking_id: bookingId, payment_kind: 'ADVANCE' },
            },
          },
        },
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', 'secret_amount_edge_cases').update(rawBody).digest('hex');

      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_neg_amount',
        },
        body: rawBody,
      });

      const res = await razorpayWebhookHandler(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/amount/i);
      expect(mockRpcCalls.length).toBe(0);
    });

    it('2.3 webhook rejects fractional paise underpayment (49999.9 paise for 50000 expected) with HTTP 400', async () => {
      const { POST: razorpayWebhookHandler } = await import('@/app/api/webhooks/razorpay/route');

      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'secret_amount_edge_cases');
      const bookingId = 'booking-fractional-amount';
      const orderId = 'order_fractional_123';

      mockBookingsTable[bookingId] = {
        id: bookingId,
        razorpay_order_id: orderId,
        advance_amount: 500, // 50,000 paise
        booking_status: 'PENDING_PAYMENT',
      };

      const payload = {
        event: 'payment.captured',
        created_at: 1700000012,
        payload: {
          payment: {
            entity: {
              id: 'pay_fractional',
              order_id: orderId,
              amount: 49999.9, // FRACTIONAL PAISE UNDERPAYMENT
              notes: { booking_id: bookingId, payment_kind: 'ADVANCE' },
            },
          },
        },
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', 'secret_amount_edge_cases').update(rawBody).digest('hex');

      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_fractional_amount',
        },
        body: rawBody,
      });

      const res = await razorpayWebhookHandler(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/amount/i);
      expect(mockRpcCalls.length).toBe(0);
    });

    it('2.4 webhook rejects off-by-one underpayment (underpaid by exactly 1 paise) with HTTP 400', async () => {
      const { POST: razorpayWebhookHandler } = await import('@/app/api/webhooks/razorpay/route');

      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'secret_amount_edge_cases');
      const bookingId = 'booking-off-by-one';
      const orderId = 'order_off_by_one_123';

      mockBookingsTable[bookingId] = {
        id: bookingId,
        razorpay_order_id: orderId,
        advance_amount: 1000, // 100,000 paise
        booking_status: 'PENDING_PAYMENT',
      };

      const payload = {
        event: 'payment.captured',
        created_at: 1700000013,
        payload: {
          payment: {
            entity: {
              id: 'pay_off_by_one',
              order_id: orderId,
              amount: 99999, // 99,999 paise (1 paise short of 100,000)
              notes: { booking_id: bookingId, payment_kind: 'ADVANCE' },
            },
          },
        },
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', 'secret_amount_edge_cases').update(rawBody).digest('hex');

      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_off_by_one',
        },
        body: rawBody,
      });

      const res = await razorpayWebhookHandler(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/amount/i);
      expect(mockRpcCalls.length).toBe(0);
    });

    it('2.5 webhook safely handles large number without integer overflow', async () => {
      const { POST: razorpayWebhookHandler } = await import('@/app/api/webhooks/razorpay/route');

      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'secret_amount_edge_cases');
      const bookingId = 'booking-overflow-test';
      const orderId = 'order_overflow_123';

      mockBookingsTable[bookingId] = {
        id: bookingId,
        razorpay_order_id: orderId,
        advance_amount: 500, // 50,000 paise
        booking_status: 'PENDING_PAYMENT',
      };

      const payload = {
        event: 'payment.captured',
        created_at: 1700000014,
        payload: {
          payment: {
            entity: {
              id: 'pay_large_amount',
              order_id: orderId,
              amount: 10000000000, // 100,000,000 INR in paise
              notes: { booking_id: bookingId, payment_kind: 'ADVANCE' },
            },
          },
        },
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', 'secret_amount_edge_cases').update(rawBody).digest('hex');

      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_large_amount',
        },
        body: rawBody,
      });

      const res = await razorpayWebhookHandler(req);
      expect(res.status).toBe(200);
    });
  });

  // ==========================================================================
  // Section 3: Webhook Idempotency & Replay Attack Resiliency
  // ==========================================================================
  describe('3. Webhook Idempotency & Replay Attack Resiliency', () => {
    it('3.1 50 concurrent vehicle webhook requests without event ID generate identical SHA-256 and dedup', async () => {
      const { POST: vehicleWebhookHandler } = await import('@/app/api/webhooks/razorpay-vehicle/route');

      const secret = 'secret_vehicle_concurrent_replay';
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', secret);

      const payload = {
        event: 'payment.captured',
        entity: { id: 'pay_vehicle_replay_stress_999' },
      };
      const rawBody = JSON.stringify(payload);
      const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      const expectedSha256 = crypto.createHash('sha256').update(rawBody).digest('hex');
      const expectedEventId = `evt_${expectedSha256}`;

      // Launch 50 concurrent identical webhook posts
      const tasks = Array.from({ length: 50 }, () => {
        const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay-vehicle', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': signature,
          },
          body: rawBody,
        });
        return vehicleWebhookHandler(req);
      });

      const responses = await Promise.all(tasks);
      const jsonResults = await Promise.all(responses.map((r) => r.json()));

      // Every single request must return 200 with the deterministic event ID
      for (const res of responses) {
        expect(res.status).toBe(200);
      }
      for (const data of jsonResults) {
        expect(data.eventId).toBe(expectedEventId);
      }

      // Exactly ONE request created a transactional_outbox row
      expect(mockTransactionalOutboxTable.length).toBe(1);
      expect(mockTransactionalOutboxTable[0].idempotency_key).toBe(`wh_${expectedEventId}`);

      // The other 49 responses must report duplicate: true
      const duplicateCount = jsonResults.filter((j) => j.duplicate === true).length;
      expect(duplicateCount).toBe(49);
    });
  });

  // ==========================================================================
  // Section 4: Fail-Closed Gate & Feature Flag Verification
  // ==========================================================================
  describe('4. Fail-Closed Invariants: Gateway Outages, DB Errors & Feature Flags', () => {
    it('4.1 vehicle return fails closed (HTTP 500) when payment record has order_ prefix and no payments row exists', async () => {
      const { POST: vehicleReturnHandler } = await import('@/app/api/payments/vehicle/return/route');

      const ownerId = 'owner-uuid-failclosed-1';
      const token = createTestToken({ sub: ownerId, role: 'OWNER' });

      const bookingId = 'vehicle-booking-unresolvable-payment';
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'HANDED_OVER',
        security_deposit_paise: 50000,
        payment_order_id: 'order_vehicle_cannot_refund', // ONLY order_ id present
        payment_id: null,
      };

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/return', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ bookingId, claimRaised: false }),
      });

      const res = await vehicleReturnHandler(req);
      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toBe('Payment ID Not Found');

      // Booking status must remain HANDED_OVER, no ledger postings created
      expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('HANDED_OVER');
      expect(mockLedgerJournalsTable.length).toBe(0);
    });

    it('4.2 cron engines strictly fail closed when feature flags are undefined or invalid values', async () => {
      const { POST: payoutEngineHandler } = await import('@/app/api/jobs/payout-engine/route');
      const { POST: refundRetryHandler } = await import('@/app/api/jobs/refund-retry/route');

      const testInvalidFlagValues = [undefined, '', 'false', '0', 'TRUE', 'True', '1', 'enabled'];

      for (const val of testInvalidFlagValues) {
        if (val === undefined) {
          delete process.env.ENABLE_PAYOUTS;
          delete process.env.ENABLE_REFUNDS;
        } else {
          vi.stubEnv('ENABLE_PAYOUTS', val);
          vi.stubEnv('ENABLE_REFUNDS', val);
        }

        const payoutReq = new NextRequest('http://localhost:3000/api/jobs/payout-engine', {
          method: 'POST',
          headers: { Authorization: 'Bearer mock_cron_secret' },
        });
        const payoutRes = await payoutEngineHandler(payoutReq);
        const payoutData = await payoutRes.json();
        expect(payoutData.message).toMatch(/disabled by feature flag/i);

        const refundReq = new NextRequest('http://localhost:3000/api/jobs/refund-retry', {
          method: 'POST',
          headers: { Authorization: 'Bearer mock_cron_secret' },
        });
        const refundRes = await refundRetryHandler(refundReq);
        const refundData = await refundRes.json();
        expect(refundData.message).toMatch(/disabled by feature flag/i);
      }
    });
  });

  // ==========================================================================
  // Section 5: Webhook Signature Rotation, Deposit Refunds & Owner Turnover
  // ==========================================================================
  describe('5. Signature Hardening, Deposit Refunds & Owner Turnover Invariants', () => {
    it('5.1 verifyWebhookSignature throws when secret is unset and rejects sandbox secret', async () => {
      const { RazorpayRouteClient } = await import('@/lib/payments/razorpayClient');
      const client = new RazorpayRouteClient();

      delete process.env.RAZORPAY_WEBHOOK_SECRET;
      delete process.env.RAZORPAY_WEBHOOK_SECRET_CURRENT;
      delete process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS;

      expect(() => {
        client.verifyWebhookSignature('{"test":"payload"}', 'dummy_sig');
      }).toThrow(/Razorpay webhook secret is not configured/i);

      // Now set a legitimate live secret
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'live_configured_secret_777');

      const payload = JSON.stringify({ event: 'payment.captured', id: 'pay_12345' });
      const sandboxSig = crypto
        .createHmac('sha256', 'sandbox_test_webhook_secret_key_123')
        .update(payload)
        .digest('hex');

      // Must reject signature forged with old sandbox secret
      expect(client.verifyWebhookSignature(payload, sandboxSig)).toBe(false);

      // Must reject truncated or corrupted signature
      expect(client.verifyWebhookSignature(payload, 'deadbeef')).toBe(false);

      // Must accept signature created with current secret
      const validSig = crypto
        .createHmac('sha256', 'live_configured_secret_777')
        .update(payload)
        .digest('hex');
      expect(client.verifyWebhookSignature(payload, validSig)).toBe(true);
    });

    it('5.2 verifyWebhookSignature supports zero-downtime dual-secret rotation', async () => {
      const { RazorpayRouteClient } = await import('@/lib/payments/razorpayClient');
      const client = new RazorpayRouteClient();

      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET_CURRENT', 'current_rotating_secret_aaa');
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET_PREVIOUS', 'previous_rotating_secret_bbb');
      delete process.env.RAZORPAY_WEBHOOK_SECRET;

      const payload = JSON.stringify({ event: 'payment.captured', id: 'pay_rotate' });

      const currentSig = crypto.createHmac('sha256', 'current_rotating_secret_aaa').update(payload).digest('hex');
      const previousSig = crypto.createHmac('sha256', 'previous_rotating_secret_bbb').update(payload).digest('hex');
      const invalidSig = crypto.createHmac('sha256', 'some_other_secret_ccc').update(payload).digest('hex');

      expect(client.verifyWebhookSignature(payload, currentSig)).toBe(true);
      expect(client.verifyWebhookSignature(payload, previousSig)).toBe(true);
      expect(client.verifyWebhookSignature(payload, invalidSig)).toBe(false);
    });

    it('5.3 vehicle return resolves pay_ payment ID from payments table when booking.payment_id has order_ prefix', async () => {
      const { POST: vehicleReturnHandler } = await import('@/app/api/payments/vehicle/return/route');
      const { razorpayRouteClient } = await import('@/lib/payments/razorpayClient');

      const ownerId = 'owner-uuid-resolve-test';
      const token = createTestToken({ sub: ownerId, role: 'OWNER' });

      const bookingId = 'vehicle-booking-resolve-1';
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'HANDED_OVER',
        security_deposit_paise: 200000, // Rs 2,000
        payment_order_id: 'order_booking_order_id_111',
        payment_id: 'order_mistakenly_stored_here', // starts with order_
      };

      // Real payment ID in payments table
      mockPaymentsTable = [
        {
          booking_id: bookingId,
          razorpay_payment_id: 'pay_resolved_from_payments_table_999',
          status: 'captured',
          created_at: new Date().toISOString(),
        },
      ];

      let refundCalledWithPaymentId = '';
      vi.spyOn(razorpayRouteClient, 'initiateRefund').mockImplementation(async (params) => {
        refundCalledWithPaymentId = params.paymentId;
        return {
          refundId: 'rfnd_success_resolved_123',
          amountPaise: params.amountPaise,
          status: 'processed',
        };
      });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/return', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ bookingId, claimRaised: false }),
      });

      const res = await vehicleReturnHandler(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.bookingStatus).toBe('COMPLETED');
      expect(refundCalledWithPaymentId).toBe('pay_resolved_from_payments_table_999');

      // Verify ledger journal was posted
      expect(mockLedgerJournalsTable.length).toBe(1);
      expect(mockLedgerJournalsTable[0].journal_type).toBe('DEPOSIT_REFUND');
    });

    it('5.4 owner turnover calculation includes SUCCESS status and fails closed on DB error', async () => {
      const { GET: turnoverHandler } = await import('@/app/api/owner/kyc/turnover/route');

      const ownerId = 'owner-uuid-turnover-calc-1';
      mockCurrentUser = { id: ownerId, role: 'OWNER' };

      mockOwnerTaxProfileTable[ownerId] = {
        gst_status: 'unregistered',
        gstin: null,
      };

      // Seed payouts in current FY
      mockPayoutsTable = [
        { owner_id: ownerId, gross_amount: 100000, status: 'COMPLETED', created_at: new Date().toISOString() },
        { owner_id: ownerId, gross_amount: 250000, status: 'SUCCESS', created_at: new Date().toISOString() },
        { owner_id: ownerId, gross_amount: 50000, status: 'FAILED', created_at: new Date().toISOString() }, // Should NOT be in turnover
      ];

      const res = await turnoverHandler();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      // Total turnover must include 100,000 + 250,000 = 350,000 paise (FAILED is excluded)
      expect(data.totalTurnover).toBe(350000);

      // Now simulate a database outage
      mockPayoutsError = { code: '500', message: 'Postgres connection pool exhausted' };
      const failRes = await turnoverHandler();
      expect(failRes.status).toBe(500);
      const failData = await failRes.json();
      expect(failData.success).toBe(false);
      expect(failData.error).toBeDefined();
    });
  });
});
