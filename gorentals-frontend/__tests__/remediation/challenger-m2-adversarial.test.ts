// gorentals-frontend/__tests__/remediation/challenger-m2-adversarial.test.ts
// Empirical Adversarial Challenge Suite: Milestone 2 (Auth Security & Invariant Hardening)
// Focus:
// 1. Concurrency and race conditions in session validation and token parsing (200 concurrent runs)
// 2. Token boundary attacks (alg: none, malformed tokens, expired, tampered signatures)
// 3. syncGoogleUser cross-user identity mutation and privilege escalation defense
// 4. Vehicle handover OTP bypass attacks (null/empty OTP, leading zeroes, whitespace, imposter)
// 5. Turnstile fail-closed behavior under network failure and missing secrets in production

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'crypto';

const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

// Mock cookies and headers for Next.js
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

vi.mock('@/services/invoicePdf', () => ({
  renderInvoicePdf: vi.fn(async () => Buffer.from('%PDF-1.4 Mock PDF Content')),
}));

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({
    isBlocked: false,
    limit: 100,
    remaining: 99,
    resetTime: Date.now() + 60000,
    retryAfterSeconds: 0,
  })),
}));

export const mockReleaseRouteHold = vi.fn().mockResolvedValue({ success: true });
vi.mock('@/lib/payments/razorpayClient', () => ({
  razorpayRouteClient: {
    releaseRouteHold: (...args: any[]) => mockReleaseRouteHold(...args),
  },
  sanitizeGatewayPayload: (p: any) => p,
}));

let mockUsersTable: Record<string, any> = {};
let mockVehicleBookingsTable: Record<string, any> = {};
let mockBookingsTable: Record<string, any> = {};
let mockLedgerJournalsTable: Record<string, any> = {};
let mockLedgerPostings: any[] = [];
let mockAuditLogs: any[] = [];

function createMockSupabaseAdmin() {
  return {
    from: (table: string) => {
      const queryState: any = {
        filters: {} as Record<string, any>,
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
        maybeSingle: vi.fn(async () => {
          if (table === 'users') {
            const user = mockUsersTable[queryState.filters.id];
            return { data: user || null, error: null };
          }
          if (table === 'vehicle_bookings') {
            const booking = mockVehicleBookingsTable[queryState.filters.id];
            return { data: booking || null, error: null };
          }
          if (table === 'bookings') {
            const booking = mockBookingsTable[queryState.filters.id];
            return { data: booking || null, error: null };
          }
          if (table === 'user_profiles') {
            return { data: { kyc_status: 'APPROVED' }, error: null };
          }
          if (table === 'owner_accounts') {
            return { data: null, error: null };
          }
          if (table === 'admin_users') {
            return { data: null, error: null };
          }
          return { data: null, error: null };
        }),
        single: vi.fn(async () => {
          if (table === 'ledger_journals') {
            const journalId = `journal_test_${Date.now()}`;
            mockLedgerJournalsTable[journalId] = { id: journalId };
            return { data: { id: journalId }, error: null };
          }
          if (table === 'vehicle_bookings') {
            const booking = mockVehicleBookingsTable[queryState.filters.id];
            return { data: booking || null, error: null };
          }
          return { data: { id: 'mock-id' }, error: null };
        }),
        insert: vi.fn((payload: any) => {
          if (table === 'ledger_postings') {
            if (Array.isArray(payload)) {
              mockLedgerPostings.push(...payload);
            } else {
              mockLedgerPostings.push(payload);
            }
          }
          if (table === 'admin_audit_logs') {
            mockAuditLogs.push(payload);
          }
          if (table === 'users') {
            mockUsersTable[payload.id] = { ...payload };
          }
          return {
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: { id: 'mock-insert-id', ...payload }, error: null })),
            })),
            error: null,
          };
        }),
        update: vi.fn((updatePayload: any) => ({
          eq: vi.fn(async (col: string, val: any) => {
            if (table === 'vehicle_bookings' && mockVehicleBookingsTable[val]) {
              Object.assign(mockVehicleBookingsTable[val], updatePayload);
            }
            if (table === 'users' && mockUsersTable[val]) {
              Object.assign(mockUsersTable[val], updatePayload);
            }
            return { data: null, error: null };
          }),
        })),
        upsert: vi.fn(async () => ({ error: null })),
      };
      return builder;
    },
    auth: {
      admin: {
        updateUserById: vi.fn(async () => ({ data: { user: {} }, error: null })),
        inviteUserByEmail: vi.fn(async () => ({ data: { user: { id: 'new-invited-id' } }, error: null })),
      },
    },
  };
}

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => createMockSupabaseAdmin(),
  getSupabaseServerClientCached: () => createMockSupabaseAdmin(),
  getSupabaseServerClient: () => createMockSupabaseAdmin(),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => createMockSupabaseAdmin(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => createMockSupabaseAdmin()),
}));

function createTestToken(payloadOptions: {
  sub: string;
  email?: string;
  role?: string;
  app_metadata?: Record<string, any>;
  user_metadata?: Record<string, any>;
  expOffsetSec?: number;
}): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const expOffset = payloadOptions.expOffsetSec !== undefined ? payloadOptions.expOffsetSec : 3600;
  const payload = {
    sub: payloadOptions.sub,
    email: payloadOptions.email || 'user@test.com',
    role: payloadOptions.role || 'authenticated',
    app_metadata: payloadOptions.app_metadata || {},
    user_metadata: payloadOptions.user_metadata || {},
    iat: now,
    exp: now + expOffset,
  };

  const b64Header = Buffer.from(JSON.stringify(header)).toString('base64url');
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TEST_SECRET).update(`${b64Header}.${b64Payload}`).digest('base64url');
  return `${b64Header}.${b64Payload}.${sig}`;
}


beforeEach(() => {
  vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-auth-sec.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key-sec');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-sec');
});

describe('Empirical Adversarial Stress Suite: Milestone 2 Auth Security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieMap.clear();
    mockHeaderMap.clear();
    mockUsersTable = {};
    mockVehicleBookingsTable = {};
    mockBookingsTable = {};
    mockLedgerJournalsTable = {};
    mockLedgerPostings = [];
    mockAuditLogs = [];
  });

  // =========================================================================
  // Challenge 1: Concurrency and Race Conditions in Token Parsing & Validation
  // =========================================================================
  describe('Challenge 1: Concurrency and Race Conditions in Session & Token Parsing', () => {
    it('handles 200 concurrent verifyAndParseToken calls across mixed valid/invalid/tampered tokens', async () => {
      const { verifyAndParseToken } = await import('@/utils/jwt');

      const validTokens = Array.from({ length: 50 }, (_, i) => ({
        token: createTestToken({ sub: `valid-user-${i}`, role: 'RENTER' }),
        expectedSub: `valid-user-${i}`,
        valid: true,
      }));

      const expiredTokens = Array.from({ length: 50 }, (_, i) => ({
        token: createTestToken({ sub: `expired-user-${i}`, role: 'RENTER', expOffsetSec: -3600 }),
        expectedSub: `expired-user-${i}`,
        valid: false,
        expired: true,
      }));

      const tamperedTokens = Array.from({ length: 50 }, (_, i) => {
        const raw = createTestToken({ sub: `tampered-user-${i}`, role: 'RENTER' });
        const parts = raw.split('.');
        return {
          token: `${parts[0]}.${parts[1]}.corrupted_signature_xyz_${i}`,
          valid: false,
        };
      });

      const malformedTokens = [
        { token: '', valid: false },
        { token: 'not.a.jwt', valid: false },
        { token: 'a.b', valid: false },
        { token: '...', valid: false },
        { token: 'Bearer valid-looking-string', valid: false },
        ...Array.from({ length: 45 }, (_, i) => ({
          token: `random-junk-data-${i}-x99`,
          valid: false,
        })),
      ];

      const allTests = [...validTokens, ...expiredTokens, ...tamperedTokens, ...malformedTokens];
      // Shuffle test array to maximize concurrent interleaving
      allTests.sort(() => Math.random() - 0.5);

      const results = await Promise.all(
        allTests.map(async (item) => {
          const parsed = await verifyAndParseToken(item.token);
          return { item, parsed };
        })
      );

      for (const res of results) {
        if (res.item.valid) {
          expect(res.parsed).not.toBeNull();
          expect(res.parsed?.sub).toBe((res.item as any).expectedSub);
        } else {
          // Both expired and tampered/malformed must fail closed (return null)
          expect(res.parsed).toBeNull();
        }
      }
    });

    it('rejects "none" algorithm attack tokens and fails closed', async () => {
      const { verifyAndParseToken } = await import('@/utils/jwt');

      const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const nonePayload = Buffer.from(JSON.stringify({ sub: 'admin-attacker', role: 'SUPER_ADMIN', exp: 9999999999 })).toString('base64url');
      
      const noneTokens = [
        `${noneHeader}.${nonePayload}.`,
        `${noneHeader}.${nonePayload}`,
        `${noneHeader}.${nonePayload}.none`,
      ];

      for (const token of noneTokens) {
        // verifyAndParseToken must reject alg: none by throwing an explicit algorithm error
        await expect(verifyAndParseToken(token)).rejects.toThrow(/Unsupported JWT algorithm: none/i);
      }
    });

    it('survives massive payload and special character injection without memory leaks or errors', async () => {
      const { verifyAndParseToken } = await import('@/utils/jwt');

      const hugePayload = 'A'.repeat(50000);
      const sqlInjectionSub = `admin'; DROP TABLE users; --' " OR 1=1 /*`;
      const token = createTestToken({
        sub: sqlInjectionSub,
        email: `${hugePayload}@test.com`,
      });

      const parsed = await verifyAndParseToken(token);
      expect(parsed).not.toBeNull();
      expect(parsed?.sub).toBe(sqlInjectionSub);
    });
  });

  // =========================================================================
  // Challenge 2: syncGoogleUser Cross-User Identity & Privilege Escalation
  // =========================================================================
  describe('Challenge 2: syncGoogleUser Cross-User Identity Mutation & Role Defense', () => {
    it('strictly rejects unauthenticated callers attempting to register or sync any user', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      // Zero cookies, zero session
      await expect(
        syncGoogleUser({
          id: 'victim-uuid-1',
          email: 'victim@test.com',
          user_type: 'RENTER',
        })
      ).rejects.toThrow(/Unauthorized/i);
    });

    it('strictly rejects cross-user impersonation where caller ID does not match target ID', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      const attackerId = 'attacker-uuid-1234';
      const victimId = 'victim-uuid-5678';

      const attackerToken = createTestToken({ sub: attackerId, email: 'attacker@evil.com' });
      mockCookieMap.set('gorentals_token', attackerToken);

      // Attacker attempts to hijack victim's profile
      await expect(
        syncGoogleUser({
          id: victimId,
          email: 'victim@innocent.com',
          user_type: 'OWNER',
        })
      ).rejects.toThrow(/Unauthorized: Valid authenticated caller session matching target user is required/i);
    });

    it('does NOT permit existing users to escalate role to ADMIN or SUPER_ADMIN', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      const userId = 'renter-uuid-escalation-target';
      mockUsersTable[userId] = {
        id: userId,
        email: 'user@test.com',
        user_type: 'RENTER',
      };

      const userToken = createTestToken({ sub: userId, email: 'user@test.com' });
      mockCookieMap.set('gorentals_token', userToken);

      // Caller attempts to pass user_type: 'ADMIN' as an existing user
      const result = await syncGoogleUser({
        id: userId,
        email: 'user@test.com',
        user_type: 'ADMIN' as any,
      });

      // Must NOT upgrade to ADMIN! Existing role must remain RENTER
      expect(result.user_type).toBe('RENTER');
      expect(mockUsersTable[userId].user_type).toBe('RENTER');
    });

    it('allows a legitimate renter to upgrade to OWNER with audit logging', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      const userId = 'renter-legit-owner-upgrade';
      mockUsersTable[userId] = {
        id: userId,
        email: 'owner@test.com',
        user_type: 'RENTER',
      };

      const userToken = createTestToken({ sub: userId, email: 'owner@test.com' });
      mockCookieMap.set('gorentals_token', userToken);

      const result = await syncGoogleUser({
        id: userId,
        email: 'owner@test.com',
        user_type: 'OWNER',
      });

      expect(result.success).toBe(true);
      expect(result.user_type).toBe('OWNER');
      expect(mockUsersTable[userId].user_type).toBe('OWNER');
      expect(mockAuditLogs.length).toBeGreaterThan(0);
      expect(mockAuditLogs[0].action).toBe('USER_ROLE_UPGRADE');
    });

    it('rejects calls with tampered caller tokens', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      const validToken = createTestToken({ sub: 'user-tampered-test', email: 'user@test.com' });
      const tamperedToken = `${validToken.slice(0, -10)}tampered00`;
      mockCookieMap.set('gorentals_token', tamperedToken);

      await expect(
        syncGoogleUser({
          id: 'user-tampered-test',
          email: 'user@test.com',
        })
      ).rejects.toThrow(/Unauthorized/i);
    });
  });

  // =========================================================================
  // Challenge 3: Vehicle Handover OTP Bypass Stress Testing
  // =========================================================================
  describe('Challenge 3: Vehicle Handover OTP Bypass Stress Testing', () => {
    it('fails closed when booking.handover_otp is null or empty in database', async () => {
      const { POST } = await import('@/app/api/payments/vehicle/handover/route');

      const ownerId = 'store-owner-uuid-empty-otp';
      const bookingId = 'vehicle-booking-empty-otp-db';

      mockUsersTable[ownerId] = { id: ownerId, user_type: 'OWNER', is_active: true };
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'CONFIRMED',
        handover_otp: null, // DB has null OTP!
        net_store_settlement_paise: 50000,
        route_transfer_id: 'tr_route_empty_otp',
      };

      const ownerToken = createTestToken({
        sub: ownerId,
        role: 'authenticated',
        app_metadata: { role: 'OWNER' },
      });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/handover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          bookingId,
          handoverOtp: '000000',
          drivingLicenceVerified: true,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
      expect(mockReleaseRouteHold).not.toHaveBeenCalled();
      expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('CONFIRMED');
    });

    it('enforces string equality and prevents leading-zero stripping issues', async () => {
      const { POST } = await import('@/app/api/payments/vehicle/handover/route');

      const ownerId = 'store-owner-uuid-leading-zero';
      const bookingId = 'vehicle-booking-leading-zero';

      mockUsersTable[ownerId] = { id: ownerId, user_type: 'OWNER', is_active: true };
      // OTP starts with '0'
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'CONFIRMED',
        handover_otp: '012345',
        base_rental_paise: 100000,
        total_rental_gst_paise: 18000,
        net_store_settlement_paise: 116000,
        income_tax_tds_paise: 1000,
        total_gst_tcs_paise: 1000,
        route_transfer_id: 'tr_leading_zero',
      };

      const ownerToken = createTestToken({ sub: ownerId, app_metadata: { role: 'OWNER' } });

      // Submitting '12345' (stripped leading zero) must FAIL
      const badReq = new NextRequest('http://localhost:3000/api/payments/vehicle/handover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          bookingId,
          handoverOtp: '12345', // Missing leading zero
          drivingLicenceVerified: true,
        }),
      });

      const res1 = await POST(badReq);
      expect(res1.status).toBe(401);
      expect(mockReleaseRouteHold).not.toHaveBeenCalled();

      // Submitting '012345' with whitespace trimming must PASS
      const goodReq = new NextRequest('http://localhost:3000/api/payments/vehicle/handover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          bookingId,
          handoverOtp: '  012345  ',
          drivingLicenceVerified: true,
        }),
      });

      const res2 = await POST(goodReq);
      expect(res2.status).toBe(200);
      expect(mockReleaseRouteHold).toHaveBeenCalledWith({
        transferId: 'tr_leading_zero',
        amountPaise: 116000,
      });
      expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('HANDED_OVER');
    });

    it('blocks handover when caller is neither store owner nor admin', async () => {
      const { POST } = await import('@/app/api/payments/vehicle/handover/route');

      const legitimateOwnerId = 'store-owner-uuid-real';
      const imposterId = 'imposter-uuid-bad';
      const bookingId = 'vehicle-booking-imposter-test';

      mockUsersTable[imposterId] = { id: imposterId, user_type: 'OWNER', is_active: true };
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: legitimateOwnerId,
        booking_status: 'CONFIRMED',
        handover_otp: '998877',
      };

      const imposterToken = createTestToken({
        sub: imposterId,
        role: 'authenticated',
        app_metadata: { role: 'OWNER' },
      });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/handover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${imposterToken}`,
        },
        body: JSON.stringify({
          bookingId,
          handoverOtp: '998877', // Correct OTP, but wrong caller!
          drivingLicenceVerified: true,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.message).toContain('Only the vehicle owner can execute handover');
    });

    it('blocks handover if booking is already HANDED_OVER (conflict guard)', async () => {
      const { POST } = await import('@/app/api/payments/vehicle/handover/route');

      const ownerId = 'store-owner-uuid-conflict';
      const bookingId = 'vehicle-booking-already-handed-over';

      mockUsersTable[ownerId] = { id: ownerId, user_type: 'OWNER', is_active: true };
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'HANDED_OVER', // Already handed over!
        handover_otp: '123456',
      };

      const ownerToken = createTestToken({ sub: ownerId, app_metadata: { role: 'OWNER' } });

      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/handover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          bookingId,
          handoverOtp: '123456',
          drivingLicenceVerified: true,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(409);
      expect(mockReleaseRouteHold).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // Challenge 4: Cloudflare Turnstile Network Failure & Production Isolation
  // =========================================================================
  describe('Challenge 4: Cloudflare Turnstile Network Failure & Production Isolation', () => {
    it('fails closed on network errors when contacting Cloudflare API', async () => {
      const { verifyTurnstileToken } = await import('@/utils/jwt');

      // Mock fetch to simulate Cloudflare endpoint outage
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network connection timeout (CF unreachable)')));

      try {
        vi.stubEnv('TURNSTILE_SECRET_KEY', 'valid-test-key');
        const result = await verifyTurnstileToken('mock-user-token', '1.2.3.4');
        expect(result).toBe(false);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('fails closed when Cloudflare returns HTTP 500 error response', async () => {
      const { verifyTurnstileToken } = await import('@/utils/jwt');

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        json: async () => ({ success: false, 'error-codes': ['internal-error'] }),
      } as any));

      try {
        vi.stubEnv('TURNSTILE_SECRET_KEY', 'valid-test-key');
        const result = await verifyTurnstileToken('mock-user-token', '1.2.3.4');
        expect(result).toBe(false);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
