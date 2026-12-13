// gorentals-frontend/__tests__/security/challenger_m3_adversarial.test.ts
// EMPIRICAL ADVERSARIAL STRESS CHALLENGE SUITE: Milestone 3 (Payment Security)
// Author: Challenger M3 Sec 1
//
// Stress-Tests:
// 1. Webhook Forgery & Fallback Secret Invariant (VULN-03)
// 2. Order Substitution & Financial Underpayment Attacks (VULN-08, R3.4)
// 3. Webhook Replay, Deterministic Hashing & Idempotency Outbox (VULN-08)
// 4. Vehicle Return Deposit Refund Payment ID & Fail-Closed Gateways (VULN-09, R3.1)
// 5. Statutory Owner Turnover Aggregation & Fail-Closed Queries (VULN-24, VULN-20)
// 6. Cron Feature Flag Strict Fail-Closed Evaluation (VULN-19, R3.6)

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'crypto';

const JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

function createTestToken(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

// Mock cookies & headers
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

// In-memory mock database tables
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
          return { data: { id: 'mock_single_id' }, error: null };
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
              single: vi.fn(async () => ({ data: { id: 'mock_inserted_id' }, error: null })),
            })),
            error: null,
          };
        }),
        update: vi.fn((patch: any) => {
          return {
            eq: vi.fn((col: string, val: any) => {
              if (table === 'vehicle_bookings' && col === 'id') {
                const b = mockVehicleBookingsTable[val];
                if (b) Object.assign(b, patch);
              }
              if (table === 'bookings' && col === 'id') {
                const b = mockBookingsTable[val];
                if (b) Object.assign(b, patch);
              }
              return { data: patch, error: null };
            }),
          };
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

// Mock Razorpay SDK
export const mockRzpPaymentsFetch = vi.fn().mockImplementation(async (paymentId: string) => ({
  id: paymentId,
  status: 'captured',
  amount: 100000, // 1,000 INR = 100,000 paise
  currency: 'INR',
  order_id: 'order_authoritative_valid_1000',
}));

vi.mock('razorpay', () => ({
  default: vi.fn().mockImplementation(() => ({
    payments: {
      fetch: mockRzpPaymentsFetch,
      refund: vi.fn().mockResolvedValue({ id: 'rfnd_adv_mock', status: 'processed' }),
    },
    orders: {
      create: vi.fn().mockImplementation(async (payload) => ({
        id: 'order_adv_mock',
        amount: payload.amount,
        currency: 'INR',
      })),
    },
  })),
}));

// Mock getCurrentUser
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

export const mockProcessPaymentCaptured = vi.fn(async (_outboxId?: string, _payload?: any) => ({ success: true }));
vi.mock('@/lib/payments/outboxWorker', () => ({
  processPaymentCapturedEvent: (outboxId: string, payload: any) => mockProcessPaymentCaptured(outboxId, payload),
}));

vi.mock('@/lib/cronAuth', () => ({
  verifyCronSecret: vi.fn(() => true),
}));

vi.mock('@/lib/validateEnv', () => ({
  validateEnv: vi.fn(),
}));

// Import modules under test
import { RazorpayRouteClient, razorpayRouteClient } from '@/lib/payments/razorpayClient';
import { confirmPaymentAction } from '@/app/actions/payments';
import { POST as handleRazorpayWebhook } from '@/app/api/webhooks/razorpay/route';
import { POST as handleVehicleWebhook } from '@/app/api/webhooks/razorpay-vehicle/route';
import { POST as handleVehicleReturn } from '@/app/api/payments/vehicle/return/route';
import { GET as handleTurnoverGet } from '@/app/api/owner/kyc/turnover/route';
import { POST as handlePayoutJob } from '@/app/api/jobs/payout-engine/route';
import { POST as handleRefundRetryJob } from '@/app/api/jobs/refund-retry/route';


beforeEach(() => {
  vi.stubEnv('SUPABASE_JWT_SECRET', JWT_SECRET);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-m3-challenger.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key-m3-challenger');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-m3-challenger');
  vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_demo');
  vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_demo');
  vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');
  vi.stubEnv('CRON_SECRET', 'mock_cron_secret_challenger');
  vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'mock_webhook_secret_challenger');
});

describe('Empirical Adversarial Challenge: Milestone 3 Payment Security', () => {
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
    mockRpcCalls = [];
    mockCurrentUser = null;
    mockCookieMap.clear();
    mockHeaderMap.clear();

    vi.stubEnv('SUPABASE_JWT_SECRET', JWT_SECRET);
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_demo');
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_demo');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_key_secret');
    vi.stubEnv('CRON_SECRET', 'mock_cron_secret_challenger');
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'mock_webhook_secret_challenger');
  });

  // =========================================================================
  // Challenge 1: Webhook Forgery & Static Secret Removal (VULN-03)
  // =========================================================================
  describe('Challenge 1: Webhook Forgery & Static Secret Removal', () => {
    const client = new RazorpayRouteClient();
    const payload = JSON.stringify({ event: 'payment.captured', id: 'evt_forgery_test' });

    it('1.1 fails closed by throwing when all webhook secrets are unset or empty', () => {
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
      delete process.env.RAZORPAY_WEBHOOK_SECRET_CURRENT;
      delete process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS;

      // Old insecure behavior accepted signatures hashed with 'sandbox_test_webhook_secret_key_123'
      const forgedSig = crypto.createHmac('sha256', 'sandbox_test_webhook_secret_key_123').update(payload).digest('hex');

      expect(() => {
        client.verifyWebhookSignature(payload, forgedSig);
      }).toThrow('Razorpay webhook secret is not configured');
    });

    it('1.2 strictly rejects signature signed with former sandbox secret when live secret is configured', () => {
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'live_production_secret_999999999');

      const sandboxForgedSig = crypto
        .createHmac('sha256', 'sandbox_test_webhook_secret_key_123')
        .update(payload)
        .digest('hex');

      const result = client.verifyWebhookSignature(payload, sandboxForgedSig);
      expect(result).toBe(false);
    });

    it('1.3 rejects corrupted, truncated, and bit-flipped signatures without throwing errors', () => {
      const realSecret = 'legitimate_webhook_secret_123456';
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', realSecret);

      const validSig = crypto.createHmac('sha256', realSecret).update(payload).digest('hex');

      // Bit-flipped signature (last char modified)
      const flippedSig = validSig.slice(0, -1) + (validSig.slice(-1) === 'a' ? 'b' : 'a');
      expect(client.verifyWebhookSignature(payload, flippedSig)).toBe(false);

      // Truncated signature
      expect(client.verifyWebhookSignature(payload, validSig.slice(0, 32))).toBe(false);

      // Malformed non-hex signature
      expect(client.verifyWebhookSignature(payload, 'not-a-valid-hex-signature-at-all')).toBe(false);

      // Empty string / null values
      expect(client.verifyWebhookSignature('', validSig)).toBe(false);
      expect(client.verifyWebhookSignature(payload, '')).toBe(false);
    });

    it('1.4 supports seamless zero-downtime rotation between CURRENT and PREVIOUS secrets', () => {
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET_CURRENT', 'active_new_secret_2026');
      vi.stubEnv('RAZORPAY_WEBHOOK_SECRET_PREVIOUS', 'expiring_old_secret_2025');
      delete process.env.RAZORPAY_WEBHOOK_SECRET;

      const sigCurrent = crypto.createHmac('sha256', 'active_new_secret_2026').update(payload).digest('hex');
      const sigPrevious = crypto.createHmac('sha256', 'expiring_old_secret_2025').update(payload).digest('hex');
      const sigAttacker = crypto.createHmac('sha256', 'unknown_third_secret').update(payload).digest('hex');

      expect(client.verifyWebhookSignature(payload, sigCurrent)).toBe(true);
      expect(client.verifyWebhookSignature(payload, sigPrevious)).toBe(true);
      expect(client.verifyWebhookSignature(payload, sigAttacker)).toBe(false);
    });
  });

  // =========================================================================
  // Challenge 2: Order Substitution & Underpayment Tampering (VULN-08, R3.4)
  // =========================================================================
  describe('Challenge 2: Order Substitution & Financial Underpayment Tampering', () => {
    it('2.1 confirmPaymentAction throws error when user submits order ID from another booking', async () => {
      mockCurrentUser = { id: 'renter_victim_1' };

      mockBookingsTable['booking_expensive_1'] = {
        id: 'booking_expensive_1',
        renter_id: 'renter_victim_1',
        razorpay_order_id: 'order_expensive_100000',
        advance_amount: 1000,
        remaining_amount: 4000,
        total_amount: 5000,
        listing: { owner_id: 'owner_1' },
      };

      const substitutedOrderId = 'order_cheap_10';
      const paymentId = 'pay_cheap_999';

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: paymentId,
        status: 'captured',
        amount: 1000, // 10 INR
        currency: 'INR',
        order_id: substitutedOrderId,
      });

      const validSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
        .update(`${substitutedOrderId}|${paymentId}`)
        .digest('hex');

      await expect(
        confirmPaymentAction({
          bookingId: 'booking_expensive_1',
          razorpayPaymentId: paymentId,
          razorpayOrderId: substitutedOrderId, // Mismatched!
          razorpaySignature: validSig,
          paymentKind: 'ADVANCE',
        })
      ).rejects.toThrow(/Payment order substitution detected/);

      // Verify RPC was NEVER called
      expect(mockRpcCalls.length).toBe(0);
    });

    it('2.2 confirmPaymentAction throws error when booking has null or empty razorpay_order_id', async () => {
      mockCurrentUser = { id: 'renter_victim_2' };

      mockBookingsTable['booking_null_order'] = {
        id: 'booking_null_order',
        renter_id: 'renter_victim_2',
        razorpay_order_id: null,
        advance_amount: 500,
        listing: { owner_id: 'owner_1' },
      };

      const suppliedOrderId = 'order_attacker_supplied';
      const paymentId = 'pay_any_123';

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: paymentId,
        status: 'captured',
        amount: 50000,
        currency: 'INR',
        order_id: suppliedOrderId,
      });

      const validSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
        .update(`${suppliedOrderId}|${paymentId}`)
        .digest('hex');

      await expect(
        confirmPaymentAction({
          bookingId: 'booking_null_order',
          razorpayPaymentId: paymentId,
          razorpayOrderId: suppliedOrderId,
          razorpaySignature: validSig,
          paymentKind: 'ADVANCE',
        })
      ).rejects.toThrow(/Payment order substitution detected/);
    });

    it('2.3 confirmPaymentAction rejects cross-renter confirmation attempts', async () => {
      mockCurrentUser = { id: 'renter_attacker_99' };

      const orderId = 'order_legit_555';
      const paymentId = 'pay_attacker_555';

      mockBookingsTable['booking_target'] = {
        id: 'booking_target',
        renter_id: 'renter_legit_1', // Different renter
        razorpay_order_id: orderId,
        listing: { owner_id: 'owner_1' },
      };

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: paymentId,
        status: 'captured',
        amount: 50000,
        currency: 'INR',
        order_id: orderId,
      });

      const validSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      const res = await confirmPaymentAction({
        bookingId: 'booking_target',
        razorpayPaymentId: paymentId,
        razorpayOrderId: orderId,
        razorpaySignature: validSig,
        paymentKind: 'ADVANCE',
      });

      expect(res).toEqual({ error: 'Forbidden: You are not the renter for this booking.' });
      expect(mockRpcCalls.length).toBe(0);
    });

    it('2.4 webhooks/razorpay rejects payment.captured event with order ID mismatch (HTTP 400)', async () => {
      mockBookingsTable['booking_webhook_target'] = {
        id: 'booking_webhook_target',
        razorpay_order_id: 'order_expected_booking_777',
        advance_amount: 1000,
        listing: { owner_id: 'owner_1' },
      };

      const webhookPayload = {
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_mismatched_order',
              order_id: 'order_attacker_substituted_888', // Mismatch!
              amount: 100000, // 1,000 INR
              notes: {
                booking_id: 'booking_webhook_target',
                payment_kind: 'ADVANCE',
              },
            },
          },
        },
      };

      const rawBody = JSON.stringify(webhookPayload);
      const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!).update(rawBody).digest('hex');

      const req = new NextRequest('https://gorentls.com/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'x-razorpay-event-id': 'evt_order_sub_test',
          'x-razorpay-signature': signature,
          'content-type': 'application/json',
        },
        body: rawBody,
      });

      const res = await handleRazorpayWebhook(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toMatch(/Order ID mismatch/);
    });

    it('2.5 webhooks/razorpay rejects underpayment by even 1 paisa (R3.4 integer paise invariant)', async () => {
      mockBookingsTable['booking_underpay'] = {
        id: 'booking_underpay',
        razorpay_order_id: 'order_underpay_123',
        advance_amount: 1000, // 100,000 paise
        listing: { owner_id: 'owner_1' },
      };

      // Attacker pays 99,999 paise (Rs 999.99) - exactly 1 paisa short!
      const underpayPayload = {
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_underpay_99999',
              order_id: 'order_underpay_123',
              amount: 99999, // 1 paisa under 100,000
              notes: {
                booking_id: 'booking_underpay',
                payment_kind: 'ADVANCE',
              },
            },
          },
        },
      };

      const rawBody = JSON.stringify(underpayPayload);
      const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!).update(rawBody).digest('hex');

      const req = new NextRequest('https://gorentls.com/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'x-razorpay-event-id': 'evt_underpay_1paisa',
          'x-razorpay-signature': signature,
          'content-type': 'application/json',
        },
        body: rawBody,
      });

      const res = await handleRazorpayWebhook(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toMatch(/Payment amount mismatch/);
    });

    it('2.6 webhooks/razorpay accepts exact and overpayment amounts', async () => {
      mockBookingsTable['booking_exact'] = {
        id: 'booking_exact',
        razorpay_order_id: 'order_exact_123',
        advance_amount: 1000, // 100,000 paise
        listing: { owner_id: 'owner_1' },
      };

      const exactPayload = {
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_exact_100000',
              order_id: 'order_exact_123',
              amount: 100000, // Exact 100,000 paise
              notes: {
                booking_id: 'booking_exact',
                payment_kind: 'ADVANCE',
              },
            },
          },
        },
      };

      const rawBody = JSON.stringify(exactPayload);
      const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!).update(rawBody).digest('hex');

      const req = new NextRequest('https://gorentls.com/api/webhooks/razorpay', {
        method: 'POST',
        headers: {
          'x-razorpay-event-id': 'evt_exact_pay',
          'x-razorpay-signature': signature,
          'content-type': 'application/json',
        },
        body: rawBody,
      });

      const res = await handleRazorpayWebhook(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
    });
  });

  // =========================================================================
  // Challenge 3: Webhook Replay & Deterministic SHA-256 Idempotency (VULN-08)
  // =========================================================================
  describe('Challenge 3: Webhook Replay & Deterministic SHA-256 Idempotency', () => {
    it('3.1 generates deterministic SHA-256 event ID and deduplicates replayed webhooks when headers omitted', async () => {
      const rawPayload = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_vehicle_replay_1',
              amount: 50000,
            },
          },
        },
      });

      const expectedSha256 = crypto.createHash('sha256').update(rawPayload).digest('hex');
      const expectedEventId = `evt_${expectedSha256}`;
      const expectedIdempotencyKey = `wh_${expectedEventId}`;

      // Request 1: First arrival (no x-razorpay-event-id header)
      const req1 = new NextRequest('https://gorentls.com/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: {
          'x-razorpay-signature': 'test_mock_signature',
          'content-type': 'application/json',
        },
        body: rawPayload,
      });

      const res1 = await handleVehicleWebhook(req1);
      expect(res1.status).toBe(200);
      const json1 = await res1.json();
      expect(json1.received).toBe(true);
      expect(json1.eventId).toBe(expectedEventId);
      expect(json1.duplicate).toBeUndefined();

      // Verify inserted into outbox with deterministic idempotency_key
      expect(mockTransactionalOutboxTable.length).toBe(1);
      expect(mockTransactionalOutboxTable[0].idempotency_key).toBe(expectedIdempotencyKey);
      expect(mockProcessPaymentCaptured).toHaveBeenCalledTimes(1);

      // Request 2: Adversarial replay of identical raw payload without header
      const req2 = new NextRequest('https://gorentls.com/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: {
          'x-razorpay-signature': 'test_mock_signature',
          'content-type': 'application/json',
        },
        body: rawPayload,
      });

      const res2 = await handleVehicleWebhook(req2);
      expect(res2.status).toBe(200);
      const json2 = await res2.json();
      expect(json2.received).toBe(true);
      expect(json2.duplicate).toBe(true);
      expect(json2.eventId).toBe(expectedEventId);

      // Outbox count should STILL be 1, and background processing NOT called again!
      expect(mockTransactionalOutboxTable.length).toBe(1);
      expect(mockProcessPaymentCaptured).toHaveBeenCalledTimes(1);
    });

    it('3.2 distinct payload produces distinct deterministic hash and persists independently', async () => {
      const rawPayloadA = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_A' } } } });
      const rawPayloadB = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_B' } } } });

      const reqA = new NextRequest('https://gorentls.com/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: { 'x-razorpay-signature': 'test_mock_signature', 'content-type': 'application/json' },
        body: rawPayloadA,
      });
      const reqB = new NextRequest('https://gorentls.com/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: { 'x-razorpay-signature': 'test_mock_signature', 'content-type': 'application/json' },
        body: rawPayloadB,
      });

      const resA = await handleVehicleWebhook(reqA);
      const resB = await handleVehicleWebhook(reqB);

      const jsonA = await resA.json();
      const jsonB = await resB.json();

      expect(jsonA.eventId).not.toBe(jsonB.eventId);
      expect(mockTransactionalOutboxTable.length).toBe(2);
    });
  });

  // =========================================================================
  // Challenge 4: Vehicle Return Deposit Refund Fail-Closed (VULN-09, R3.1)
  // =========================================================================
  describe('Challenge 4: Vehicle Return Deposit Refund & Fail-Closed Invariants', () => {
    it('4.1 returns HTTP 500 and prevents ledger mutation or COMPLETED status when gateway throws error', async () => {
      const ownerId = 'owner_challenger_41';
      const token = createTestToken({ sub: ownerId, role: 'OWNER' });

      mockVehicleBookingsTable['vbook_clean_fail'] = {
        id: 'vbook_clean_fail',
        store_id: ownerId,
        booking_status: 'HANDED_OVER',
        security_deposit_paise: 250000, // Rs 2,500
        payment_id: 'pay_valid_clean_fail',
      };

      // Mock razorpayRouteClient.initiateRefund on the singleton instance
      const initiateRefundSpy = vi.spyOn(razorpayRouteClient, 'initiateRefund').mockRejectedValueOnce(
        new Error('Razorpay Gateway 504 Gateway Timeout')
      );

      const req = new NextRequest('https://gorentls.com/api/payments/vehicle/return', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          bookingId: 'vbook_clean_fail',
          claimRaised: false,
        }),
      });

      const res = await handleVehicleReturn(req);
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error).toBe('Refund Failed');

      // Verify Fail-Closed Invariants:
      // 1. Booking status MUST NOT be 'COMPLETED'
      expect(mockVehicleBookingsTable['vbook_clean_fail'].booking_status).toBe('HANDED_OVER');
      // 2. Zero ledger journals created
      expect(mockLedgerJournalsTable.length).toBe(0);
      // 3. Zero ledger postings created
      expect(mockLedgerPostingsTable.length).toBe(0);

      initiateRefundSpy.mockRestore();
    });

    it('4.2 returns HTTP 500 when booking has order_ ID instead of pay_ ID and no payment row exists', async () => {
      const ownerId = 'owner_challenger_42';
      const token = createTestToken({ sub: ownerId, role: 'OWNER' });

      mockVehicleBookingsTable['vbook_no_payment_id'] = {
        id: 'vbook_no_payment_id',
        store_id: ownerId,
        booking_status: 'HANDED_OVER',
        security_deposit_paise: 100000,
        payment_id: 'order_only_no_payment_transaction_recorded', // Invalid for refund!
      };

      const req = new NextRequest('https://gorentls.com/api/payments/vehicle/return', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          bookingId: 'vbook_no_payment_id',
          claimRaised: false,
        }),
      });

      const res = await handleVehicleReturn(req);
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error).toBe('Payment ID Not Found');

      // Booking status remained HANDED_OVER, no ledger
      expect(mockVehicleBookingsTable['vbook_no_payment_id'].booking_status).toBe('HANDED_OVER');
      expect(mockLedgerJournalsTable.length).toBe(0);
    });

    it('4.3 successfully refunds using resolved payment ID and updates ledger when gateway succeeds', async () => {
      const ownerId = 'owner_challenger_43';
      const token = createTestToken({ sub: ownerId, role: 'OWNER' });

      mockVehicleBookingsTable['vbook_success'] = {
        id: 'vbook_success',
        store_id: ownerId,
        booking_status: 'HANDED_OVER',
        security_deposit_paise: 300000,
        payment_id: 'pay_clean_success_123',
      };

      const initiateRefundSpy = vi.spyOn(razorpayRouteClient, 'initiateRefund').mockResolvedValueOnce({
        refundId: 'rfnd_success_abc',
        amountPaise: 300000,
        status: 'processed',
      });

      const req = new NextRequest('https://gorentls.com/api/payments/vehicle/return', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          bookingId: 'vbook_success',
          claimRaised: false,
        }),
      });

      const res = await handleVehicleReturn(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.bookingStatus).toBe('COMPLETED');

      // Verify DB mutations
      expect(mockVehicleBookingsTable['vbook_success'].booking_status).toBe('COMPLETED');
      expect(mockLedgerJournalsTable.length).toBe(1);
      expect(mockLedgerPostingsTable.length).toBe(2);

      initiateRefundSpy.mockRestore();
    });
  });

  // =========================================================================
  // Challenge 5: Owner Turnover Calculation Status Invariant (VULN-24, VULN-20)
  // =========================================================================
  describe('Challenge 5: Owner Turnover Calculation & Fail-Closed Invariants', () => {
    it('5.1 includes SUCCESS status payouts and excludes FAILED/REJECTED/CANCELLED payouts', async () => {
      mockCurrentUser = { id: 'owner_turnover_challenger_1', role: 'OWNER' };

      const now = new Date();
      mockPayoutsTable = [
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 300000, status: 'SUCCESS', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 200000, status: 'COMPLETED', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 150000, status: 'PROCESSED', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 100000, status: 'PAID', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 50000, status: 'PENDING', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 25000, status: 'PROCESSING', created_at: now.toISOString() },
        // These MUST be excluded:
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 1000000, status: 'FAILED', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 800000, status: 'REJECTED', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 400000, status: 'CANCELLED', created_at: now.toISOString() },
        { owner_id: 'owner_turnover_challenger_1', gross_amount: 200000, status: 'REVERSED', created_at: now.toISOString() },
      ];

      // Expected valid sum: 300000 + 200000 + 150000 + 100000 + 50000 + 25000 = 825,000 INR
      const res = await handleTurnoverGet();
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.totalTurnover).toBe(825000);
    });

    it('5.2 returns HTTP 500 and fails closed when payouts query encounters database error', async () => {
      mockCurrentUser = { id: 'owner_turnover_challenger_2', role: 'OWNER' };
      mockPayoutsError = { code: '57P01', message: 'Database connection aborted by administrator' };

      const res = await handleTurnoverGet();
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toBe('Database error calculating owner turnover');
    });
  });

  // =========================================================================
  // Challenge 6: Cron Feature Flag Fail-Closed Checks (VULN-19, R3.6)
  // =========================================================================
  describe('Challenge 6: Cron Feature Flag Strict Fail-Closed Checks', () => {
    it('6.1 payout-engine fails closed across various falsy or undefined feature flag values', async () => {
      const origFlag = process.env.ENABLE_PAYOUTS;

      const nonTrueValues = [undefined, '', 'false', '0', 'null', 'TRUE', 'disabled', 'no'];
      for (const val of nonTrueValues) {
        if (val === undefined) {
          delete process.env.ENABLE_PAYOUTS;
        } else {
          vi.stubEnv('ENABLE_PAYOUTS', val);
        }

        const req = new NextRequest('https://gorentls.com/api/jobs/payout-engine', {
          method: 'POST',
          headers: { authorization: 'Bearer mock_cron_secret_challenger' },
        });

        const res = await handlePayoutJob(req);
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.message).toBe('Payout engine is disabled by feature flag');
      }

      vi.stubEnv('ENABLE_PAYOUTS', origFlag);
    });

    it('6.2 refund-retry fails closed across various falsy or undefined feature flag values', async () => {
      const origFlag = process.env.ENABLE_REFUNDS;

      const nonTrueValues = [undefined, '', 'false', '0', 'null', 'TRUE', 'disabled', 'no'];
      for (const val of nonTrueValues) {
        if (val === undefined) {
          delete process.env.ENABLE_REFUNDS;
        } else {
          vi.stubEnv('ENABLE_REFUNDS', val);
        }

        const req = new NextRequest('https://gorentls.com/api/jobs/refund-retry', {
          method: 'POST',
          headers: { authorization: 'Bearer mock_cron_secret_challenger' },
        });

        const res = await handleRefundRetryJob(req);
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.message).toBe('Refund engine is disabled by feature flag');
      }

      vi.stubEnv('ENABLE_REFUNDS', origFlag);
    });
  });
});
