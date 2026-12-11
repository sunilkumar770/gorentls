import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { generateTestJWT } from '../helpers/mockHarness';

const TEST_JWT_SECRET = 'sprint4a-test-jwt-secret-key-at-least-32-chars!';
const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const RENTER_ID = '22222222-2222-4222-a222-222222222222';
const ADMIN_ID = '33333333-3333-4333-a333-333333333333';
const INACTIVE_ID = '44444444-4444-4444-a444-444444444444';
const MISSING_ID = '55555555-5555-4555-a555-555555555555';
const DRAFT_LISTING_ID = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const VERIFIED_LISTING_ID = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const BOOKING_UUID = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';

const mockCookieMap = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (mockCookieMap.has(name) ? { value: mockCookieMap.get(name)! } : undefined),
    set: (name: string, value: string) => mockCookieMap.set(name, value),
    delete: (name: string) => mockCookieMap.delete(name),
    getAll: () => Array.from(mockCookieMap.entries()).map(([name, value]) => ({ name, value })),
  })),
  headers: vi.fn(async () => new Map()),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({
    isBlocked: false,
    limit: 30,
    remaining: 29,
    retryAfterSeconds: 0,
  })),
}));

vi.mock('@/services/reconciliationRunner', () => ({
  runReconciliationJob: vi.fn(async () => ({
    success: true,
    checked: 0,
    reconciled: 0,
  })),
}));

const mockStore = vi.hoisted(() => {
  const state = {
    users: [] as any[],
    listings: [] as any[],
    bookings: [] as any[],
    pushDevices: [] as any[],
  };

  function createClient() {
    return {
      rpc: vi.fn(async () => ({ data: null, error: new Error('No RPC') })),
      from: vi.fn((table: string) => {
        const filters: { field: string; op: string; val: any }[] = [];
        let pendingUpdate: any = null;
        let isSingle = false;

        const getRows = () => {
          if (table === 'users') return state.users;
          if (table === 'listings') return state.listings;
          if (table === 'bookings') return state.bookings;
          if (table === 'user_push_devices') return state.pushDevices;
          return [];
        };

        const applyFilters = (rows: any[]) =>
          rows.filter((r) =>
            filters.every((f) => {
              if (f.op === 'eq') return r[f.field] === f.val;
              if (f.op === 'neq') return r[f.field] !== f.val;
              return true;
            })
          );

        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((field: string, val: any) => {
            filters.push({ field, op: 'eq', val });
            return builder;
          }),
          neq: vi.fn((field: string, val: any) => {
            filters.push({ field, op: 'neq', val });
            return builder;
          }),
          ilike: vi.fn(() => builder),
          gte: vi.fn(() => builder),
          lte: vi.fn(() => builder),
          or: vi.fn(() => builder),
          order: vi.fn(() => builder),
          range: vi.fn(() => builder),
          limit: vi.fn(() => builder),
          update: vi.fn((updates: any) => {
            pendingUpdate = updates;
            return builder;
          }),
          upsert: vi.fn(async (record: any) => {
            const rows = getRows();
            const idx = rows.findIndex(
              (r) => r.device_installation_id === record.device_installation_id
            );
            if (idx >= 0) {
              rows[idx] = { ...rows[idx], ...record };
            } else {
              rows.push(record);
            }
            return { data: record, error: null };
          }),
          maybeSingle: vi.fn(async () => {
            const matches = applyFilters(getRows());
            return { data: matches[0] ?? null, error: null };
          }),
          single: vi.fn(async () => {
            isSingle = true;
            const rows = getRows();
            const matches = applyFilters(rows);
            if (pendingUpdate && matches[0]) {
              Object.assign(matches[0], pendingUpdate);
            }
            return {
              data: matches[0] ?? null,
              error: matches[0] ? null : new Error('Not found'),
            };
          }),
          then: (resolve: any, reject: any) => {
            const rows = getRows();
            const matches = applyFilters(rows);
            if (pendingUpdate) {
              for (const row of matches) {
                Object.assign(row, pendingUpdate);
              }
            }
            const result = isSingle
              ? { data: matches[0] ?? null, error: null }
              : { data: matches, error: null, count: matches.length };
            return Promise.resolve(result).then(resolve, reject);
          },
        };
        return builder;
      }),
      storage: {
        from: vi.fn(() => ({
          createSignedUploadUrl: vi.fn(async (storagePath: string) => ({
            data: { signedUrl: `https://storage.test/${storagePath}`, token: 'mock-upload-token' },
            error: null,
          })),
        })),
      },
    };
  }

  return { state, client: createClient() };
});

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => mockStore.client),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: vi.fn(() => mockStore.client),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: vi.fn(() => mockStore.client),
  getSupabaseServerClientCached: vi.fn(() => mockStore.client),
}));

import { requireSession } from '@/lib/auth/requireSession';
import { getCurrentUser } from '@/lib/auth';
import { GET as getListingsHandler } from '@/app/api/listings/route';
import {
  GET as getListingByIdHandler,
  PATCH as patchListingByIdHandler,
} from '@/app/api/listings/[id]/route';
import { PATCH as patchOwnerListingHandler } from '@/app/api/owner/listings/[id]/route';
import { GET as refundRetryHandler } from '@/app/api/jobs/refund-retry/route';
import { GET as payoutEngineHandler } from '@/app/api/jobs/payout-engine/route';
import { GET as reconciliationHandler } from '@/app/api/jobs/reconciliation/route';
import { POST as signEvidenceUploadHandler } from '@/app/api/admin/evidence/sign-upload/route';
import { POST as registerTokenHandler } from '@/app/api/notifications/register-token/route';
import { middleware } from '@/middleware';

describe('Sprint 4A Auth, Middleware, API Spine & Cron QA Gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieMap.clear();
    vi.stubEnv('SUPABASE_JWT_SECRET', TEST_JWT_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.stubEnv('CRON_SECRET', 'sprint4a-cron-secret-value');
    vi.stubEnv('ENABLE_REFUNDS', 'false');
    vi.stubEnv('ENABLE_PAYOUTS', 'false');
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_12345678901234');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'mock_secret_123456789012');

    mockStore.state.users = [
      { id: OWNER_ID, email: 'owner@gorentls.test', full_name: 'Owner User', user_type: 'OWNER', is_active: true },
      { id: RENTER_ID, email: 'renter@gorentls.test', full_name: 'Renter User', user_type: 'RENTER', is_active: true },
      { id: ADMIN_ID, email: 'admin@gorentls.test', full_name: 'Admin User', user_type: 'ADMIN', is_active: true },
      { id: INACTIVE_ID, email: 'inactive@gorentls.test', full_name: 'Inactive User', user_type: 'OWNER', is_active: false },
    ];

    mockStore.state.listings = [
      {
        id: DRAFT_LISTING_ID,
        owner_id: OWNER_ID,
        title: 'Unpublished Draft Innova',
        description: 'Draft vehicle listing awaiting compliance verification.',
        category: 'cars',
        vehicle_subtype: 'suv',
        seating_capacity: 7,
        has_ac: true,
        driver_option: 'WITH_DRIVER',
        daily_km_limit: 250,
        extra_km_rate: 15,
        fuel_type: 'diesel',
        transmission: 'manual',
        registration_number: 'TS09AB1234',
        permit_type: 'ALL_INDIA',
        permit_expiry: '2028-01-01',
        insurance_expiry: '2028-01-01',
        fitness_expiry: '2028-01-01',
        price_per_day: 3500,
        security_deposit: 5000,
        images: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'],
        city: 'Hyderabad',
        location: 'Madhapur, Hyderabad',
        is_published: false,
        is_available: true,
        is_bookable: false,
        status: 'draft',
        verification_status: 'PENDING',
        owner_kyc_eligible: false,
        specifications: {},
      },
      {
        id: VERIFIED_LISTING_ID,
        owner_id: OWNER_ID,
        title: 'Verified Toyota Crysta',
        description: 'Verified commercial travel vehicle for intercity charters.',
        category: 'cars',
        vehicle_subtype: 'suv',
        seating_capacity: 7,
        has_ac: true,
        driver_option: 'with_driver',
        daily_km_limit: 250,
        extra_km_rate: 15,
        fuel_type: 'DIESEL',
        transmission: 'MANUAL',
        registration_number: 'TS09CD5678',
        permit_type: 'ALL_INDIA_TOURIST_PERMIT',
        permit_expiry: '2028-01-01T00:00:00.000Z',
        insurance_expiry: '2028-01-01T00:00:00.000Z',
        fitness_expiry: '2028-01-01T00:00:00.000Z',
        price_per_day: 4200,
        security_deposit: 5000,
        images: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'],
        city: 'Hyderabad',
        location: 'Gachibowli, Hyderabad',
        is_published: true,
        is_available: true,
        is_bookable: true,
        status: 'active',
        verification_status: 'VERIFIED',
        owner_kyc_eligible: true,
        specifications: {},
      },
    ];

    mockStore.state.bookings = [{ id: BOOKING_UUID }];
    mockStore.state.pushDevices = [
      { device_installation_id: 'device-owned-by-owner', user_id: OWNER_ID },
    ];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 404 for unauthenticated GET /api/listings/<draft-id> and blocks self-publish on PATCH /api/listings/<id>', async () => {
    const getReq = new NextRequest(`http://localhost:3000/api/listings/${DRAFT_LISTING_ID}`);
    const getRes = await getListingByIdHandler(getReq, {
      params: Promise.resolve({ id: DRAFT_LISTING_ID }),
    });
    expect(getRes.status).toBe(404);

    const ownerToken = generateTestJWT({ sub: OWNER_ID, role: 'OWNER', userType: 'OWNER' }, TEST_JWT_SECRET);
    const patchReq = new NextRequest(`http://localhost:3000/api/listings/${DRAFT_LISTING_ID}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ is_published: true, status: 'active' }),
    });
    const patchRes = await patchListingByIdHandler(patchReq, {
      params: Promise.resolve({ id: DRAFT_LISTING_ID }),
    });
    expect(patchRes.status).toBe(400);
    expect(mockStore.state.listings[0].is_published).toBe(false);
    expect(mockStore.state.listings[0].status).toBe('draft');
  });

  it('forces verification_status = PENDING and is_published = false on owner regulatory edit via PATCH /api/owner/listings/[id]', async () => {
    const ownerToken = generateTestJWT({ sub: OWNER_ID, role: 'OWNER', userType: 'OWNER' }, TEST_JWT_SECRET);
    const req = new NextRequest(`http://localhost:3000/api/owner/listings/${VERIFIED_LISTING_ID}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        seating_capacity: 8,
        registration_number: 'TS09XY9999',
      }),
    });

    const res = await patchOwnerListingHandler(req, {
      params: Promise.resolve({ id: VERIFIED_LISTING_ID }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.listing.verification_status).toBe('PENDING');
    expect(body.listing.is_published).toBe(false);
  });

  it('returns 403 for RENTER JWT and is_active=false user on /api/owner/listings/[id] and requireSession, and getCurrentUser returns null for inactive or missing DB user', async () => {
    const renterToken = generateTestJWT({ sub: RENTER_ID, role: 'RENTER', userType: 'RENTER' }, TEST_JWT_SECRET);
    const renterReq = new NextRequest(`http://localhost:3000/api/owner/listings/${VERIFIED_LISTING_ID}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${renterToken}`,
      },
      body: JSON.stringify({ title: 'Attempted Renter Edit' }),
    });
    const renterRes = await patchOwnerListingHandler(renterReq, {
      params: Promise.resolve({ id: VERIFIED_LISTING_ID }),
    });
    expect(renterRes.status).toBe(403);

    const renterSession = await requireSession(renterReq, { allowedRoles: ['OWNER', 'ADMIN', 'SUPER_ADMIN'] });
    expect(renterSession.session).toBeNull();
    expect(renterSession.errorResponse?.status).toBe(403);

    const inactiveToken = generateTestJWT({ sub: INACTIVE_ID, role: 'OWNER', userType: 'OWNER' }, TEST_JWT_SECRET);
    const inactiveReq = new NextRequest(`http://localhost:3000/api/owner/listings/${VERIFIED_LISTING_ID}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${inactiveToken}`,
      },
      body: JSON.stringify({ title: 'Inactive Owner Edit' }),
    });
    const inactiveRes = await patchOwnerListingHandler(inactiveReq, {
      params: Promise.resolve({ id: VERIFIED_LISTING_ID }),
    });
    expect(inactiveRes.status).toBe(403);

    const inactiveSession = await requireSession(inactiveReq);
    expect(inactiveSession.session).toBeNull();
    expect(inactiveSession.errorResponse?.status).toBe(403);

    mockCookieMap.set('gorentals_token', inactiveToken);
    expect(await getCurrentUser()).toBeNull();

    const missingToken = generateTestJWT({ sub: MISSING_ID, role: 'OWNER', userType: 'OWNER' }, TEST_JWT_SECRET);
    mockCookieMap.set('gorentals_token', missingToken);
    expect(await getCurrentUser()).toBeNull();
  });

  it('enforces CRON_SECRET on GET /api/jobs/{refund-retry,payout-engine,reconciliation} (401 without or unset secret, 200 with valid secret)', async () => {
    const handlers = [
      { name: 'refund-retry', fn: refundRetryHandler },
      { name: 'payout-engine', fn: payoutEngineHandler },
      { name: 'reconciliation', fn: reconciliationHandler },
    ];

    // 1. Missing header with CRON_SECRET set -> 401
    for (const h of handlers) {
      const res = await h.fn(new NextRequest(`http://localhost:3000/api/jobs/${h.name}`));
      expect(res.status).toBe(401);
    }

    // 2. Unset CRON_SECRET env var -> still 401 (fail closed)
    delete process.env.CRON_SECRET;
    for (const h of handlers) {
      const res = await h.fn(
        new NextRequest(`http://localhost:3000/api/jobs/${h.name}`, {
          headers: { Authorization: 'Bearer anything' },
        })
      );
      expect(res.status).toBe(401);
    }

    // 3. Valid CRON_SECRET -> 200
    vi.stubEnv('CRON_SECRET', 'sprint4a-cron-secret-value');
    for (const h of handlers) {
      const res = await h.fn(
        new NextRequest(`http://localhost:3000/api/jobs/${h.name}`, {
          headers: { Authorization: 'Bearer sprint4a-cron-secret-value' },
        })
      );
      expect(res.status).toBe(200);
    }
  });

  it('rejects path traversal and non-UUID bookingId with 400 on POST /api/admin/evidence/sign-upload', async () => {
    const adminToken = generateTestJWT({ sub: ADMIN_ID, role: 'ADMIN', userType: 'ADMIN' }, TEST_JWT_SECRET);

    const badBookingReq = new NextRequest('http://localhost:3000/api/admin/evidence/sign-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ bookingId: '../etc/passwd', fileName: 'damage.jpg' }),
    });
    const badBookingRes = await signEvidenceUploadHandler(badBookingReq);
    expect(badBookingRes.status).toBe(400);

    const badFileReq = new NextRequest('http://localhost:3000/api/admin/evidence/sign-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ bookingId: BOOKING_UUID, fileName: '../../secret.jpg' }),
    });
    const badFileRes = await signEvidenceUploadHandler(badFileReq);
    expect(badFileRes.status).toBe(400);
  });

  it('returns 200 for GET /api/listings?page=abc and 403 on cross-user device_installation_id hijack in POST /api/notifications/register-token', async () => {
    const listRes = await getListingsHandler(new NextRequest('http://localhost:3000/api/listings?page=abc'));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.page).toBe(1);

    const renterToken = generateTestJWT({ sub: RENTER_ID, role: 'RENTER', userType: 'RENTER' }, TEST_JWT_SECRET);
    const hijackReq = new NextRequest('http://localhost:3000/api/notifications/register-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${renterToken}`,
      },
      body: JSON.stringify({
        device_installation_id: 'device-owned-by-owner',
        expo_push_token: 'ExponentPushToken[hijack]',
        platform: 'android',
      }),
    });
    const hijackRes = await registerTokenHandler(hijackReq);
    expect(hijackRes.status).toBe(403);
  });

  it('sets Content-Security-Policy on / and redirects unauthenticated /checkout?item=123&start=2026-12-20&end=2026-12-22 to encoded /login?redirect=...', async () => {
    const homeRes = await middleware(new NextRequest('http://localhost:3000/'));
    expect(homeRes.headers.get('Content-Security-Policy')).toBeTruthy();

    const checkoutRes = await middleware(
      new NextRequest('http://localhost:3000/checkout?item=123&start=2026-12-20&end=2026-12-22')
    );
    expect(checkoutRes.status).toBe(307);
    const location = checkoutRes.headers.get('location') || '';
    expect(location).toContain('/login?redirect=%2Fcheckout%3Fitem%3D123%26start%3D2026-12-20%26end%3D2026-12-22');
  });
});
