import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetCurrentUser = vi.fn();
const mockResolveServerAuthSession = vi.fn();
const mockAdminClient = {
  from: vi.fn(),
  rpc: vi.fn(),
};
const mockRequireOwnerWithError = vi.fn();
const mockResolveAuthenticatedOwner = vi.fn();
const mockRevalidatePath = vi.fn();
const mockVerifyAndParseToken = vi.fn();

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  resolveServerAuthSession: (...args: any[]) => mockResolveServerAuthSession(...args),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => mockAdminClient,
  getSupabaseServerClient: () => mockAdminClient,
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => mockAdminClient,
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => mockAdminClient,
}));

vi.mock('@/lib/requireOwner', () => ({
  requireOwnerWithError: (...args: any[]) => mockRequireOwnerWithError(...args),
}));

vi.mock('@/lib/compliance/server-auth', () => ({
  resolveAuthenticatedOwner: (...args: any[]) => mockResolveAuthenticatedOwner(...args),
}));

vi.mock('@/utils/jwt', () => ({
  verifyAndParseToken: (...args: any[]) => mockVerifyAndParseToken(...args),
  isTokenExpired: () => false,
}));

function createChainBuilder(resolved: { data?: any; error?: any } = { data: null, error: null }) {
  const builder: any = {
    select: vi.fn(() => builder),
    insert: vi.fn(() => builder),
    update: vi.fn(() => builder),
    upsert: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => resolved),
    single: vi.fn(async () => resolved),
    then: (onFulfilled: any, onRejected: any) => Promise.resolve(resolved).then(onFulfilled, onRejected),
  };
  return builder;
}

describe('Track 3 — Profiles, Store Directory, Listings & Write-Path Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  });

  describe('1. normalizeAndValidatePhone & updateProfileAction', () => {
    it('normalizes valid Indian mobile numbers to +91XXXXXXXXXX and rejects invalid ones', async () => {
      const { normalizeAndValidatePhone } = await import('@/lib/phone');

      expect(normalizeAndValidatePhone('9876543210')).toBe('+919876543210');
      expect(normalizeAndValidatePhone('+91 98765-43210')).toBe('+919876543210');
      expect(normalizeAndValidatePhone('09876543210')).toBe('+919876543210');

      expect(() => normalizeAndValidatePhone('12345')).toThrow();
      expect(() => normalizeAndValidatePhone('5123456789')).toThrow();
    });

    it('rejects unauthenticated callers in updateProfileAction', async () => {
      mockGetCurrentUser.mockResolvedValueOnce(null);
      const { updateProfileAction } = await import('@/app/actions/profile');

      const res = await updateProfileAction({ fullName: 'Test User' });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/authenticated|session|sign in/i);
    });

    it('rejects store payload edits from RENTER accounts', async () => {
      mockGetCurrentUser.mockResolvedValueOnce({
        id: '11111111-1111-4111-8111-111111111111',
        role: 'RENTER',
        userType: 'RENTER',
        email: 'renter@example.com',
        isActive: true,
      });
      const { updateProfileAction } = await import('@/app/actions/profile');

      const res = await updateProfileAction({
        fullName: 'Renter User',
        store: {
          storeName: 'Rogue Store',
          storePhone: '9876543210',
          storeEmail: 'rogue@example.com',
          storeType: 'CAR_BIKE_STORE',
        },
      });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/forbidden|owner/i);
    });

    it('upserts user_profiles with date_of_birth, building_name & verified address, syncs owner store, and returns updated profile', async () => {
      const ownerId = '22222222-2222-4222-8222-222222222222';
      mockGetCurrentUser.mockResolvedValueOnce({
        id: ownerId,
        role: 'OWNER',
        userType: 'OWNER',
        email: 'owner@gorentls.com',
        isActive: true,
      });

      const tableOps: Record<string, any> = {};
      mockAdminClient.from.mockImplementation((table: string) => {
        if (table === 'users') {
          const updateBuilder = createChainBuilder({ data: null, error: null });
          const selectBuilder = createChainBuilder({
            data: {
              id: ownerId,
              email: 'owner@gorentls.com',
              full_name: 'Vikram Rao',
              phone: '+919876543210',
              user_type: 'OWNER',
              is_active: true,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-12-13T10:00:00Z',
              user_profiles: {
                address: 'Plot 12, Jubilee Hills',
                city: 'Hyderabad',
                state: 'Telangana',
                pincode: '500033',
                building_name: 'Cyber Towers',
                date_of_birth: '1990-05-15',
                is_address_verified: true,
                kyc_status: 'APPROVED',
              },
            },
            error: null,
          });
          tableOps.usersUpdate = updateBuilder;
          return {
            update: (payload: any) => {
              tableOps.usersPayload = payload;
              return updateBuilder;
            },
            select: () => selectBuilder,
          };
        }
        if (table === 'user_profiles') {
          const upsertBuilder = createChainBuilder({ data: null, error: null });
          return {
            upsert: (payload: any, opts: any) => {
              tableOps.profilePayload = payload;
              tableOps.profileOpts = opts;
              return upsertBuilder;
            },
          };
        }
        if (table === 'owner_kyc_applications') {
          const selectExisting = createChainBuilder({ data: { id: 'kyc-app-1' }, error: null });
          const updateBuilder = createChainBuilder({ data: null, error: null });
          return {
            select: () => selectExisting,
            update: (payload: any) => {
              tableOps.kycPayload = payload;
              return updateBuilder;
            },
          };
        }
        if (table === 'store_onboarding_profiles') {
          const selectExisting = createChainBuilder({ data: { store_id: 'store-1' }, error: null });
          const updateBuilder = createChainBuilder({ data: null, error: null });
          return {
            select: () => selectExisting,
            update: (payload: any) => {
              tableOps.storePayload = payload;
              return updateBuilder;
            },
          };
        }
        return createChainBuilder({ data: null, error: null });
      });

      const { updateProfileAction } = await import('@/app/actions/profile');
      const res = await updateProfileAction({
        fullName: 'Vikram Rao',
        phone: '9876543210',
        dateOfBirth: '1990-05-15',
        building: 'Cyber Towers',
        address: 'Plot 12, Jubilee Hills',
        city: 'Hyderabad',
        state: 'Telangana',
        pincode: '500033',
        postal_code: '500033',
        formatted_address: 'Plot 12, Jubilee Hills, Hyderabad, Telangana 500033',
        place_id: 'ChIJ_place_1',
        latitude: 17.4326,
        longitude: 78.4071,
        locality: 'Jubilee Hills',
        landmark: 'Near Metro',
        address_source: 'google',
        is_address_verified: true,
        store: {
          storeName: 'Jubilee Drive Fleet',
          storePhone: '9876501234',
          storeEmail: 'fleet@gorentls.com',
          storeType: 'CAR_BIKE_STORE',
        },
      });

      expect(res.success).toBe(true);
      expect(res.profile?.fullName).toBe('Vikram Rao');
      expect(tableOps.usersPayload).toMatchObject({
        full_name: 'Vikram Rao',
        phone: '+919876543210',
      });
      expect(tableOps.profilePayload).toMatchObject({
        user_id: ownerId,
        date_of_birth: '1990-05-15',
        building_name: 'Cyber Towers',
        is_address_verified: true,
        city: 'Hyderabad',
        pincode: '500033',
      });
      expect(tableOps.profileOpts).toEqual({ onConflict: 'user_id' });
      expect(tableOps.kycPayload).toMatchObject({
        store_name: 'Jubilee Drive Fleet',
        store_phone: '+919876501234',
        store_email: 'fleet@gorentls.com',
        store_city: 'Hyderabad',
        is_address_verified: true,
      });
      expect(tableOps.storePayload).toMatchObject({
        store_display_name: 'Jubilee Drive Fleet',
        city: 'Hyderabad',
        pincode: '500033',
      });
    });

    it('propagates real Supabase errors rather than returning success', async () => {
      const userId = '33333333-3333-4333-8333-333333333333';
      mockGetCurrentUser.mockResolvedValueOnce({
        id: userId,
        role: 'RENTER',
        userType: 'RENTER',
        email: 'renter@gorentls.com',
        isActive: true,
      });
      mockAdminClient.from.mockImplementation((table: string) => {
        if (table === 'user_profiles') {
          return {
            upsert: () => createChainBuilder({ data: null, error: { message: 'column date_of_birth check violation' } }),
          };
        }
        return createChainBuilder({ data: null, error: null });
      });

      const { updateProfileAction } = await import('@/app/actions/profile');
      const res = await updateProfileAction({ dateOfBirth: '1995-01-01' });

      expect(res.success).toBe(false);
      expect(res.error).toContain('date_of_birth check violation');
    });
  });

  describe('2. PATCH /api/owner/listings/[id] & POST /api/owner/onboarding/submit', () => {
    it('persists is_available and images without cover_image in PATCH /api/owner/listings/[id]', async () => {
      const ownerId = '44444444-4444-4444-8444-444444444444';
      const listingId = '55555555-5555-4555-8555-555555555555';
      mockRequireOwnerWithError.mockResolvedValueOnce({
        owner: { id: ownerId, role: 'OWNER' },
        errorResponse: null,
      });

      let capturedPayload: any = null;
      mockAdminClient.from.mockImplementation(() => {
        const existingListing = {
          id: listingId,
          owner_id: ownerId,
          title: 'Toyota Innova Crysta',
          category: 'cars',
          vehicle_subtype: 'SUV',
          seating_capacity: 7,
          has_ac: true,
          driver_option: 'both',
          price_per_day: 3500,
          security_deposit: 5000,
          location: 'Hitech City',
          city: 'Hyderabad',
          images: ['https://cdn.example.com/innova-1.jpg', 'https://cdn.example.com/innova-2.jpg'],
          is_available: true,
          verification_status: 'DRAFT',
        };
        return {
          select: () => createChainBuilder({ data: existingListing, error: null }),
          update: (payload: any) => {
            capturedPayload = payload;
            return createChainBuilder({
              data: { ...existingListing, ...payload },
              error: null,
            });
          },
        };
      });

      const { PATCH } = await import('@/app/api/owner/listings/[id]/route');
      const req = new NextRequest(`http://localhost:3000/api/owner/listings/${listingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_available: false,
          images: ['https://cdn.example.com/primary.jpg'],
          submitForVerification: false,
        }),
      });

      const res = await PATCH(req, { params: Promise.resolve({ id: listingId }) });
      expect(res.status).toBe(200);
      expect(capturedPayload).toMatchObject({
        is_available: false,
        images: ['https://cdn.example.com/primary.jpg'],
      });
      expect(capturedPayload).not.toHaveProperty('cover_image');
    });

    it('writes uppercase status SUBMITTED to owner_kyc_applications in POST /api/owner/onboarding/submit', async () => {
      const ownerId = '66666666-6666-4666-8666-666666666666';
      mockResolveAuthenticatedOwner.mockResolvedValueOnce({
        context: { ownerId, userEmail: 'owner@gorentls.com' },
        errorResponse: null,
      });

      let kycUpsertPayload: any = null;
      mockAdminClient.from.mockImplementation((table: string) => {
        if (table === 'store_onboarding_profiles') {
          return {
            upsert: () =>
              createChainBuilder({
                data: { store_id: '77777777-7777-4777-8777-777777777777', store_slug: 'deccan-wheels' },
                error: null,
              }),
          };
        }
        if (table === 'owner_kyc_applications') {
          return {
            upsert: (payload: any) => {
              kycUpsertPayload = payload;
              return createChainBuilder({ data: payload, error: null });
            },
          };
        }
        if (table === 'users') {
          return {
            select: () =>
              createChainBuilder({
                data: { email: 'owner@gorentls.com', phone: '+919876543210' },
                error: null,
              }),
          };
        }
        return createChainBuilder({ data: null, error: null });
      });

      const { POST } = await import('@/app/api/owner/onboarding/submit/route');
      const req = new NextRequest('http://localhost:3000/api/owner/onboarding/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeName: 'Deccan Wheels',
          legalEntityName: 'Vikram Rao',
          entityType: 'INDIVIDUAL',
          taxStatus: 'GST_UNREGISTERED_DECLARED',
          panNumber: 'ABCPS1234K',
          stateCode: '36',
          city: 'Hyderabad',
          pincode: '500081',
          inventoryCategory: 'GENERAL_GEAR_ONLY',
          bankAccountHolderName: 'Vikram Rao',
          bankAccountNumberMasked: 'XXXX1234',
          bankIfscCode: 'HDFC0001234',
          consents: {
            consentVersion: 'v1.0-2026-10-22',
            d1BusinessIdentity: true,
            d2GstUnregistered: true,
            d3GstRegistered: false,
            d4CommercialVehicleCompliance: false,
            d5PaymentAndTdsAuthorisation: true,
            d6MarketplaceIntermediaryRole: true,
            d7RefundAndDamageRules: true,
            d8DpdpPrivacyNoticeUnbundled: true,
          },
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(kycUpsertPayload).toBeTruthy();
      expect(kycUpsertPayload.status).toBe('SUBMITTED');
      expect(kycUpsertPayload.store_name).toBe('Deccan Wheels');
    });
  });

  describe('3. GET /api/payments/quote cookie & SSR fallback', () => {
    it('authenticates via resolveServerAuthSession when Authorization header is absent', async () => {
      vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');
      const userId = '88888888-8888-4888-8888-888888888888';
      mockResolveServerAuthSession.mockResolvedValueOnce({
        userId,
        email: 'renter@gorentls.com',
        token: 'ssr-session-token',
        verifiedPayload: { sub: userId, role: 'RENTER' },
      });

      mockAdminClient.from.mockImplementation((table: string) => {
        if (table === 'users') {
          return createChainBuilder({ data: { is_active: true }, error: null });
        }
        return createChainBuilder({ data: null, error: null });
      });

      const { GET } = await import('@/app/api/payments/quote/route');
      const req = new NextRequest('http://localhost:3000/api/payments/quote');
      const res = await GET(req);

      // Should pass 401 auth and reach missing query param validation (400), not 401
      expect(res.status).toBe(400);
    });
  });
});
