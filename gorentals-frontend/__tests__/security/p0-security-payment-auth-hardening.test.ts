import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'crypto';


const TEST_USER_ID = 'renter-p0-1111';
const TEST_OWNER_ID = 'owner-p0-2222';
const TEST_VEHICLE_ID = 'vehicle-p0-3333';

let mockAuthResult: any;
let mockBookingRow: any;
let mockUpdateCalls: Array<{ table: string; payload: any; eqArgs: Array<[string, any]> }>;
let mockDeleteCalls: Array<{ table: string; eqArgs: Array<[string, any]> }>;
let mockWebhookEventsStore: Set<string>;
let mockProcessedEventsStore: Set<string>;
let mockRpcImpl: (fn: string, args: any) => Promise<any>;
let mockOwnerAccountRow: any;
let mockKycAppRow: any;
let mockUserProfileRow: any;
let mockListingRow: any;

vi.mock('@/lib/auth/verifyHybridRequestAuth', () => ({
  verifyHybridRequestAuth: vi.fn(async () => mockAuthResult),
}));

vi.mock('@/lib/payments/outboxWorker', () => ({
  processPaymentCapturedEvent: vi.fn(async () => ({ success: true })),
}));

vi.mock('@/lib/payments/razorpayClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/payments/razorpayClient')>();
  return {
    ...actual,
    razorpayRouteClient: {
      ...actual.razorpayRouteClient,
      createOrder: vi.fn(async (params: any) => ({
        orderId: 'order_mock_p0_1',
        amountPaise: params.amountPaise,
        currency: 'INR',
      })),
    },
  };
});

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    rpc: vi.fn((fn: string, args: any) => mockRpcImpl(fn, args)),
    from: vi.fn((table: string) => {
      const state: { eqs: Array<[string, any]>; mode: string; payload?: any } = {
        eqs: [],
        mode: 'select',
      };

      const builder: any = {
        select: vi.fn(() => builder),
        is: vi.fn(() => builder),
        eq: vi.fn((col: string, val: any) => {
          state.eqs.push([col, val]);
          if (state.mode === 'delete') {
            mockDeleteCalls.push({ table, eqArgs: [...state.eqs] });
            if (table === 'webhook_events' && col === 'event_id') {
              mockWebhookEventsStore.delete(String(val));
            }
            if (table === 'processed_events' && col === 'razorpay_payment_id') {
              mockProcessedEventsStore.delete(String(val));
            }
          }
          return builder;
        }),
        maybeSingle: vi.fn(async () => {
          if (table === 'vehicle_bookings') return { data: mockBookingRow, error: null };
          if (table === 'listings') return { data: mockListingRow, error: null };
          if (table === 'owner_accounts') return { data: mockOwnerAccountRow, error: null };
          if (table === 'owner_kyc_applications') return { data: mockKycAppRow, error: null };
          if (table === 'user_profiles') return { data: mockUserProfileRow, error: null };
          if (table === 'bookings') {
            return {
              data: {
                id: 'booking-webhook-1',
                booking_status: 'PENDING_PAYMENT',
                status: 'PENDING_PAYMENT',
                razorpay_order_id: 'order_wh_1',
                advance_amount_paise: 100000,
                balance_handover_paise: 0,
                total_amount: 1000,
                renter_id: TEST_USER_ID,
                listing: { owner_id: TEST_OWNER_ID, title: 'Innova Crysta' },
              },
              error: null,
            };
          }
          if (table === 'payments') return { data: null, error: null };
          if (table === 'user_settings') return { data: { auto_approve_bookings: false }, error: null };
          return { data: null, error: null };
        }),
        single: vi.fn(async () => {
          if (state.mode === 'update' && table === 'vehicle_bookings') {
            mockUpdateCalls.push({ table, payload: state.payload, eqArgs: [...state.eqs] });
            return {
              data: { ...mockBookingRow, ...state.payload },
              error: null,
            };
          }
          return { data: { id: 'booking_new_1' }, error: null };
        }),
        insert: vi.fn(async (row: any) => {
          if (table === 'webhook_events') {
            const key = String(row.event_id);
            if (mockWebhookEventsStore.has(key)) {
              return { error: { code: '23505', message: 'duplicate key' } };
            }
            mockWebhookEventsStore.add(key);
            return { error: null };
          }
          if (table === 'processed_events') {
            const key = String(row.razorpay_payment_id);
            if (mockProcessedEventsStore.has(key)) {
              return { error: { code: '23505', message: 'duplicate key' } };
            }
            mockProcessedEventsStore.add(key);
            return { error: null };
          }
          return { error: null };
        }),
        update: vi.fn((payload: any) => {
          state.mode = 'update';
          state.payload = payload;
          return {
            eq: vi.fn((col: string, val: any) => {
              state.eqs.push([col, val]);
              const chain: any = {
                eq: vi.fn((c2: string, v2: any) => {
                  state.eqs.push([c2, v2]);
                  return chain;
                }),
                select: vi.fn(() => ({
                  single: vi.fn(async () => {
                    mockUpdateCalls.push({ table, payload, eqArgs: [...state.eqs] });
                    return { data: { ...mockBookingRow, ...payload }, error: null };
                  }),
                  maybeSingle: vi.fn(async () => {
                    mockUpdateCalls.push({ table, payload, eqArgs: [...state.eqs] });
                    return { data: { ...mockBookingRow, ...payload }, error: null };
                  }),
                })),
                then: (resolve: any) => {
                  mockUpdateCalls.push({ table, payload, eqArgs: [...state.eqs] });
                  return Promise.resolve({ error: null }).then(resolve);
                },
              };
              return chain;
            }),
          };
        }),
        delete: vi.fn(() => {
          state.mode = 'delete';
          return builder;
        }),
        then: (resolve: any) => Promise.resolve({ error: null }).then(resolve),
      };

      // Ensure insert().select().single() works for vehicle_bookings
      if (table === 'vehicle_bookings') {
        builder.insert = vi.fn(() => ({
          select: vi.fn(() => ({
            single: vi.fn(async () => ({ data: { id: 'booking_created_1' }, error: null })),
          })),
        }));
      }

      return builder;
    }),
  })),
}));

import { POST as verifyPost } from '@/app/api/payments/vehicle/verify/route';
import { POST as webhookPost } from '@/app/api/webhooks/razorpay/route';
import { POST as checkoutPost } from '@/app/api/payments/vehicle/checkout/route';


beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-p0.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-p0');
  vi.stubEnv('SUPABASE_JWT_SECRET', 'test-jwt-secret-key-at-least-32-chars-long!');
  vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'whsec_test_p0_secret_123456');
  vi.stubEnv('RAZORPAY_KEY_SECRET', 'rzp_test_p0_secret_123456');
  vi.stubEnv('FEATURE_PLATFORM_COLLECTION', 'true');
  vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');
});

describe('Sprint 1 P0 Security, Payment & Auth Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateCalls = [];
    mockDeleteCalls = [];
    mockWebhookEventsStore = new Set();
    mockProcessedEventsStore = new Set();

    mockAuthResult = {
      auth: { user: { id: TEST_USER_ID, email: 'renter@gorentls.com' }, role: 'RENTER' },
      errorResponse: null,
    };

    mockBookingRow = {
      id: 'booking-v-1',
      renter_id: TEST_USER_ID,
      store_id: TEST_OWNER_ID,
      booking_status: 'AWAITING_PAYMENT',
      payment_order_id: 'order_legit_111',
      gross_payment_paise: 150000,
      handover_otp: null,
    };

    mockListingRow = {
      id: TEST_VEHICLE_ID,
      owner_id: TEST_OWNER_ID,
      title: 'Toyota Innova Crysta',
      category: 'cars',
      price_per_day: 3000,
      security_deposit: 5000,
      is_published: true,
      specifications: {
        sub_merchant_account_id: 'acc_verified_1',
        plate_style: 'BLACK_WITH_YELLOW_COMMERCIAL',
        commercial_insurance_active: true,
      },
    };

    mockOwnerAccountRow = null;
    mockKycAppRow = null;
    mockUserProfileRow = null;

    mockRpcImpl = async () => ({ data: { success: true }, error: null });
  });

  it('SEC-01: vehicle/verify rejects mismatched razorpay_order_id vs booking.payment_order_id with 400', async () => {
    const req = new Request('http://localhost:3000/api/payments/vehicle/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: 'booking-v-1',
        razorpay_order_id: 'order_attacker_999',
        razorpay_payment_id: 'pay_valid_1',
        razorpay_signature: 'valid_mock_signature',
      }),
    });

    const res = await verifyPost(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toBe('Order does not match booking');
    expect(data.code).toBe('ORDER_MISMATCH');
  });

  it('SEC-02: vehicle/verify passes .eq("booking_status", "AWAITING_PAYMENT") on atomic update', async () => {
    const req = new Request('http://localhost:3000/api/payments/vehicle/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: 'booking-v-1',
        razorpay_order_id: 'order_legit_111',
        razorpay_payment_id: 'pay_valid_1',
        razorpay_signature: 'valid_mock_signature',
      }),
    });

    const res = await verifyPost(req);
    expect(res.status).toBe(200);

    expect(mockUpdateCalls.length).toBeGreaterThan(0);
    const bookingUpdate = mockUpdateCalls.find((u) => u.table === 'vehicle_bookings');
    expect(bookingUpdate).toBeDefined();
    expect(bookingUpdate!.eqArgs).toContainEqual(['booking_status', 'AWAITING_PAYMENT']);
  });

  it('SEC-03: webhooks/razorpay releases idempotency lock when downstream RPC fails so retry succeeds', async () => {
    const payload = {
      event: 'payment.captured',
      created_at: 1720000100,
      payload: {
        payment: {
          entity: {
            id: 'pay_retry_1',
            order_id: 'order_wh_1',
            amount: 100000,
            notes: { booking_id: 'booking-webhook-1', payment_kind: 'ADVANCE' },
          },
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(rawBody)
      .digest('hex');

    // First attempt: RPC fails transiently
    mockRpcImpl = async () => ({ data: null, error: { message: 'deadlock detected' } });

    const req1 = new Request('http://localhost:3000/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'x-razorpay-signature': signature,
        'x-razorpay-event-id': 'evt_retry_test_1',
      },
      body: rawBody,
    });
    const res1 = await webhookPost(req1);
    expect(res1.status).toBe(500);

    // Retry attempt: RPC succeeds and must NOT be swallowed as "Already processed"
    mockRpcImpl = async () => ({ data: { success: true }, error: null });

    const req2 = new Request('http://localhost:3000/api/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'x-razorpay-signature': signature,
        'x-razorpay-event-id': 'evt_retry_test_1',
      },
      body: rawBody,
    });
    const res2 = await webhookPost(req2);
    const data2 = await res2.json();

    expect(res2.status).toBe(200);
    expect(data2.message).not.toBe('Already processed');
  });

  it('SEC-05: vehicle/checkout fails closed when ownerAccount is null/unverified', async () => {
    mockOwnerAccountRow = null;
    mockKycAppRow = null;
    mockUserProfileRow = null;

    const req = new NextRequest('http://localhost:3000/api/payments/vehicle/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vehicleId: TEST_VEHICLE_ID,
        startDateUtc: '2026-12-20T00:00:00Z',
        endDateUtc: '2026-12-22T00:00:00Z',
      }),
    });

    const res = await checkoutPost(req);
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toBe('FourGateCheckBlocked');
    expect(data.failedGates).toContain('GATE_1_STORE_KYC');
  });
});
