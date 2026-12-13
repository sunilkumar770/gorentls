// gorentals-frontend/__tests__/security/auth_adversarial_challenge.test.ts
// Empirical Adversarial Stress Test & Challenger Verification Suite for Milestone 2
// Author: Challenger M2 Sec 1 (teamwork_challenger)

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
  renderInvoicePdf: vi.fn(async () => Buffer.from('%PDF-1.4 Mock PDF Adversarial Content')),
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
          if (table === 'admin_users') {
            return { data: null, error: null };
          }
          if (table === 'user_profiles') {
            return { data: { kyc_status: 'APPROVED' }, error: null };
          }
          return { data: null, error: null };
        }),
        single: vi.fn(async () => {
          if (table === 'ledger_journals') {
            const journalId = `journal_adv_${Date.now()}`;
            mockLedgerJournalsTable[journalId] = { id: journalId };
            return { data: { id: journalId }, error: null };
          }
          if (table === 'vehicle_bookings') {
            const booking = mockVehicleBookingsTable[queryState.filters.id];
            return { data: booking || null, error: null };
          }
          return { data: { id: 'mock-adv-id' }, error: null };
        }),
        insert: vi.fn((payload: any) => {
          if (table === 'ledger_postings') {
            if (Array.isArray(payload)) {
              mockLedgerPostings.push(...payload);
            } else {
              mockLedgerPostings.push(payload);
            }
          }
          return {
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: { id: 'mock-insert-adv', ...payload }, error: null })),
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
        inviteUserByEmail: vi.fn(async () => ({ data: { user: { id: 'invited-adv-id' } }, error: null })),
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

function createTestToken(payloadOptions: {
  sub: string;
  email?: string;
  role?: string;
  app_metadata?: Record<string, any>;
  user_metadata?: Record<string, any>;
  expOffset?: number;
  secretKey?: string;
}): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: payloadOptions.sub,
    email: payloadOptions.email || 'user@adversarial-test.com',
    role: payloadOptions.role || 'authenticated',
    app_metadata: payloadOptions.app_metadata || {},
    user_metadata: payloadOptions.user_metadata || {},
    iat: now,
    exp: now + (payloadOptions.expOffset !== undefined ? payloadOptions.expOffset : 3600),
  };

  const b64Header = Buffer.from(JSON.stringify(header)).toString('base64url');
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const secret = payloadOptions.secretKey || TEST_SECRET;
  const sig = crypto.createHmac('sha256', secret).update(`${b64Header}.${b64Payload}`).digest('base64url');
  return `${b64Header}.${b64Payload}.${sig}`;
}


beforeEach(() => {
  vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-auth-sec.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key-sec');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-sec');
});

describe('Milestone 2 Adversarial Empirical Challenge Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieMap.clear();
    mockHeaderMap.clear();
    mockUsersTable = {};
    mockVehicleBookingsTable = {};
    mockBookingsTable = {};
    mockLedgerJournalsTable = {};
    mockLedgerPostings = [];
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 1. ADVERSARIAL HEADER SPOOFING & CASING CHALLENGES
  // ───────────────────────────────────────────────────────────────────────────
  describe('Challenge 1: Header Spoofing & Casing Invariants (R3.3 & VULN-01)', () => {
    const headerCasingAttacks = [
      { idHeader: 'x-user-id', roleHeader: 'x-user-role', value: 'admin-casing-1' },
      { idHeader: 'X-User-Id', roleHeader: 'X-User-Role', value: 'admin-casing-2' },
      { idHeader: 'X-USER-ID', roleHeader: 'X-USER-ROLE', value: 'admin-casing-3' },
      { idHeader: 'X-user-ID', roleHeader: 'X-user-ROLE', value: 'admin-casing-4' },
      { idHeader: 'x-user-id', roleHeader: 'x-user-role', value: '00000000-0000-0000-0000-000000000000' },
      { idHeader: 'x-user-id', roleHeader: 'x-user-role', value: "' OR '1'='1" },
      { idHeader: 'x-user-id', roleHeader: 'x-user-role', value: '<script>alert(1)</script>' },
    ];

    headerCasingAttacks.forEach((testCase, idx) => {
      it(`getLightweightUser rejects header injection attack #${idx + 1} (${testCase.idHeader}) without session`, async () => {
        const { getLightweightUser } = await import('@/lib/auth');

        mockHeaderMap.set(testCase.idHeader.toLowerCase(), testCase.value);
        mockHeaderMap.set(testCase.roleHeader.toLowerCase(), 'SUPER_ADMIN');

        mockUsersTable[testCase.value] = {
          id: testCase.value,
          full_name: 'Privileged Target',
          user_type: 'SUPER_ADMIN',
        };

        const result = await getLightweightUser();
        expect(result).toBeNull();
      });

      it(`getCurrentUser rejects header injection attack #${idx + 1} (${testCase.idHeader}) without cookie`, async () => {
        const { getCurrentUser } = await import('@/lib/auth');

        mockHeaderMap.set(testCase.idHeader.toLowerCase(), testCase.value);
        mockHeaderMap.set(testCase.roleHeader.toLowerCase(), 'SUPER_ADMIN');

        mockUsersTable[testCase.value] = {
          id: testCase.value,
          full_name: 'Privileged Target',
          user_type: 'SUPER_ADMIN',
        };

        const result = await getCurrentUser();
        expect(result).toBeNull();
      });
    });

    it('rejects getLightweightUser and getCurrentUser when cookie contains invalid / corrupted token', async () => {
      const { getLightweightUser, getCurrentUser } = await import('@/lib/auth');

      mockCookieMap.set('gorentals_token', 'malformed.jwt.token');

      expect(await getLightweightUser()).toBeNull();
      expect(await getCurrentUser()).toBeNull();
    });

    it('rejects getLightweightUser and getCurrentUser when cookie contains expired token', async () => {
      const { getLightweightUser, getCurrentUser } = await import('@/lib/auth');

      const expiredToken = createTestToken({
        sub: 'expired-user-id',
        expOffset: -100, // Expired in the past
      });

      mockCookieMap.set('gorentals_token', expiredToken);

      expect(await getLightweightUser()).toBeNull();
      expect(await getCurrentUser()).toBeNull();
    });

    it('rejects getLightweightUser and getCurrentUser when token signature uses invalid secret', async () => {
      const { getLightweightUser, getCurrentUser } = await import('@/lib/auth');

      const rogueToken = createTestToken({
        sub: 'rogue-attacker-id',
        secretKey: 'wrong-attacker-controlled-secret-key-that-is-long!',
      });

      mockCookieMap.set('gorentals_token', rogueToken);

      expect(await getLightweightUser()).toBeNull();
      expect(await getCurrentUser()).toBeNull();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. ADVERSARIAL USER_METADATA TAMPERING CHALLENGES
  // ───────────────────────────────────────────────────────────────────────────
  describe('Challenge 2: Metadata Tampering Privilege Escalation (VULN-02 & SEC-01)', () => {
    const metadataTamperingAttacks = [
      { user_metadata: { role: 'ADMIN' }, label: 'role: ADMIN' },
      { user_metadata: { role: 'SUPER_ADMIN' }, label: 'role: SUPER_ADMIN' },
      { user_metadata: { role: 'admin' }, label: 'role: admin (lowercase)' },
      { user_metadata: { user_type: 'ADMIN' }, label: 'user_type: ADMIN' },
      { user_metadata: { user_type: 'SUPER_ADMIN' }, label: 'user_type: SUPER_ADMIN' },
      { user_metadata: { role: 'SUPER_ADMIN', user_type: 'SUPER_ADMIN' }, label: 'dual super_admin claims' },
      { user_metadata: { role: 'ADMIN', user_type: 'ADMIN' }, label: 'dual admin claims' },
    ];

    metadataTamperingAttacks.forEach((attack, idx) => {
      it(`resolveAuthenticatedAdmin blocks privilege escalation attempt #${idx + 1} (${attack.label}) when DB is RENTER`, async () => {
        const { resolveAuthenticatedAdmin } = await import('@/lib/compliance/server-auth');

        const attackerId = `attacker-meta-${idx}`;
        mockUsersTable[attackerId] = {
          id: attackerId,
          email: `attacker${idx}@exploit.com`,
          user_type: 'RENTER',
        };

        const tamperedToken = createTestToken({
          sub: attackerId,
          email: `attacker${idx}@exploit.com`,
          user_metadata: attack.user_metadata,
        });

        const req = new NextRequest('http://localhost:3000/api/compliance/audit', {
          headers: {
            authorization: `Bearer ${tamperedToken}`,
          },
        });

        const { context, errorResponse } = await resolveAuthenticatedAdmin(req);
        expect(context).toBeNull();
        expect(errorResponse?.status).toBe(403);
      });

      it(`invoice PDF streaming route blocks unauthorized access attempt #${idx + 1} (${attack.label}) when DB is RENTER`, async () => {
        const { GET } = await import('@/app/api/invoices/[id]/pdf/route');

        const attackerId = `attacker-pdf-${idx}`;
        mockUsersTable[attackerId] = {
          id: attackerId,
          user_type: 'RENTER',
        };

        const bookingId = `booking-secret-${idx}`;
        mockBookingsTable[bookingId] = {
          id: bookingId,
          renter_id: 'legitimate-renter-999',
          owner_id: 'legitimate-owner-888',
          listings: { id: 'listing-x', owner_id: 'legitimate-owner-888' },
        };

        const tamperedToken = createTestToken({
          sub: attackerId,
          user_metadata: attack.user_metadata,
        });

        const req = new NextRequest(`http://localhost:3000/api/invoices/${bookingId}/pdf`, {
          headers: {
            authorization: `Bearer ${tamperedToken}`,
          },
        });

        const res = await GET(req, { params: Promise.resolve({ id: bookingId }) });
        expect(res.status).toBe(403);
      });
    });

    it('resolveAuthenticatedAdmin blocks access when DB user does not exist even if user_metadata claims SUPER_ADMIN', async () => {
      const { resolveAuthenticatedAdmin } = await import('@/lib/compliance/server-auth');

      const nonExistentUserId = 'ghost-user-uuid-does-not-exist';
      const ghostToken = createTestToken({
        sub: nonExistentUserId,
        user_metadata: { role: 'SUPER_ADMIN', user_type: 'SUPER_ADMIN' },
      });

      const req = new NextRequest('http://localhost:3000/api/compliance/audit', {
        headers: {
          authorization: `Bearer ${ghostToken}`,
        },
      });

      const { context, errorResponse } = await resolveAuthenticatedAdmin(req);
      expect(context).toBeNull();
      expect(errorResponse?.status).toBe(403);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. ADVERSARIAL VEHICLE HANDOVER OTP TAMPERING CHALLENGES
  // ───────────────────────────────────────────────────────────────────────────
  describe('Challenge 3: Vehicle Handover OTP Adversarial Tampering (VULN-05 & SEC-06)', () => {
    const dummyOtpAttacks = [
      { otp: '000000', expectedStatus: 401, label: 'all zeros' },
      { otp: ' ', expectedStatus: 401, label: 'single space' },
      { otp: '   ', expectedStatus: 401, label: 'multiple spaces' },
      { otp: '123455', expectedStatus: 401, label: 'off-by-one below' },
      { otp: '123457', expectedStatus: 401, label: 'off-by-one above' },
      { otp: '12345', expectedStatus: 401, label: 'truncated 5 digits' },
      { otp: '1234560', expectedStatus: 401, label: 'appended 7 digits' },
      { otp: "' OR '1'='1", expectedStatus: 401, label: 'SQL injection string' },
      { otp: '', expectedStatus: 400, label: 'empty string (missing check)' },
      { otp: null, expectedStatus: 400, label: 'null value (missing check)' },
      { otp: undefined, expectedStatus: 400, label: 'undefined value' },
    ];

    dummyOtpAttacks.forEach((testCase, idx) => {
      it(`handover endpoint rejects OTP attack #${idx + 1} (${testCase.label}) and NEVER releases route hold`, async () => {
        const { POST } = await import('@/app/api/payments/vehicle/handover/route');

        const ownerId = 'store-owner-adv-999';
        const bookingId = `adv-booking-${idx}`;

        mockUsersTable[ownerId] = { id: ownerId, user_type: 'OWNER', is_active: true };
        mockVehicleBookingsTable[bookingId] = {
          id: bookingId,
          store_id: ownerId,
          booking_status: 'CONFIRMED',
          handover_otp: '123456', // Legitimate OTP
          base_rental_paise: 200000,
          total_rental_gst_paise: 36000,
          net_store_settlement_paise: 232000,
          route_transfer_id: `tr_adv_route_${idx}`,
        };

        const ownerToken = createTestToken({
          sub: ownerId,
          role: 'authenticated',
          app_metadata: { role: 'OWNER' },
        });

        const reqBody: any = {
          bookingId,
          drivingLicenceVerified: true,
          odometerReadingKm: 10000,
          fuelLevelPct: 100,
        };
        if (testCase.otp !== undefined) {
          reqBody.handoverOtp = testCase.otp;
        }

        const req = new NextRequest('http://localhost:3000/api/payments/vehicle/handover', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify(reqBody),
        });

        const res = await POST(req);
        expect(res.status).toBe(testCase.expectedStatus);

        // INVARIANT 1: releaseRouteHold must NEVER be invoked!
        expect(mockReleaseRouteHold).not.toHaveBeenCalled();

        // INVARIANT 2: Booking status remains CONFIRMED
        expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('CONFIRMED');
      });
    });

    it('rejects handover when booking.handover_otp is null in database even if caller submits empty or dummy OTP', async () => {
      const { POST } = await import('@/app/api/payments/vehicle/handover/route');

      const ownerId = 'store-owner-null-otp';
      const bookingId = 'adv-booking-null-otp-in-db';

      mockUsersTable[ownerId] = { id: ownerId, user_type: 'OWNER', is_active: true };
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'CONFIRMED',
        handover_otp: null, // Null in DB!
        base_rental_paise: 200000,
        net_store_settlement_paise: 232000,
        route_transfer_id: 'tr_null_otp_route',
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
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. ADVERSARIAL TURNSTILE & ADMIN ACTION CHALLENGES
  // ───────────────────────────────────────────────────────────────────────────
  describe('Challenge 4: Cloudflare Turnstile & Admin Action Challenges (VULN-17, SEC-07, SEC-08)', () => {
    it('adminSignInAction rejects empty, whitespace, and undefined Turnstile tokens', async () => {
      const { adminSignInAction } = await import('@/app/actions/auth');

      const emptyRes = await adminSignInAction('admin@test.com', 'Pass!', '');
      expect(emptyRes.error).toMatch(/verification.*required|Bot verification/i);

      const whitespaceRes = await adminSignInAction('admin@test.com', 'Pass!', '     ');
      expect(whitespaceRes.error).toMatch(/verification.*required|Bot verification/i);

      const undefinedRes = await adminSignInAction('admin@test.com', 'Pass!', undefined);
      expect(undefinedRes.error).toMatch(/verification.*required|Bot verification/i);
    });

    it('verifyTurnstileToken strictly fails closed in production with missing secret key', async () => {
      const { verifyTurnstileToken } = await import('@/utils/jwt');

      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('TURNSTILE_SECRET_KEY', '');

      try {
        const result = await verifyTurnstileToken('some-turnstile-token');
        expect(result).toBe(false);
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it('verifyTurnstileToken fails when token is empty string', async () => {
      const { verifyTurnstileToken } = await import('@/utils/jwt');
      const result = await verifyTurnstileToken('');
      expect(result).toBe(false);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 5. INSECURE ACTION CALLER BOUNDARY CHALLENGES
  // ───────────────────────────────────────────────────────────────────────────
  describe('Challenge 5: Insecure Action Caller Boundary Checks', () => {
    it('syncGoogleUser rejects cross-account mutation attempts', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      const legitCallerId = 'legit-caller-uuid-001';
      const legitToken = createTestToken({ sub: legitCallerId });
      mockCookieMap.set('gorentals_token', legitToken);

      // Caller tries to modify victim account
      await expect(
        syncGoogleUser({
          id: 'victim-uuid-002',
          email: 'victim@target.com',
          user_type: 'OWNER',
        })
      ).rejects.toThrow(/Unauthorized/i);
    });

    it('inviteTeamMemberAction blocks invitation when caller DB user is RENTER despite token claims', async () => {
      const { inviteTeamMemberAction } = await import('@/app/actions/team');

      const maliciousCallerId = 'renter-pretending-to-be-admin';
      mockUsersTable[maliciousCallerId] = {
        id: maliciousCallerId,
        user_type: 'RENTER', // Authoritative DB role is RENTER!
      };

      const forgedToken = createTestToken({
        sub: maliciousCallerId,
        app_metadata: { role: 'ADMIN' },
      });
      mockCookieMap.set('gorentals_token', forgedToken);

      const result = await inviteTeamMemberAction({
        email: 'invited@evil.com',
        role: 'ADMIN',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Inadequate administrative clearing permissions');
    });

    it('inviteTeamMemberAction blocks regular ADMIN from inviting SUPER_ADMIN', async () => {
      const { inviteTeamMemberAction } = await import('@/app/actions/team');

      const regularAdminId = 'regular-admin-uuid-123';
      mockUsersTable[regularAdminId] = {
        id: regularAdminId,
        user_type: 'ADMIN',
      };

      const adminToken = createTestToken({
        sub: regularAdminId,
        app_metadata: { role: 'ADMIN' },
      });
      mockCookieMap.set('gorentals_token', adminToken);

      const result = await inviteTeamMemberAction({
        email: 'newsuperadmin@test.com',
        role: 'SUPER_ADMIN',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Only Super Administrators can invite or provision Super Admin');
    });
  });
});
