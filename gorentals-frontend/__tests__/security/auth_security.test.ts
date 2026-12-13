// gorentals-frontend/__tests__/security/auth_security.test.ts
// Comprehensive Security Regression Suite for Milestone 2: Auth, Authorization & Invariant Hardening
// Verifies:
// 1. Elimination of client header trust in getLightweightUser (R3.3 & VULN-01)
// 2. Prevention of privilege escalation via user_metadata (VULN-02 & SEC-01)
// 3. Vehicle Handover OTP verification on escrow release (VULN-05 & SEC-06)
// 4. Cloudflare Turnstile enforcement on admin sign-in (VULN-17, SEC-07, SEC-08)
// 5. Fail-closed Turnstile token verification in production (VULN-17)
// 6. Secure caller session enforcement in syncGoogleUser (VULN-01)
// 7. Cryptographic admin session check in inviteTeamMemberAction (VULN-01)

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

// Mock pdf renderer
vi.mock('@/services/invoicePdf', () => ({
  renderInvoicePdf: vi.fn(async () => Buffer.from('%PDF-1.4 Mock PDF Content')),
}));

// Mock rate limiter to avoid network RPC calls in tests
vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({
    isBlocked: false,
    limit: 100,
    remaining: 99,
    resetTime: Date.now() + 60000,
    retryAfterSeconds: 0,
  })),
}));

// Mock Razorpay Route client for handover
export const mockReleaseRouteHold = vi.fn().mockResolvedValue({ success: true });
vi.mock('@/lib/payments/razorpayClient', () => ({
  razorpayRouteClient: {
    releaseRouteHold: (...args: any[]) => mockReleaseRouteHold(...args),
  },
  sanitizeGatewayPayload: (p: any) => p,
}));

// Database table storage for mocking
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
          if (table === 'user_profiles') {
            return { data: { kyc_status: 'APPROVED' }, error: null };
          }
          if (table === 'owner_accounts') {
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

/**
 * Generate test JWT helper with customizable claims
 */
function createTestToken(payloadOptions: {
  sub: string;
  email?: string;
  role?: string;
  app_metadata?: Record<string, any>;
  user_metadata?: Record<string, any>;
}): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: payloadOptions.sub,
    email: payloadOptions.email || 'user@test.com',
    role: payloadOptions.role || 'authenticated',
    app_metadata: payloadOptions.app_metadata || {},
    user_metadata: payloadOptions.user_metadata || {},
    iat: now,
    exp: now + 3600,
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

describe('Milestone 2 Security Audit & Invariants Suite', () => {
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
  // 1. Elimination of Client Header Trust (R3.3 & VULN-01)
  // ───────────────────────────────────────────────────────────────────────────
  describe('VULN-01 & R3.3: Client Header Trust Elimination in getLightweightUser', () => {
    it('returns null when x-user-id header is provided without a valid authenticated session', async () => {
      const { getLightweightUser } = await import('@/lib/auth');

      // Attacker injects admin identity via headers
      mockHeaderMap.set('x-user-id', 'admin-uuid-00000000');
      mockHeaderMap.set('x-user-role', 'SUPER_ADMIN');

      // Database has this admin
      mockUsersTable['admin-uuid-00000000'] = {
        id: 'admin-uuid-00000000',
        full_name: 'Admin User',
        user_type: 'SUPER_ADMIN',
      };

      // But NO valid cookie / token exists!
      const user = await getLightweightUser();

      // Must reject header trust and return null!
      expect(user).toBeNull();
    });

    it('returns authenticated user profile when a valid cryptographic session token is provided', async () => {
      const { getLightweightUser } = await import('@/lib/auth');

      const userId = 'legit-user-uuid-1111';
      mockUsersTable[userId] = {
        id: userId,
        full_name: 'Legit Renter',
        user_type: 'RENTER',
      };

      const validToken = createTestToken({
        sub: userId,
        email: 'renter@test.com',
        app_metadata: { role: 'RENTER' },
      });

      mockCookieMap.set('gorentals_token', validToken);

      const user = await getLightweightUser();
      expect(user).not.toBeNull();
      expect(user?.id).toBe(userId);
      expect(user?.role).toBe('RENTER');
    });

    it('inviteTeamMemberAction enforces verified admin session via getLightweightUser', async () => {
      const { inviteTeamMemberAction } = await import('@/app/actions/team');

      // Attacker tries to invite team member with spoofed header but no valid session
      mockHeaderMap.set('x-user-id', 'spoofed-admin-id');
      mockHeaderMap.set('x-user-role', 'SUPER_ADMIN');

      const result = await inviteTeamMemberAction({
        email: 'attacker@evil.com',
        role: 'SUPER_ADMIN',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Inadequate administrative clearing permissions');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Prevent Privilege Escalation via user_metadata (VULN-02 & SEC-01)
  // ───────────────────────────────────────────────────────────────────────────
  describe('VULN-02 & SEC-01: Privilege Escalation via user_metadata Elimination', () => {
    it('rejects admin access in resolveAuthenticatedAdmin when user_metadata.role is ADMIN but DB role is RENTER', async () => {
      const { resolveAuthenticatedAdmin } = await import('@/lib/compliance/server-auth');

      const maliciousUserId = 'attacker-uuid-9999';
      mockUsersTable[maliciousUserId] = {
        id: maliciousUserId,
        email: 'attacker@test.com',
        user_type: 'RENTER', // Authoritative DB role is RENTER!
      };

      // Attacker token has client-writable user_metadata.role = 'ADMIN'
      const maliciousToken = createTestToken({
        sub: maliciousUserId,
        email: 'attacker@test.com',
        user_metadata: { role: 'ADMIN', user_type: 'ADMIN' },
      });

      const req = new NextRequest('http://localhost:3000/api/compliance/audit', {
        headers: {
          authorization: `Bearer ${maliciousToken}`,
        },
      });

      const { context, errorResponse } = await resolveAuthenticatedAdmin(req);

      expect(context).toBeNull();
      expect(errorResponse).not.toBeNull();
      expect(errorResponse?.status).toBe(403);
      const json = await errorResponse?.json();
      expect(json.error).toContain('Forbidden');
    });

    it('allows admin access in resolveAuthenticatedAdmin when DB role confirms ADMIN', async () => {
      const { resolveAuthenticatedAdmin } = await import('@/lib/compliance/server-auth');

      const realAdminId = 'admin-uuid-7777';
      mockUsersTable[realAdminId] = {
        id: realAdminId,
        email: 'realadmin@gorentls.com',
        user_type: 'ADMIN',
      };

      const adminToken = createTestToken({
        sub: realAdminId,
        email: 'realadmin@gorentls.com',
        app_metadata: { role: 'ADMIN' },
      });

      const req = new NextRequest('http://localhost:3000/api/compliance/audit', {
        headers: {
          authorization: `Bearer ${adminToken}`,
        },
      });

      const { context, errorResponse } = await resolveAuthenticatedAdmin(req);
      expect(errorResponse).toBeNull();
      expect(context).not.toBeNull();
      expect(context?.userId).toBe(realAdminId);
      expect(context?.role).toBe('ADMIN');
    });

    it('rejects access to /api/invoices/[id]/pdf when user_metadata.role is admin but caller is not owner/renter/db-admin', async () => {
      const { GET } = await import('@/app/api/invoices/[id]/pdf/route');

      const attackerId = 'attacker-id-5555';
      mockUsersTable[attackerId] = {
        id: attackerId,
        user_type: 'RENTER',
      };

      // Booking belongs to someone else
      const bookingId = 'booking-uuid-target-123';
      mockBookingsTable[bookingId] = {
        id: bookingId,
        renter_id: 'legit-renter-999',
        owner_id: 'legit-owner-888',
        listings: { id: 'listing-1', owner_id: 'legit-owner-888' },
      };

      // Attacker token has user_metadata.role = 'admin'
      const maliciousToken = createTestToken({
        sub: attackerId,
        email: 'attacker@evil.com',
        user_metadata: { role: 'admin', user_type: 'admin' },
      });

      const req = new NextRequest(`http://localhost:3000/api/invoices/${bookingId}/pdf`, {
        headers: {
          authorization: `Bearer ${maliciousToken}`,
        },
      });

      const res = await GET(req, { params: Promise.resolve({ id: bookingId }) });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toBe('Forbidden');
    });

    it('allows access to /api/invoices/[id]/pdf when caller DB role confirms ADMIN', async () => {
      const { GET } = await import('@/app/api/invoices/[id]/pdf/route');

      const adminId = 'admin-id-real-999';
      mockUsersTable[adminId] = {
        id: adminId,
        user_type: 'ADMIN',
      };

      const bookingId = 'booking-uuid-target-456';
      mockBookingsTable[bookingId] = {
        id: bookingId,
        renter_id: 'renter-user-1',
        owner_id: 'owner-user-2',
        listings: { id: 'listing-2', owner_id: 'owner-user-2' },
      };

      const adminToken = createTestToken({
        sub: adminId,
        email: 'admin@gorentls.com',
        app_metadata: { role: 'ADMIN' },
      });

      const req = new NextRequest(`http://localhost:3000/api/invoices/${bookingId}/pdf`, {
        headers: {
          authorization: `Bearer ${adminToken}`,
        },
      });

      const res = await GET(req, { params: Promise.resolve({ id: bookingId }) });
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toBe('application/pdf');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Vehicle Handover OTP Verification (VULN-05 & SEC-06)
  // ───────────────────────────────────────────────────────────────────────────
  describe('VULN-05 & SEC-06: Vehicle Handover OTP Verification', () => {
    it('fails with 401 and does NOT release escrow funds when handoverOtp is mismatched', async () => {
      const { POST } = await import('@/app/api/payments/vehicle/handover/route');

      const ownerId = 'store-owner-uuid-4444';
      const bookingId = 'vehicle-booking-otp-test-1';

      mockUsersTable[ownerId] = { id: ownerId, user_type: 'OWNER', is_active: true };
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'CONFIRMED',
        handover_otp: '654321', // Expected correct OTP
        base_rental_paise: 100000,
        total_rental_gst_paise: 18000,
        net_store_settlement_paise: 116000,
        income_tax_tds_paise: 1000,
        total_gst_tcs_paise: 1000,
        route_transfer_id: 'tr_route_mock_123',
      };

      const ownerToken = createTestToken({
        sub: ownerId,
        role: 'authenticated',
        app_metadata: { role: 'OWNER' },
      });

      // Attacker or store owner submits an incorrect OTP: '000000'
      const req = new NextRequest('http://localhost:3000/api/payments/vehicle/handover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          bookingId,
          handoverOtp: '000000', // WRONG OTP
          drivingLicenceVerified: true,
          odometerReadingKm: 12500,
          fuelLevelPct: 100,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.message).toContain('Invalid or unverified handover OTP');

      // CRITICAL INVARIANT: releaseRouteHold must NEVER have been called!
      expect(mockReleaseRouteHold).not.toHaveBeenCalled();

      // Booking status must NOT have transitioned to HANDED_OVER
      expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('CONFIRMED');
    });

    it('succeeds and releases escrow hold when handoverOtp matches booking.handover_otp exactly', async () => {
      const { POST } = await import('@/app/api/payments/vehicle/handover/route');

      const ownerId = 'store-owner-uuid-4444';
      const bookingId = 'vehicle-booking-otp-test-2';

      mockUsersTable[ownerId] = { id: ownerId, user_type: 'OWNER', is_active: true };
      mockVehicleBookingsTable[bookingId] = {
        id: bookingId,
        store_id: ownerId,
        booking_status: 'CONFIRMED',
        handover_otp: '882244',
        base_rental_paise: 100000,
        total_rental_gst_paise: 18000,
        net_store_settlement_paise: 116000,
        income_tax_tds_paise: 1000,
        total_gst_tcs_paise: 1000,
        route_transfer_id: 'tr_route_mock_456',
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
          handoverOtp: '882244', // MATCHING OTP
          drivingLicenceVerified: true,
          odometerReadingKm: 15200,
          fuelLevelPct: 100,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.bookingStatus).toBe('HANDED_OVER');
      expect(mockReleaseRouteHold).toHaveBeenCalledWith({
        transferId: 'tr_route_mock_456',
        amountPaise: 116000,
      });
      expect(mockVehicleBookingsTable[bookingId].booking_status).toBe('HANDED_OVER');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Cloudflare Turnstile & Admin Sign-In Security (VULN-17, SEC-07, SEC-08)
  // ───────────────────────────────────────────────────────────────────────────
  describe('VULN-17 & SEC-07: Admin Sign-In Turnstile Token Enforcement', () => {
    it('fails closed when turnstile token is missing or empty in adminSignInAction', async () => {
      const { adminSignInAction } = await import('@/app/actions/auth');

      // Calling adminSignInAction without Turnstile token must be rejected
      const result = await adminSignInAction('admin@gorentls.com', 'SuperSecretPass123!', '');
      expect(result.error).toMatch(/verification.*required|Bot verification/i);
    });

    it('verifyTurnstileToken fails closed when TURNSTILE_SECRET_KEY is missing in production', async () => {
      const { verifyTurnstileToken } = await import('@/utils/jwt');

      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('TURNSTILE_SECRET_KEY', '');

      try {
        const isValid = await verifyTurnstileToken('mock-client-turnstile-token');
        // MUST fail closed (false), never bypass in production!
        expect(isValid).toBe(false);
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it('syncGoogleUser rejects calls without authenticated session matching target user', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      // Attacker attempts to call syncGoogleUser without session cookies
      await expect(
        syncGoogleUser({
          id: 'victim-user-id',
          email: 'victim@test.com',
          user_type: 'OWNER',
        })
      ).rejects.toThrow(/Unauthorized/i);
    });

    it('syncGoogleUser rejects calls when caller session does not match target user', async () => {
      const { syncGoogleUser } = await import('@/app/actions/auth');

      const callerId = 'caller-uuid-1111';
      const callerToken = createTestToken({ sub: callerId, email: 'caller@test.com' });
      mockCookieMap.set('gorentals_token', callerToken);

      // Caller tries to modify someone else's account
      await expect(
        syncGoogleUser({
          id: 'other-user-uuid-2222',
          email: 'other@test.com',
          user_type: 'OWNER',
        })
      ).rejects.toThrow(/Unauthorized/i);
    });
  });
});
