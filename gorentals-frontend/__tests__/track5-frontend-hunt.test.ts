import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockStorageFrom = vi.fn();
const mockGetUser = vi.fn();
const mockRequireOwner = vi.fn();
const mockRevalidatePath = vi.fn();
const mockEvaluateListingActivationGate = vi.fn();
const mockGetListing = vi.fn();
const mockUploadFile = vi.fn();
const mockUseAuth = vi.fn();
const mockUseParams = vi.fn();
const mockUseRouter = vi.fn();
const mockUseSearchParams = vi.fn();
const mockAcceptBookingAction = vi.fn();
const mockRejectBookingAction = vi.fn();
const mockGetBooking = vi.fn();
const mockAcceptBooking = vi.fn();
const mockRejectBooking = vi.fn();
const mockCancelBooking = vi.fn();
const mockTriggerReceiptDownload = vi.fn();

const mockToast: any = Object.assign(vi.fn(), {
  success: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => 'toast-1'),
  dismiss: vi.fn(),
});

const mockClient: any = {
  from: (...args: any[]) => mockFrom(...args),
  rpc: (...args: any[]) => mockRpc(...args),
  storage: {
    from: (...args: any[]) => mockStorageFrom(...args),
  },
  auth: {
    getUser: (...args: any[]) => mockGetUser(...args),
  },
};

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
}));

vi.mock('next/navigation', () => ({
  useParams: () => mockUseParams(),
  useRouter: () => mockUseRouter(),
  useSearchParams: () => mockUseSearchParams(),
}));

vi.mock('next/image', () => ({
  default: ({ src, alt, fill, priority, placeholder, blurDataURL, ...rest }: any) =>
    React.createElement('img', { src: typeof src === 'string' ? src : '', alt: alt ?? '', ...rest }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) =>
    React.createElement('a', { href: typeof href === 'string' ? href : String(href ?? ''), ...rest }, children),
}));

vi.mock('react-hot-toast', () => ({
  toast: mockToast,
  default: mockToast,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: mockClient,
  getSupabaseAdminClient: () => mockClient,
  getSupabaseServerClient: () => mockClient,
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => mockClient,
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => mockClient,
}));

vi.mock('@/lib/requireOwner', () => ({
  requireOwner: (...args: any[]) => mockRequireOwner(...args),
  requireOwnerWithError: async (req: any) => {
    const owner = await mockRequireOwner(req);
    if (!owner) {
      return {
        owner: null,
        errorResponse: new Response(JSON.stringify({ success: false, message: 'Unauthorized' }), { status: 401 }),
      };
    }
    return { owner, errorResponse: null };
  },
}));

vi.mock('@/lib/compliance/gates', () => ({
  evaluateListingActivationGate: (...args: any[]) => mockEvaluateListingActivationGate(...args),
  resolveListingStateCode: () => '36',
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/services/listings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/listings')>();
  return {
    ...actual,
    getListing: (id: string) => {
      if (mockGetListing.getMockImplementation()) {
        return mockGetListing(id);
      }
      return actual.getListing(id);
    },
  };
});

vi.mock('@/services/storage', () => ({
  uploadFile: (...args: any[]) => mockUploadFile(...args),
}));

vi.mock('@/lib/image-compressor', () => ({
  compressImage: async (file: File) => file,
}));

vi.mock('@/components/maps/VerifiedAddressField', () => ({
  VerifiedAddressField: () => React.createElement('div', { 'data-testid': 'verified-address-field-mock' }),
}));

vi.mock('@/components/availability', () => ({
  AvailabilityManager: () => React.createElement('div', { 'data-testid': 'availability-manager-mock' }),
}));

vi.mock('@/app/actions/bookings', () => ({
  acceptBookingAction: (...args: any[]) => mockAcceptBookingAction(...args),
  rejectBookingAction: (...args: any[]) => mockRejectBookingAction(...args),
}));

vi.mock('@/services/bookings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/bookings')>();
  return {
    ...actual,
    getBooking: (...args: any[]) => mockGetBooking(...args),
    acceptBooking: (...args: any[]) => mockAcceptBooking(...args),
    rejectBooking: (...args: any[]) => mockRejectBooking(...args),
    cancelBooking: (...args: any[]) => mockCancelBooking(...args),
    triggerReceiptDownload: (...args: any[]) => mockTriggerReceiptDownload(...args),
  };
});

vi.mock('@/services/messages', () => ({
  getOrCreateConversation: vi.fn(async () => ({ id: 'conv-1' })),
}));

vi.mock('@/app/actions/payments', () => ({
  createOrderAction: vi.fn(async () => ({ id: 'order_1', amount: 100000, currency: 'INR' })),
  confirmPaymentAction: vi.fn(async () => ({ success: true })),
}));

vi.mock('@/lib/analytics', () => ({
  trackEvent: vi.fn(),
}));

function createChainBuilder(resolved: { data?: any; error?: any; count?: number | null } = { data: null, error: null }) {
  const builder: any = {
    select: vi.fn(() => builder),
    insert: vi.fn(() => builder),
    update: vi.fn(() => builder),
    upsert: vi.fn(() => builder),
    delete: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    neq: vi.fn(() => builder),
    in: vi.fn(() => builder),
    gte: vi.fn(() => builder),
    lte: vi.fn(() => builder),
    is: vi.fn(() => builder),
    not: vi.fn(() => builder),
    or: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    range: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => resolved),
    single: vi.fn(async () => resolved),
    then: (onFulfilled: any, onRejected: any) => Promise.resolve(resolved).then(onFulfilled, onRejected),
  };
  return builder;
}

const repoRoot = path.resolve(process.cwd(), '..');
const MIGRATION_131_PATH = path.join(
  repoRoot,
  'supabase',
  'migrations',
  '20261214140000_track5_1_security_hardening.sql'
);

const OWNER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LISTING_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BOOKING_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const RENTER_USER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function readFrontend(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function futureISODateOffset(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}

describe('Track 5.1 — Security Hardening, Listing API/Schema & Frontend Bug Hunt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetListing.mockReset();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_123456');
    mockRequireOwner.mockResolvedValue({ id: OWNER_USER_ID, email: 'owner@gorentls.com', role: 'OWNER' });
    mockGetUser.mockResolvedValue({
      data: { user: { id: RENTER_USER_ID, email: 'renter@gorentls.com', user_metadata: { full_name: 'Renter One' } } },
    });
    mockEvaluateListingActivationGate.mockResolvedValue({ allowed: true });
    mockRpc.mockResolvedValue({ data: [], error: null });
    mockUseRouter.mockReturnValue({
      push: vi.fn(),
      back: vi.fn(),
      refresh: vi.fn(),
      replace: vi.fn(),
    });
    mockUseParams.mockReturnValue({ id: LISTING_ID });
    mockUseSearchParams.mockReturnValue(new URLSearchParams());
    mockUseAuth.mockReturnValue({
      user: { id: OWNER_USER_ID, email: 'owner@gorentls.com', role: 'OWNER', fullName: 'Owner One', phone: '9876543210' },
      token: 'mock-token',
      isLoading: false,
    });
  });

  // =========================================================================
  // 1-3. Migration #131 (P0-1, P0-2, P0-3)
  // =========================================================================
  describe('Migration #131 — P0-1, P0-2, P0-3 Security Hardening', () => {
    it('P0-1: get_owner_inventory(p_owner_id) adds caller auth guard and revokes EXECUTE from anon, PUBLIC', () => {
      expect(fs.existsSync(MIGRATION_131_PATH)).toBe(true);
      const sql = fs.readFileSync(MIGRATION_131_PATH, 'utf8');

      const fnMatch = sql.match(
        /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.get_owner_inventory\s*\(\s*p_owner_id\s+UUID\s*\)[\s\S]*?\$\$;/i
      );
      expect(fnMatch).not.toBeNull();
      const fnBody = fnMatch![0];

      expect(fnBody).toMatch(/SECURITY\s+DEFINER/i);
      expect(fnBody).toMatch(/SET\s+search_path\s*=\s*public\s*,\s*pg_temp/i);
      expect(fnBody).toMatch(/auth\.role\(\)\s*=\s*'service_role'/i);
      expect(fnBody).toMatch(/p_owner_id\s*=\s*\(\s*SELECT\s+auth\.uid\(\)\s*\)/i);
      expect(fnBody).toMatch(/public\.is_admin\s*\(\s*\(\s*SELECT\s+auth\.uid\(\)\s*\)\s*\)/i);

      const revokeSection = sql.match(
        /REVOKE\s+(?:ALL|EXECUTE)\s+ON\s+FUNCTION\s+public\.get_owner_inventory\s*\(\s*UUID\s*\)\s+FROM\s+[^;]+;/gi
      );
      expect(revokeSection).not.toBeNull();
      const combinedRevoke = revokeSection!.join(' ');
      expect(combinedRevoke).toMatch(/\banon\b/i);
      expect(combinedRevoke).toMatch(/\bPUBLIC\b/i);
    });

    it('P0-2: get_public_store_summary(p_identifier) requires n.slug_key <> \'\' and restricts to approved stores or published active listings', () => {
      expect(fs.existsSync(MIGRATION_131_PATH)).toBe(true);
      const sql = fs.readFileSync(MIGRATION_131_PATH, 'utf8');

      const fnMatch = sql.match(
        /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.get_public_store_summary\s*\(\s*p_identifier\s+TEXT\s*\)[\s\S]*?\$\$;/i
      );
      expect(fnMatch).not.toBeNull();
      const fnBody = fnMatch![0];

      expect(fnBody).toMatch(/n\.slug_key\s*(?:<>|!=)\s*''/i);

      const whereBlockMatch = fnBody.match(/WHERE[\s\S]*?ORDER\s+BY/i);
      expect(whereBlockMatch).not.toBeNull();
      const whereBlock = whereBlockMatch![0];

      expect(whereBlock).toMatch(/sop\.onboarding_status\s*=\s*'APPROVED'/i);
      expect(whereBlock).toMatch(/oka\.status\s*=\s*'APPROVED'/i);
      expect(whereBlock).toMatch(/FROM\s+public\.listings\s+l[\s\S]*l\.is_published\s*=\s*true[\s\S]*l\.status\s*=\s*'active'/i);
    });

    it('P0-3: rentals-evidence UPDATE storage policy includes vehicle_bookings checks and removes unconstrained OR owner = (SELECT auth.uid()) from WITH CHECK', () => {
      expect(fs.existsSync(MIGRATION_131_PATH)).toBe(true);
      const sql = fs.readFileSync(MIGRATION_131_PATH, 'utf8');

      const updatePolicyMatch = sql.match(
        /CREATE\s+POLICY\s+"Booking participants can update rental evidence"\s+ON\s+storage\.objects\s+FOR\s+UPDATE[\s\S]*?;/i
      );
      expect(updatePolicyMatch).not.toBeNull();
      const policySql = updatePolicyMatch![0];

      expect(policySql).toMatch(/public\.vehicle_bookings/i);

      const withCheckMatch = policySql.match(/WITH\s+CHECK\s*\(([\s\S]*)\)\s*;$/i);
      expect(withCheckMatch).not.toBeNull();
      const withCheckBody = withCheckMatch![1];

      expect(withCheckBody).toMatch(/public\.vehicle_bookings/i);
      expect(withCheckBody).not.toMatch(/OR\s+owner\s*=\s*\(\s*SELECT\s+auth\.uid\(\)\s*\)/i);
      expect(sql).toMatch(/NOTIFY\s+pgrst\s*,\s*'reload schema'/i);
    });
  });

  // =========================================================================
  // 4. PATCH /api/owner/listings/[id]/route.ts (P1-1, P1-2, P2-1)
  // =========================================================================
  describe('PATCH /api/owner/listings/[id] — P1-1, P1-2, P2-1', () => {
    it('P1-1: returns 404 or 410 when attempting to PATCH a deleted listing', async () => {
      const updateSpy = vi.fn();
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          const b = createChainBuilder({
            data: {
              id: LISTING_ID,
              owner_id: OWNER_USER_ID,
              title: 'Deleted Swift',
              category: 'cars',
              status: 'deleted',
              deleted_at: '2026-12-01T10:00:00Z',
              is_published: false,
              verification_status: 'VERIFIED',
            },
            error: null,
          });
          b.update = vi.fn((p: any) => {
            updateSpy(p);
            return b;
          });
          return b;
        }
        return createChainBuilder();
      });

      const { PATCH } = await import('@/app/api/owner/listings/[id]/route');
      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: 'Revived Swift', saveAsDraft: true }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect([404, 410]).toContain(res.status);
      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('P1-1: validates with strict vehicleListingSchema when !saveAsDraft && existing.is_published (rejects empty images / 0 price with 400)', async () => {
      const updateSpy = vi.fn();
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          const b = createChainBuilder({
            data: {
              id: LISTING_ID,
              owner_id: OWNER_USER_ID,
              title: 'Published Innova',
              description: 'Clean MPV for long trips across Telangana',
              category: 'cars',
              seating_capacity: 7,
              driver_option: 'both',
              permit_type: 'RENT_A_CAB',
              price_per_day: 3500,
              security_deposit: 5000,
              location: 'Madhapur',
              city: 'Hyderabad',
              images: ['https://cdn.gorentls.com/innova.jpg'],
              status: 'active',
              is_published: true,
              verification_status: 'VERIFIED',
            },
            error: null,
          });
          b.update = vi.fn((p: any) => {
            updateSpy(p);
            return b;
          });
          return b;
        }
        return createChainBuilder();
      });

      const { PATCH } = await import('@/app/api/owner/listings/[id]/route');
      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({
          saveAsDraft: false,
          submitForVerification: false,
          images: [],
          price_per_day: 0,
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(400);
      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('P1-2: normalizes legacy singular existing.category ("car"/"bike"/"van") before computing regulatoryChanged so price/image edits preserve VERIFIED status', async () => {
      let capturedUpdate: any = null;
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          const b = createChainBuilder({
            data: {
              id: LISTING_ID,
              owner_id: OWNER_USER_ID,
              title: 'Legacy Car Listing',
              description: 'Reliable sedan in Hyderabad city',
              category: 'car',
              vehicle_subtype: 'Sedan',
              seating_capacity: 5,
              driver_option: 'self_drive',
              registration_number: 'TS09AB1234',
              permit_type: 'RENT_A_CAB',
              permit_expiry: '2028-05-20T00:00:00Z',
              insurance_expiry: '2028-06-20T00:00:00Z',
              fitness_expiry: '2028-07-20T00:00:00Z',
              price_per_day: 2200,
              security_deposit: 3000,
              location: 'Hitec City',
              city: 'Hyderabad',
              images: ['https://cdn.gorentls.com/sedan.jpg'],
              status: 'active',
              is_published: true,
              verification_status: 'VERIFIED',
            },
            error: null,
          });
          b.update = vi.fn((p: any) => {
            capturedUpdate = p;
            return b;
          });
          return b;
        }
        return createChainBuilder();
      });

      const { PATCH } = await import('@/app/api/owner/listings/[id]/route');
      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({
          saveAsDraft: false,
          price_per_day: 2600,
          images: ['https://cdn.gorentls.com/sedan-updated.jpg'],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(200);
      expect(capturedUpdate).not.toBeNull();
      expect(capturedUpdate.verification_status).toBe('VERIFIED');
      expect(capturedUpdate.is_published).not.toBe(false);
    });

    it('P2-1: uses false fallback instead of null for offers_self_drive/offers_with_driver and allows clearing self_drive_price_per_day / with_driver_price_per_day to explicit null', async () => {
      let capturedUpdate: any = null;
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          const b = createChainBuilder({
            data: {
              id: LISTING_ID,
              owner_id: OWNER_USER_ID,
              title: 'Draft Vehicle',
              category: 'cars',
              seating_capacity: 5,
              driver_option: 'both',
              price_per_day: 2500,
              security_deposit: 3000,
              offers_self_drive: null,
              offers_with_driver: null,
              self_drive_price_per_day: 2500,
              with_driver_price_per_day: 3400,
              status: 'draft',
              is_published: false,
              verification_status: null,
              images: ['listings/owner-1/car.jpg'],
            },
            error: null,
          });
          b.update = vi.fn((p: any) => {
            capturedUpdate = p;
            return b;
          });
          return b;
        }
        return createChainBuilder();
      });

      const { PATCH } = await import('@/app/api/owner/listings/[id]/route');
      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({
          saveAsDraft: true,
          self_drive_price_per_day: null,
          with_driver_price_per_day: null,
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(200);
      expect(capturedUpdate.offers_self_drive).toBe(false);
      expect(capturedUpdate.offers_with_driver).toBe(false);
      expect(capturedUpdate.self_drive_price_per_day).toBeNull();
      expect(capturedUpdate.with_driver_price_per_day).toBeNull();
    });
  });

  // =========================================================================
  // 5. Validation & Image URL Normalization (P1-3, P2-3)
  // =========================================================================
  describe('vehicleListing.ts & services/listings.ts — P1-3, P2-3', () => {
    it('P1-3: draftListingSchema .superRefine rejects invalid non-null seating_capacity/driver_option while allowing null', async () => {
      const { draftListingSchema } = await import('@/lib/validations/vehicleListing');

      const badBikeSeats = draftListingSchema.safeParse({
        title: 'Bike With 5 Seats',
        category: 'bikes',
        seating_capacity: 5,
      });
      expect(badBikeSeats.success).toBe(false);

      const badBikeDriver = draftListingSchema.safeParse({
        title: 'Bike With Driver',
        category: 'bikes',
        driver_option: 'with_driver',
      });
      expect(badBikeDriver.success).toBe(false);

      const badBusDriver = draftListingSchema.safeParse({
        title: 'Bus Self Drive',
        category: 'buses',
        driver_option: 'self_drive',
      });
      expect(badBusDriver.success).toBe(false);

      const nullableDraft = draftListingSchema.safeParse({
        title: 'Partial Bike Draft',
        category: 'bikes',
        seating_capacity: null,
        driver_option: null,
      });
      expect(nullableDraft.success).toBe(true);
    });

    it('P1-3: rejects uppercase/mixed-case JAVASCRIPT:, DATA:, VBSCRIPT:, and protocol-relative //evil.com image entries', async () => {
      const { vehicleListingSchema, draftListingSchema } = await import('@/lib/validations/vehicleListing');

      const unsafeImages = [
        'JAVASCRIPT:alert(1)',
        'DATA:text/html,<script>alert(1)</script>',
        'VBSCRIPT:msgbox(1)',
        '//evil.com/payload.png',
      ];

      for (const badImg of unsafeImages) {
        const draftRes = draftListingSchema.safeParse({
          title: 'Unsafe Draft',
          category: 'cars',
          images: [badImg],
        });
        expect(draftRes.success).toBe(false);

        const strictRes = vehicleListingSchema.safeParse({
          title: 'Unsafe Strict Listing',
          description: 'Clean vehicle description with enough characters',
          category: 'cars',
          seating_capacity: 5,
          driver_option: 'self_drive',
          permit_type: 'RENT_A_CAB',
          price_per_day: 2000,
          security_deposit: 3000,
          location: 'Madhapur',
          city: 'Hyderabad',
          images: [badImg],
        });
        expect(strictRes.success).toBe(false);
      }
    });

    it('P2-3: mapListingResponse / resolveListingImageUrls treats uppercase HTTPS:// as external URL without prefixing Supabase storage URL', async () => {
      const { mapListingResponse } = await import('@/services/listings');
      const mapped = mapListingResponse({
        id: LISTING_ID,
        owner_id: OWNER_USER_ID,
        title: 'Upper Scheme Car',
        category: 'cars',
        price_per_day: 2500,
        security_deposit: 3000,
        images: [
          'HTTPS://cdn.gorentls.com/upper-https.jpg',
          'HTTP://cdn.gorentls.com/upper-http.jpg',
          'listings/owner-1/relative.jpg',
        ],
        is_published: true,
        is_available: true,
        status: 'active',
      });

      expect(mapped.images).toEqual([
        'HTTPS://cdn.gorentls.com/upper-https.jpg',
        'HTTP://cdn.gorentls.com/upper-http.jpg',
        'https://test.supabase.co/storage/v1/object/public/listing-images/listings/owner-1/relative.jpg',
      ]);
    });
  });

  // =========================================================================
  // 6. POST /api/owner/listings/route.ts (P2-2)
  // =========================================================================
  describe('POST /api/owner/listings — P2-2 Pricing Parity', () => {
    it('P2-2: with_driver listing with price_per_day 2500 and omitted with_driver_price_per_day sets with_driver_price_per_day=2500 and with_driver_rate_paise=250000', async () => {
      let capturedInsert: any = null;
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          const b = createChainBuilder({ data: { id: LISTING_ID }, error: null });
          b.insert = vi.fn((payload: any) => {
            capturedInsert = payload;
            return {
              select: () => ({
                single: async () => ({
                  data: { id: LISTING_ID, ...payload },
                  error: null,
                }),
              }),
            };
          });
          return b;
        }
        return createChainBuilder();
      });

      const { POST } = await import('@/app/api/owner/listings/route');
      const req = new NextRequest('https://www.gorentls.com/api/owner/listings', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Chauffeur Tempo Traveller',
          description: '17-seater luxury AC tempo traveller with experienced driver',
          category: 'tempo_travellers',
          seating_capacity: 17,
          driver_option: 'with_driver',
          permit_type: 'ALL_INDIA_TOURIST_PERMIT',
          price_per_day: 2500,
          security_deposit: 5000,
          location: 'Madhapur',
          city: 'Hyderabad',
          images: ['listings/owner-1/tt.jpg'],
          publish: false,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(201);
      expect(capturedInsert).not.toBeNull();
      expect(capturedInsert.with_driver_price_per_day).toBe(2500);
      expect(capturedInsert.with_driver_rate_paise).toBe(250000);
    });
  });

  // =========================================================================
  // 7. edit/page.tsx (P1-1 UI + P2-4)
  // =========================================================================
  describe('edit/page.tsx — P1-1 UI & P2-4', () => {
    const publishedVerifiedListing = {
      id: LISTING_ID,
      owner_id: OWNER_USER_ID,
      title: 'Hyundai Creta SX',
      description: 'Clean SUV with automatic transmission and full insurance',
      category: 'cars',
      vehicle_subtype: 'SUV',
      seating_capacity: 5,
      has_ac: true,
      driver_option: 'self_drive',
      permit_type: 'RENT_A_CAB',
      price_per_day: 3200,
      security_deposit: 5000,
      offers_self_drive: true,
      offers_with_driver: false,
      self_drive_price_per_day: 3200,
      with_driver_price_per_day: null,
      location: 'Madhapur',
      city: 'Hyderabad',
      state: 'Telangana',
      is_address_verified: true,
      latitude: 17.448,
      longitude: 78.391,
      images: ['https://cdn.gorentls.com/creta.jpg'],
      listing_images: [{ id: 'img-1', image_url: 'https://cdn.gorentls.com/creta.jpg' }],
      is_published: true,
      is_available: true,
      status: 'active',
      verification_status: 'VERIFIED',
    };

    it('P1-1 UI: renders "Save Changes" (saveAsDraft: false) alongside separate "Move to Draft" (saveAsDraft: true) for live published verified listing', async () => {
      mockGetListing.mockResolvedValueOnce(publishedVerifiedListing);
      const mockFetch = vi.fn(async () => ({
        ok: true,
        json: async () => ({ success: true, listing: publishedVerifiedListing }),
      }));
      vi.stubGlobal('fetch', mockFetch);

      const { default: EditListingPage } = await import('@/app/(dashboard)/owner/listings/[id]/edit/page');
      render(React.createElement(EditListingPage));

      const saveChangesBtn = await screen.findByRole('button', { name: /save changes/i });
      const moveToDraftBtn = await screen.findByRole('button', { name: /move to draft/i });
      expect(saveChangesBtn).toBeTruthy();
      expect(moveToDraftBtn).toBeTruthy();

      fireEvent.click(saveChangesBtn);
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
      const saveChangesBody = JSON.parse((mockFetch.mock.calls[0] as any)[1].body);
      expect(saveChangesBody.saveAsDraft).toBe(false);

      fireEvent.click(moveToDraftBtn);
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
      const moveToDraftBody = JSON.parse((mockFetch.mock.calls[1] as any)[1].body);
      expect(moveToDraftBody.saveAsDraft).toBe(true);
    });

    it('P2-4: wraps Add Photos PATCH in try/catch/finally with e.target.value = "" and keys DrivingOptionsSection on ${listing?.id}-${form.category} while syncing driver_option', async () => {
      mockGetListing.mockResolvedValueOnce(publishedVerifiedListing);
      mockUploadFile.mockResolvedValueOnce('https://cdn.gorentls.com/creta-2.jpg');
      const mockFetch = vi.fn().mockRejectedValueOnce(new Error('Network down'));
      vi.stubGlobal('fetch', mockFetch);

      const { default: EditListingPage } = await import('@/app/(dashboard)/owner/listings/[id]/edit/page');
      const { container } = render(React.createElement(EditListingPage));

      await screen.findByDisplayValue('Hyundai Creta SX');

      // Verify DrivingOptionsSection key and driver_option sync
      const withDriverRadio = screen.getByRole('radio', { name: /with driver only/i });
      fireEvent.click(withDriverRadio);
      const wdPriceInput = screen.getByLabelText(/with driver daily rate/i);
      fireEvent.change(wdPriceInput, { target: { value: '4100' } });

      // Trigger Add Photos with rejecting PATCH fetch — must not throw unhandled and must toast.error
      const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput).not.toBeNull();
      const testFile = new File(['img-bytes'], 'photo.jpg', { type: 'image/jpeg' });
      fireEvent.change(fileInput, { target: { files: [testFile] } });

      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      await waitFor(() => expect(mockToast.error).toHaveBeenCalled());

      const editSrc = readFrontend('src/app/(dashboard)/owner/listings/[id]/edit/page.tsx');
      expect(editSrc).toMatch(/key=\{`\$\{listing\?\.id\}-\$\{form\.category\}`\}/);
      expect(editSrc).toMatch(/try\s*\{[\s\S]*?fetch\(`\/api\/owner\/listings\/\$\{listing\.id\}`[\s\S]*?\}\s*catch[\s\S]*?\}\s*finally\s*\{[\s\S]*?e\.target\.value\s*=\s*''/);

      // Clicking Save Changes after selecting With Driver Only must sync driver_option='with_driver'
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, listing: publishedVerifiedListing }),
      });
      const saveChangesBtn = screen.getByRole('button', { name: /save changes/i });
      fireEvent.click(saveChangesBtn);
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
      const patchBody = JSON.parse((mockFetch.mock.calls[1] as any)[1].body);
      expect(patchBody.driver_option).toBe('with_driver');
    });
  });

  // =========================================================================
  // 8. dashboard/bookings/[id]/page.tsx (P1-4)
  // =========================================================================
  describe('dashboard/bookings/[id]/page.tsx — P1-4', () => {
    it.each(['PENDING', 'AWAITING_APPROVAL', 'PENDING_OWNER_REVIEW'])(
      'P1-4: renders owner Accept Booking and Reject buttons when booking status is %s',
      async (status) => {
        const start = futureISODateOffset(3);
        const end = futureISODateOffset(5);
        mockUseParams.mockReturnValue({ id: BOOKING_ID });
        mockFrom.mockImplementation(() => createChainBuilder({ data: null, error: null }));
        mockGetBooking.mockResolvedValueOnce({
          id: BOOKING_ID,
          status,
          startDate: start,
          endDate: end,
          totalDays: 3,
          totalAmount: 7500,
          owner: { id: OWNER_USER_ID, fullName: 'Owner One' },
          renter: { id: RENTER_USER_ID, fullName: 'Renter One' },
          listing: { id: LISTING_ID, title: 'Swift Dzire', city: 'Hyderabad', images: [] },
        });

        const { default: BookingDetailPage } = await import('@/app/(dashboard)/dashboard/bookings/[id]/page');
        render(React.createElement(BookingDetailPage));

        expect(await screen.findByRole('button', { name: /accept booking/i })).toBeTruthy();
        expect(screen.getByRole('button', { name: /reject/i })).toBeTruthy();
      }
    );
  });

  // =========================================================================
  // 9. checkout/page.tsx (P2-5)
  // =========================================================================
  describe('checkout/page.tsx — P2-5', () => {
    it('P2-5: separates listing fetch [itemId, bookingId] from compliance/user effect so auth settling does not reset advancePct or refetch listing', async () => {
      const start = futureISODateOffset(4);
      const end = futureISODateOffset(6);
      mockUseSearchParams.mockReturnValue(
        new URLSearchParams(`item=${LISTING_ID}&start=${start}&end=${end}`)
      );

      mockGetListing.mockResolvedValue({
        id: LISTING_ID,
        owner_id: OWNER_USER_ID,
        title: 'Toyota Fortuner',
        category: 'cars',
        city: 'Hyderabad',
        price_per_day: 5000,
        security_deposit: 10000,
        images: ['https://cdn.gorentls.com/fortuner.jpg'],
        listing_images: [{ id: 'img-1', image_url: 'https://cdn.gorentls.com/fortuner.jpg' }],
        stores: { id: OWNER_USER_ID, store_name: 'Prime Fleet', store_city: 'Hyderabad', verification_status: 'verified' },
      });

      mockRpc.mockResolvedValue({ data: 20, error: null });
      mockFrom.mockImplementation(() => createChainBuilder({ data: null, error: null }));
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          json: async () => ({
            base_rental: 10000,
            platform_fee: 500,
            gst_amount: 0,
            total_amount: 10500,
            security_deposit: 10000,
          }),
        }))
      );

      // Start with authLoading: true, user: null
      mockUseAuth.mockReturnValue({ user: null, token: null, isLoading: true });
      const { default: CheckoutPage } = await import('@/app/checkout/page');
      const { rerender } = render(React.createElement(CheckoutPage));

      const fullPayBtn = await screen.findByRole('button', { name: /pay 100% full payment/i });
      expect(mockGetListing).toHaveBeenCalledTimes(1);

      // User selects 100% Full Payment before auth settles
      fireEvent.click(fullPayBtn);
      await screen.findByText(/Payable Now \(100% Advance \+ Deposit\)/i);

      // Auth finishes settling -> user object arrives and authLoading flips to false
      mockUseAuth.mockReturnValue({
        user: { id: RENTER_USER_ID, email: 'renter@gorentls.com', fullName: 'Renter One', phone: '9876543210' },
        token: 'jwt-renter',
        isLoading: false,
      });
      rerender(React.createElement(CheckoutPage));

      // Wait for quote effect after user settles
      await waitFor(() => expect(screen.getByText(/Payable Now \(100% Advance \+ Deposit\)/i)).toBeTruthy());
      expect(mockGetListing).toHaveBeenCalledTimes(1);

      const checkoutSrc = readFrontend('src/app/checkout/page.tsx');
      expect(checkoutSrc).toMatch(/\}\s*,\s*\[\s*itemId\s*,\s*bookingId\s*\]\s*\)/);
      expect(checkoutSrc).toMatch(/\}\s*,\s*\[\s*user\?\.id\s*,\s*authLoading\s*\]\s*\)/);
    });
  });

  // =========================================================================
  // 10. OwnerActionRequiredPanel.tsx & PhotoEvidenceUploader.tsx (P2-6)
  // =========================================================================
  describe('OwnerActionRequiredPanel.tsx & PhotoEvidenceUploader.tsx — P2-6', () => {
    it('P2-6a: OwnerActionRequiredPanel disables Approve and Reject buttons while isActionLoading is true', async () => {
      let resolveApprove!: (val: any) => void;
      mockAcceptBookingAction.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveApprove = resolve;
          })
      );

      const { OwnerActionRequiredPanel } = await import('@/components/owner/OwnerActionRequiredPanel');
      render(
        React.createElement(OwnerActionRequiredPanel, {
          pendingRequests: [
            {
              id: BOOKING_ID,
              listingId: LISTING_ID,
              listingTitle: 'Innova Crysta',
              renterName: 'Renter One',
              startDate: futureISODateOffset(2),
              endDate: futureISODateOffset(4),
              totalDays: 3,
              totalAmount: 9000,
              advanceAmount: 1800,
              createdAt: new Date().toISOString(),
            },
          ],
        })
      );

      const approveBtn = screen.getByRole('button', { name: /^approve$/i });
      const rejectBtn = screen.getByRole('button', { name: /^reject$/i });

      fireEvent.click(approveBtn);

      await waitFor(() => {
        expect((approveBtn as HTMLButtonElement).disabled).toBe(true);
        expect((rejectBtn as HTMLButtonElement).disabled).toBe(true);
      });

      resolveApprove({ success: true });

      await waitFor(() => {
        expect((approveBtn as HTMLButtonElement).disabled).toBe(false);
        expect((rejectBtn as HTMLButtonElement).disabled).toBe(false);
      });
    });

    it('P2-6b: PhotoEvidenceUploader emits toast.error on upload failure and clears photo.error on retry', async () => {
      const origCreateObjectURL = URL.createObjectURL;
      const origRevokeObjectURL = URL.revokeObjectURL;
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: vi.fn(() => 'blob:mock-preview'),
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: vi.fn(),
      });

      try {
        const uploadMock = vi
          .fn()
          .mockResolvedValueOnce({ error: { message: 'Storage gateway timeout' } })
          .mockResolvedValueOnce({ error: null });

        mockStorageFrom.mockReturnValue({ upload: uploadMock });

        const onUploadComplete = vi.fn();
        const { PhotoEvidenceUploader } = await import('@/components/return/PhotoEvidenceUploader');
        const { container } = render(
          React.createElement(PhotoEvidenceUploader, {
            bookingId: BOOKING_ID,
            type: 'handover',
            onUploadComplete,
          })
        );

        const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
        const evidenceFile = new File(['evidence-bytes'], 'odometer.jpg', { type: 'image/jpeg' });
        fireEvent.change(fileInput, { target: { files: [evidenceFile] } });

        const submitBtn = await screen.findByRole('button', { name: /submit 1 photos/i });
        fireEvent.click(submitBtn);

        await screen.findByText(/failed to upload/i);
        expect(mockToast.error).toHaveBeenCalled();

        // Retry upload — should clear photo.error and remove "Failed to upload" overlay
        fireEvent.click(screen.getByRole('button', { name: /submit 1 photos/i }));

        await waitFor(() => expect(onUploadComplete).toHaveBeenCalledTimes(1));
        expect(screen.queryByText(/failed to upload/i)).toBeNull();
      } finally {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: origCreateObjectURL,
        });
        Object.defineProperty(URL, 'revokeObjectURL', {
          configurable: true,
          writable: true,
          value: origRevokeObjectURL,
        });
      }
    });
  });
});
