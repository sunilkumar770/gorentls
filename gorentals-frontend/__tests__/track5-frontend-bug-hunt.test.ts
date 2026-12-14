import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockStorageFrom = vi.fn();
const mockGetUser = vi.fn();
const mockRequireOwner = vi.fn();
const mockResolveAuthenticatedOwner = vi.fn();
const mockResolveAuthenticatedAdmin = vi.fn();
const mockRevalidatePath = vi.fn();
const mockEvaluateListingActivationGate = vi.fn();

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

vi.mock('@/lib/compliance/server-auth', () => ({
  resolveAuthenticatedOwner: (...args: any[]) => mockResolveAuthenticatedOwner(...args),
  resolveAuthenticatedAdmin: (...args: any[]) => mockResolveAuthenticatedAdmin(...args),
}));

vi.mock('@/lib/compliance/gates', () => ({
  evaluateListingActivationGate: (...args: any[]) => mockEvaluateListingActivationGate(...args),
  resolveListingStateCode: () => '36',
}));

vi.mock('@/lib/security/encryption', () => ({
  encryptSensitiveField: (val: string) => ({
    ciphertext: `enc:${val}`,
    hash: `hash:${val}`,
    last4: val.slice(-4),
  }),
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
const OWNER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER_ACCOUNT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const LISTING_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BOOKING_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const RENTER_USER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const STORE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';

function readFrontend(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

describe('Track 5 — Total Frontend & Full-Project Bug Hunt Remediation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    mockRequireOwner.mockResolvedValue({ id: OWNER_USER_ID, email: 'owner@gorentls.com', role: 'OWNER' });
    mockGetUser.mockResolvedValue({ data: { user: { id: RENTER_USER_ID, email: 'renter@gorentls.com', user_metadata: { full_name: 'Renter One' } } } });
    mockEvaluateListingActivationGate.mockResolvedValue({ allowed: true });
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  describe('Group A — Vehicle Listing Schema, Edit, Draft Save & Storage', () => {
    it('A1: vehicleListingSchema & draftListingSchema accept Postgres +00:00 timestamps, singular legacy categories, and relative storage paths', async () => {
      const { vehicleListingSchema, draftListingSchema } = await import('@/lib/validations/vehicleListing');

      const strictResult = vehicleListingSchema.safeParse({
        title: 'Royal Enfield Classic 350',
        description: 'Well-maintained cruiser bike for Hyderabad rides',
        category: 'bike',
        seating_capacity: 2,
        driver_option: 'self_drive',
        permit_type: 'RENT_A_MOTORCYCLE',
        permit_expiry: '2028-05-20T10:30:00+00:00',
        insurance_expiry: '2028-06-20T00:00:00+05:30',
        fitness_expiry: '2028-07-01T12:00:00Z',
        price_per_day: 900,
        security_deposit: 2000,
        location: 'Madhapur',
        city: 'Hyderabad',
        images: ['listings/owner-1/bike.jpg'],
      });
      expect(strictResult.success).toBe(true);
      if (strictResult.success) {
        expect(strictResult.data.category).toBe('bikes');
      }

      const draftResult = draftListingSchema.safeParse({
        title: 'Unfinished Fleet Draft',
        category: 'car',
        seating_capacity: null,
        permit_expiry: '2028-05-20T10:30:00+00:00',
        images: ['listings/owner-1/draft.jpg'],
      });
      expect(draftResult.success).toBe(true);
    });

    it('A2: mapListingResponse populates top-level images[] alongside listing_images[] and exports invalidateListingCache', async () => {
      const listingsMod = await import('@/services/listings');
      expect(typeof (listingsMod as any).invalidateListingCache).toBe('function');

      let fetchCount = 0;
      mockFrom.mockImplementation((table: string) => {
        if (table !== 'listings') {
          return createChainBuilder({ data: null, error: null });
        }
        fetchCount += 1;
        return createChainBuilder({
          data: {
            id: LISTING_ID,
            owner_id: OWNER_USER_ID,
            title: `Car Version ${fetchCount}`,
            category: 'cars',
            price_per_day: 2500,
            security_deposit: 5000,
            images: ['listings/owner-1/car-1.jpg'],
            is_available: true,
            is_published: false,
            status: 'draft',
          },
          error: null,
        });
      });

      const first = await listingsMod.getListing(LISTING_ID);
      expect(first?.images).toEqual(['https://test.supabase.co/storage/v1/object/public/listing-images/listings/owner-1/car-1.jpg']);
      expect(first?.listing_images?.[0]?.image_url).toBe('https://test.supabase.co/storage/v1/object/public/listing-images/listings/owner-1/car-1.jpg');

      const cached = await listingsMod.getListing(LISTING_ID);
      expect(cached?.title).toBe('Car Version 1');

      (listingsMod as any).invalidateListingCache(LISTING_ID);
      const fresh = await listingsMod.getListing(LISTING_ID);
      expect(fresh?.title).toBe('Car Version 2');
    });

    it('A3: getListingsByOwner returns public listings and hydrates owner metadata without querying users_public', async () => {
      const listingsMod = await import('@/services/listings');
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          return createChainBuilder({
            data: [
              {
                id: LISTING_ID,
                owner_id: OWNER_USER_ID,
                title: 'Swift Dzire Public',
                category: 'cars',
                price_per_day: 2200,
                security_deposit: 3000,
                images: ['https://cdn.gorentls.com/swift.jpg'],
                is_published: true,
                is_available: true,
                status: 'active',
              },
            ],
            error: null,
          });
        }
        return createChainBuilder();
      });
      mockRpc.mockResolvedValue({
        data: [
          {
            owner_id: OWNER_USER_ID,
            display_name: 'Owner Name',
            store_name: 'Swift Store',
            store_slug: 'swift-store',
            kyc_verified: true,
            payment_verified: true,
            payment_status: 'PAYMENT_ENABLED',
            city: 'Hyderabad',
            state: 'Telangana',
          },
        ],
        error: null,
      });

      const results = await listingsMod.getListingsByOwner(OWNER_USER_ID);
      expect(results).toHaveLength(1);
      expect(results[0].title).toBe('Swift Dzire Public');
      expect(results[0].images).toEqual(['https://cdn.gorentls.com/swift.jpg']);
      expect(results[0].owner?.kycVerified).toBe(true);
    });

    it('A4: PATCH /api/owner/listings/[id] honours saveAsDraft:true and persists offers_self_drive/offers_with_driver & custom paise rates', async () => {
      let capturedUpdatePayload: any = null;
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          const b = createChainBuilder({
            data: {
              id: LISTING_ID,
              owner_id: OWNER_USER_ID,
              title: 'Innova Hycross',
              category: 'cars',
              vehicle_subtype: 'MPV',
              seating_capacity: 7,
              driver_option: 'both',
              price_per_day: 4000,
              security_deposit: 5000,
              permit_type: 'RENT_A_CAB',
              verification_status: 'PENDING',
              status: 'active',
              is_published: true,
              is_bookable: true,
              images: ['https://cdn.gorentls.com/hycross.jpg'],
            },
            error: null,
          });
          b.update = vi.fn((payload: any) => {
            capturedUpdatePayload = payload;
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
          submitForVerification: false,
          offers_self_drive: true,
          offers_with_driver: true,
          self_drive_price_per_day: 3800,
          with_driver_price_per_day: 5100,
          driver_notes: 'Chauffeur fluent in Telugu & English',
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(200);
      expect(capturedUpdatePayload).toMatchObject({
        status: 'draft',
        is_published: false,
        is_bookable: false,
        offers_self_drive: true,
        offers_with_driver: true,
        self_drive_price_per_day: 3800,
        with_driver_price_per_day: 5100,
        driver_notes: 'Chauffeur fluent in Telugu & English',
        self_drive_rate_paise: 380000,
        with_driver_rate_paise: 510000,
      });
    });

    it('A5: edit/page.tsx uses noValidate, user.id upload path, DrivingOptionsSection memoization, and FleetUnits/ActionPanel stopPropagation', () => {
      const editSrc = readFrontend('src/app/(dashboard)/owner/listings/[id]/edit/page.tsx');
      expect(editSrc).toMatch(/<form\s+[^>]*noValidate/);
      expect(editSrc).toContain('offers_self_drive');
      expect(editSrc).toContain('saveAsDraft');
      expect(editSrc).toContain('invalidateListingCache');
      expect(editSrc).toContain('listings/${');
      expect(editSrc).not.toContain('listings/${listing.id}/');
      expect(editSrc).toContain('useCallback');
      expect(editSrc).toContain('useMemo');

      const drivingSrc = readFrontend('src/components/listing/DrivingOptionsSection.tsx');
      expect(drivingSrc).toContain('onChangeRef');

      const fleetDrawerSrc = readFrontend('src/components/availability/FleetUnitsDrawer.tsx');
      expect(fleetDrawerSrc).toContain('e.stopPropagation()');

      const actionPanelSrc = readFrontend('src/components/availability/ActionPanel.tsx');
      expect(actionPanelSrc).toContain('e.stopPropagation()');

      const availMgrSrc = readFrontend('src/components/availability/AvailabilityManager.tsx');
      expect(availMgrSrc).toMatch(/type="button"[\s\S]{0,300}Retry/);
    });

    it('A6: owner/drafts invalidates caches on actions, POST /api/owner/onboarding/submit avoids dropped passkey column and uses context.userId, ComplianceWizard unlocks verified Step 3 reload', async () => {
      const draftsSrc = readFrontend('src/app/(dashboard)/owner/drafts/page.tsx');
      expect(draftsSrc).toContain("invalidateSwrCache('owner-listings:')");
      expect(draftsSrc).toContain('invalidateListingCache');

      const wizardSrc = readFrontend('src/app/(dashboard)/owner/compliance/ComplianceWizard.tsx');
      expect(wizardSrc).toMatch(/verificationStatus\s*!==\s*['"]VERIFIED['"]/);

      const step3Src = readFrontend('src/app/(dashboard)/owner/compliance/Step3Settlement.tsx');
      expect(step3Src).toContain('!putRes.ok');

      const createListingSrc = readFrontend('src/app/(protected)/create-listing/page.tsx');
      expect(createListingSrc).not.toContain('vehicle_subtype: "SUV"');
      expect(createListingSrc).toContain("e.target.value = ''");

      mockResolveAuthenticatedOwner.mockResolvedValue({
        context: { userId: OWNER_USER_ID, ownerId: OWNER_ACCOUNT_ID, userEmail: 'owner@gorentls.com' },
        errorResponse: null,
      });

      let storeUpsertPayload: any = null;
      let kycUpsertPayload: any = null;
      mockFrom.mockImplementation((table: string) => {
        if (table === 'store_onboarding_profiles') {
          const b = createChainBuilder({ data: { store_id: STORE_ID, store_slug: 'test-store' }, error: null });
          b.upsert = vi.fn((payload: any) => {
            storeUpsertPayload = payload;
            return b;
          });
          return b;
        }
        if (table === 'owner_kyc_applications') {
          const b = createChainBuilder({ data: { id: 'kyc-1' }, error: null });
          b.upsert = vi.fn((payload: any) => {
            kycUpsertPayload = payload;
            return b;
          });
          return b;
        }
        return createChainBuilder({ data: { email: 'owner@gorentls.com', phone: '+919876543210' }, error: null });
      });

      const { POST: submitPost } = await import('@/app/api/owner/onboarding/submit/route');
      const submitReq = new NextRequest('https://www.gorentls.com/api/owner/onboarding/submit', {
        method: 'POST',
        body: JSON.stringify({
          storeName: 'Hyderabad Fleet',
          legalEntityName: 'Hyderabad Fleet Pvt Ltd',
          entityType: 'COMPANY',
          taxStatus: 'GST_UNREGISTERED_DECLARED',
          panNumber: 'ABCCE1234F',
          stateCode: '36',
          city: 'Hyderabad',
          pincode: '500081',
          inventoryCategory: 'GENERAL_GEAR_ONLY',
          bankAccountHolderName: 'Hyderabad Fleet Pvt Ltd',
          bankAccountNumberMasked: 'XXXX1234',
          bankIfscCode: 'HDFC0001234',
          consents: {
            d1BusinessIdentity: true,
            d2GstUnregistered: true,
            d3GstRegistered: false,
            d4CommercialVehicleCompliance: false,
            d5PaymentAndTdsAuthorisation: true,
            d6MarketplaceIntermediaryRole: true,
            d7RefundAndDamageRules: true,
            d8DpdpPrivacyNoticeUnbundled: true,
            consentVersion: 'v1.0-2026-10-22',
            consentSha256Hash: 'a'.repeat(64),
          },
        }),
      });
      const submitRes = await submitPost(submitReq);
      expect(submitRes.status).toBe(200);
      expect(storeUpsertPayload.owner_user_id).toBe(OWNER_USER_ID);
      expect(kycUpsertPayload.user_id).toBe(OWNER_USER_ID);
      expect(kycUpsertPayload).not.toHaveProperty('passkey');
    });
  });

  describe('Group B — Checkout, Bookings, Reviews, Stores, Storage & UI Bug Fixes', () => {
    it('B1: submitReview inserts listing_id, owner_id, comment & review_text, and getListingReviewsPaginated reads comment || review_text with APPROVED filter', async () => {
      let insertedReview: any = null;
      mockFrom.mockImplementation((table: string) => {
        if (table === 'bookings') {
          return createChainBuilder({
            data: {
              id: BOOKING_ID,
              renter_id: RENTER_USER_ID,
              listing_id: LISTING_ID,
              status: 'COMPLETED',
              listing: { owner_id: OWNER_USER_ID },
            },
            error: null,
          });
        }
        if (table === 'reviews') {
          const b = createChainBuilder({ data: null, error: null });
          b.maybeSingle = vi.fn(async () => ({ data: null, error: null }));
          b.insert = vi.fn((payload: any) => {
            insertedReview = payload;
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: 'rev-1',
                    ...payload,
                    created_at: '2026-12-13T10:00:00Z',
                  },
                  error: null,
                }),
              }),
            };
          });
          b.then = (onFulfilled: any, onRejected: any) =>
            Promise.resolve({
              data: [
                {
                  id: 'rev-2',
                  listing_id: LISTING_ID,
                  reviewer_id: RENTER_USER_ID,
                  booking_id: BOOKING_ID,
                  rating: 5,
                  comment: null,
                  review_text: 'Smooth handover and spotless vehicle condition!',
                  created_at: '2026-12-13T10:00:00Z',
                  reviewer: null,
                },
              ],
              count: 1,
              error: null,
            }).then(onFulfilled, onRejected);
          return b;
        }
        return createChainBuilder();
      });

      const reviewsMod = await import('@/services/reviews');
      await reviewsMod.submitReview(BOOKING_ID, 5, 'Smooth handover and spotless vehicle condition!');

      expect(insertedReview).toMatchObject({
        booking_id: BOOKING_ID,
        listing_id: LISTING_ID,
        owner_id: OWNER_USER_ID,
        reviewer_id: RENTER_USER_ID,
        reviewee_id: OWNER_USER_ID,
        comment: 'Smooth handover and spotless vehicle condition!',
        review_text: 'Smooth handover and spotless vehicle condition!',
        moderation_status: 'APPROVED',
      });

      mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'not found' } });
      const paginated = await reviewsMod.getListingReviewsPaginated(LISTING_ID);
      expect(paginated.reviews).toHaveLength(1);
      expect(paginated.reviews[0].comment).toBe('Smooth handover and spotless vehicle condition!');
    });

    it('B2: /api/admin/kyc/document-url signs from kyc-documents bucket with fallback instead of orphaned kyc-documents-private', async () => {
      mockResolveAuthenticatedAdmin.mockResolvedValue({
        context: { userId: ADMIN_ID, email: 'admin@gorentls.com', role: 'SUPER_ADMIN' },
        errorResponse: null,
      });

      const bucketsQueried: string[] = [];
      mockStorageFrom.mockImplementation((bucket: string) => {
        bucketsQueried.push(bucket);
        return {
          createSignedUrl: vi.fn(async () => {
            if (bucket === 'kyc-documents') {
              return { data: { signedUrl: 'https://test.supabase.co/signed/kyc-doc' }, error: null };
            }
            return { data: null, error: { message: 'Object not found' } };
          }),
        };
      });
      mockFrom.mockImplementation(() => createChainBuilder({ data: null, error: null }));

      const { POST } = await import('@/app/api/admin/kyc/document-url/route');
      const req = new NextRequest('https://www.gorentls.com/api/admin/kyc/document-url', {
        method: 'POST',
        body: JSON.stringify({ object_path: `${OWNER_USER_ID}/aadhaar_front.jpg` }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(bucketsQueried).toContain('kyc-documents');
    });

    it('B3: Booking detail, Payment Failed -> Checkout, Evidence Uploader, Profile Address Picker, Owner Panel, Bookings Tabs, Search Radius, Listing Wishlist, Store Detail & FooterGuard', () => {
      const bookingDetailSrc = readFrontend('src/app/(dashboard)/dashboard/bookings/[id]/page.tsx');
      expect(bookingDetailSrc).toContain('/my-rentals/${id}/return');
      expect(bookingDetailSrc).toContain('/my-rentals/${id}/dispute');
      expect(bookingDetailSrc).not.toContain('/dashboard/bookings/${id}/return');
      expect(bookingDetailSrc).not.toContain('/dashboard/bookings/${id}/dispute');
      expect(bookingDetailSrc).toMatch(/isRenter[\s\S]{0,200}!hasReviewed/);
      expect(bookingDetailSrc).toMatch(/booking\.status\s*===\s*'CONFIRMED'[\s\S]{0,600}Cancel/i);

      const paymentFailedSrc = readFrontend('src/app/payment/failed/page.tsx');
      expect(paymentFailedSrc).toContain('/checkout?booking_id=');

      const checkoutSrc = readFrontend('src/app/checkout/page.tsx');
      expect(checkoutSrc).toMatch(/isLoading:\s*authLoading/);
      expect(checkoutSrc).toContain("params.get('booking_id') || params.get('bookingId')");
      expect(checkoutSrc).toContain('!authLoading');

      const uploaderSrc = readFrontend('src/components/return/PhotoEvidenceUploader.tsx');
      expect(uploaderSrc).not.toContain('.from("listing-images")');
      expect(uploaderSrc).not.toContain(".from('listing-images')");
      expect(uploaderSrc).toContain('MAX_EVIDENCE_BYTES');

      const profileSrc = readFrontend('src/app/(dashboard)/dashboard/profile/page.tsx');
      expect(profileSrc).toMatch(/<form\s+[^>]*noValidate/);
      expect(profileSrc).not.toMatch(/handleAddressChange\(addr\)\s*setShowAddressPicker\(false\)/);

      const ownerPanelSrc = readFrontend('src/components/owner/OwnerActionRequiredPanel.tsx');
      expect(ownerPanelSrc).toContain('onActionComplete');
      expect(ownerPanelSrc).not.toContain('toast.promise');

      const ownerDashSrc = readFrontend('src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx');
      expect(ownerDashSrc).toContain('onActionComplete={fetchData}');

      const bookingsListSrc = readFrontend('src/app/(dashboard)/dashboard/bookings/page.tsx');
      expect(bookingsListSrc).toContain('hasInitializedTabRef');
      expect(bookingsListSrc).toContain('handledDeepLinkRef');
      expect(bookingsListSrc).not.toMatch(/\},\s*\[bookingIdParam,\s*ownerBookings,\s*isExpired,\s*isEnded,\s*ownerTab\]\)/);

      const searchSrc = readFrontend('src/app/(public)/search/SearchPageClient.tsx');
      expect(searchSrc).not.toContain('if (radiusFiltered.length > 0) result = radiusFiltered;');

      const listingDetailSrc = readFrontend('src/app/(public)/listings/[id]/ListingDetailClient.tsx');
      expect(listingDetailSrc).toContain('WishlistButton');
      expect(listingDetailSrc).not.toContain('setIsLiked(!isLiked)');
      expect(listingDetailSrc).toContain('setShowProtection(true)');

      const storeDetailSrc = readFrontend('src/app/(public)/stores/[id]/StoreDetailClient.tsx');
      expect(storeDetailSrc).toContain('get_public_store_summary');

      const footerGuardSrc = readFrontend('src/components/layout/FooterGuard.tsx');
      expect(footerGuardSrc).toContain("'/admin/login'");
      expect(footerGuardSrc).not.toContain("'/auth/admin-login'");

      const escrowSrc = readFrontend('src/app/actions/escrow.ts');
      expect(escrowSrc).not.toContain("revalidatePath('/admin/disputes')");
    });

    it('B4: Migration #130 exists with get_owner_inventory(verification_status), public store/rating views, rentals-evidence RLS & buckets, and schema reload', () => {
      const migPath = path.join(repoRoot, 'supabase', 'migrations', '20261214120000_track5_storage_and_public_rls.sql');
      expect(fs.existsSync(migPath)).toBe(true);
      const sql = fs.readFileSync(migPath, 'utf8');
      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_owner_inventory');
      expect(sql).toContain('verification_status');
      expect(sql).toContain('SET search_path = public, pg_temp');
      expect(sql).toContain('get_public_store_directory');
      expect(sql).toContain('get_store_public_ratings');
      expect(sql).toContain('get_public_store_summary');
      expect(sql).toContain('get_public_reviews');
      expect(sql).toContain('rentals-evidence');
      expect(sql).toContain('gorentals-assets');
      expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
    });
  });
});
