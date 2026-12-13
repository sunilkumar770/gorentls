// __tests__/security/vehicle-checkout-security-audit.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { generateTestJWT } from '../helpers/mockHarness';

const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

// Mock Razorpay route client
vi.mock('@/lib/payments/razorpayClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/payments/razorpayClient')>();
  return {
    ...actual,
    razorpayRouteClient: {
      ...actual.razorpayRouteClient,
      createOrder: vi.fn().mockImplementation(async (params) => ({
        orderId: 'order_mock_sec_123',
        amountPaise: params.amountPaise,
        currency: 'INR',
      })),
      verifyWebhookSignature: vi.fn().mockImplementation((body, signature, secret) => {
        return signature === 'valid_mock_signature';
      }),
    },
    sanitizeGatewayPayload: vi.fn().mockImplementation((payload) => payload),
  };
});

const TEST_RENTER_ID = 'renter-sec-uuid-1111';
const TEST_OWNER_ID = 'owner-sec-uuid-2222';
const TEST_VEHICLE_ID = 'vehicle-sec-uuid-3333';

let mockListing: any;
let mockOwnerAccount: any;
let mockTaxProfile: any;
let mockGstReg: any;

// Mock Supabase admin client
vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => ({
    from: (table: string) => {
      const builder: any = {
        select: vi.fn(() => builder),
        eq: vi.fn(() => builder),
        is: vi.fn(() => builder),
        maybeSingle: vi.fn(async () => {
          if (table === 'listings') return { data: mockListing, error: null };
          if (table === 'owner_accounts') return { data: mockOwnerAccount, error: null };
          if (table === 'owner_tax_profiles') return { data: mockTaxProfile, error: null };
          if (table === 'owner_gst_registrations') return { data: mockGstReg, error: null };
          if (table === 'store_fy_tax_accumulators') return { data: { cumulative_gross_paise_fy: 0, net_tds_deducted_paise_fy: 0 }, error: null };
          if (table === 'users') return { data: { id: TEST_RENTER_ID, user_type: 'RENTER', is_active: true }, error: null };
          return { data: null, error: null };
        }),
        insert: vi.fn(() => ({
          select: vi.fn(() => ({
            single: vi.fn(async () => ({
              data: { id: 'booking_mock_sec_999' },
              error: null,
            })),
          })),
        })),
        update: vi.fn(() => builder),
      };
      return builder;
    },
  }),
}));

import { POST as vehicleCheckoutHandler } from '@/app/api/payments/vehicle/checkout/route';
import { POST as vehicleWebhookHandler } from '@/app/api/webhooks/razorpay-vehicle/route';
import { PATCH as publishPatchHandler, POST as publishPostHandler } from '@/app/api/owner/listings/[id]/publish/route';
import { razorpayRouteClient } from '@/lib/payments/razorpayClient';


beforeEach(() => {
  vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-security.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-sec');
  vi.stubEnv('FEATURE_PLATFORM_COLLECTION', 'true');
  vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');
});

describe('Security & Penetration Audit Suite — Payment & Gate Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockListing = {
      id: TEST_VEHICLE_ID,
      owner_id: TEST_OWNER_ID,
      title: 'Commercial Self-Drive SUV',
      category: 'cars',
      price_per_day: 5000, // Rs 5,000 / day
      security_deposit: 10000, // Rs 10,000 deposit
      is_published: true,
      specifications: {
        sub_merchant_account_id: 'acc_sec_merchant_1',
        plate_style: 'BLACK_WITH_YELLOW_COMMERCIAL',
        commercial_insurance_active: true,
        rc_expiry_utc: '2029-01-01T00:00:00Z',
        permit_expiry_utc: '2029-01-01T00:00:00Z',
        fitness_expiry_utc: '2029-01-01T00:00:00Z',
        puc_expiry_utc: '2029-01-01T00:00:00Z',
        insurance_expiry_utc: '2029-01-01T00:00:00Z',
      },
    };

    mockOwnerAccount = {
      id: TEST_OWNER_ID,
      onboarding_status: 'APPROVED',
      marketplace_status: 'ACTIVE',
      legal_entity_type: 'INDIVIDUAL',
    };

    mockTaxProfile = {
      owner_id: TEST_OWNER_ID,
      pan_hash: 'hash_test_pan',
      effective_to: null,
    };

    mockGstReg = {
      owner_id: TEST_OWNER_ID,
      state_code: '36',
      verification_status: 'VERIFIED_ACTIVE',
    };
  });

  describe('1. Vehicle Checkout Price Tampering & Four-Gate Protection', () => {
    it('1.0 rejects platform checkout when PLATFORM_COLLECTION is disabled (Phase 1 invariant)', async () => {
      const orig = process.env.FEATURE_PLATFORM_COLLECTION;
      vi.stubEnv('FEATURE_PLATFORM_COLLECTION', 'false');
      try {
        const token = generateTestJWT({ sub: TEST_RENTER_ID, role: 'RENTER' });
        const req = new NextRequest('http://localhost:3000/api/payments/vehicle/checkout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            vehicleId: TEST_VEHICLE_ID,
            startDateUtc: '2026-11-01T00:00:00Z',
            endDateUtc: '2026-11-04T00:00:00Z',
          }),
        });

        const res = await vehicleCheckoutHandler(req);
        const data = await res.json();
        expect(res.status).toBe(403);
        expect(data.code).toBe('PLATFORM_COLLECTION_DISABLED');
      } finally {
        vi.stubEnv('FEATURE_PLATFORM_COLLECTION', orig);
      }
    });

    it('1.1 rejects when client attempts price manipulation (tampered grossCustomerPaymentPaise)', async () => {
      // Attacker attempts to pay 100 paise (₹1) for a ₹27,700 vehicle booking
      const token = generateTestJWT({
        sub: TEST_RENTER_ID,
        role: 'RENTER',
      });

      const tamperedBody = {
        vehicleId: TEST_VEHICLE_ID,
        startDateUtc: '2026-11-01T00:00:00Z',
        endDateUtc: '2026-11-04T00:00:00Z', // 3 days: 3 * 5000 = 15,000 base + 18% GST (2,700) + 10,000 deposit = 27,700 INR = 2,770,000 paise
        grossCustomerPaymentPaise: 100, // TAMPERED: ₹1
        baseRentalPaise: 100,
        refundableDepositPaise: 0,
      };

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(tamperedBody),
      });

      const res = await vehicleCheckoutHandler(req);
      const data = await res.json();

      // Route rejects with 400 Bad Request (PRICE_TAMPER_DETECTED)
      expect(res.status).toBe(400);
      expect(data.code).toBe('PRICE_TAMPER_DETECTED');
      expect(razorpayRouteClient.createOrder).not.toHaveBeenCalled();
    });

    it('1.2 hard-rejects self-booking attempts in vehicle checkout', async () => {
      // Owner tries to book their own vehicle
      const token = generateTestJWT({
        sub: TEST_OWNER_ID,
        role: 'OWNER',
      });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          vehicleId: TEST_VEHICLE_ID,
          startDateUtc: '2026-11-01T00:00:00Z',
          endDateUtc: '2026-11-04T00:00:00Z',
        }),
      });

      const res = await vehicleCheckoutHandler(req);
      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.message).toBe('You cannot book your own vehicle listing');
    });

    it('1.3 hard-blocks checkout if vehicle or store fails Four-Gate check', async () => {
      // Listing is marked unpublished / draft
      mockListing.is_published = false;

      const token = generateTestJWT({
        sub: TEST_RENTER_ID,
        role: 'RENTER',
      });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          vehicleId: TEST_VEHICLE_ID,
          startDateUtc: '2026-11-01T00:00:00Z',
          endDateUtc: '2026-11-04T00:00:00Z',
        }),
      });

      const res = await vehicleCheckoutHandler(req);
      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.error).toBe('FourGateCheckBlocked');
    });
  });

  describe('2. Vehicle Webhook Signature Verification Fail-Closed', () => {
    it('2.1 rejects webhooks missing signature with 400/401', async () => {
      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ event: 'payment.captured' }),
      });

      const res = await vehicleWebhookHandler(req);
      expect([400, 401]).toContain(res.status);
    });

    it('2.2 rejects invalid signatures fail-closed regardless of environment', async () => {
      const req = new NextRequest('http://localhost:3000/api/webhooks/razorpay-vehicle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': 'forged_attacker_signature',
        },
        body: JSON.stringify({ event: 'payment.captured' }),
      });

      const res = await vehicleWebhookHandler(req);
      expect([400, 401]).toContain(res.status);
    });
  });

  describe('3. Listing Publication Route HTTP Method Compatibility', () => {
    it('3.1 exports both PATCH and POST handlers on /api/owner/listings/[id]/publish', () => {
      expect(typeof publishPatchHandler).toBe('function');
      expect(typeof publishPostHandler).toBe('function');
    });
  });
});
