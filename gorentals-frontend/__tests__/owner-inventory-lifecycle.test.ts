// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { generateTestJWT } from './helpers/mockHarness';
import { futureISTDate, pastISTDate } from './helpers/ist-dates';
import { checkListingHasFutureBookings } from '@/lib/listingBookings';
import { DELETE as deleteHandler } from '@/app/api/owner/listings/[id]/route';
import { PATCH as archiveHandler } from '@/app/api/owner/listings/[id]/archive/route';
import { PATCH as restoreHandler } from '@/app/api/owner/listings/[id]/restore/route';
import { GET as getOwnerListingsHandler } from '@/app/api/owner/listings/route';
import { GET as quoteHandler } from '@/app/api/payments/quote/route';
import { publishListing, getListingsByOwner } from '@/services/listings';

const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const OWNER_ID = '22222222-2222-4222-a222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-a333-333333333333';
const LISTING_ID = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';

// Mock Next.js headers and cache
const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  getAll: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => mockCookieStore),
  headers: vi.fn(async () => new Map()),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

const mockDb = vi.hoisted(() => {
  const state = {
    listings: [] as any[],
    bookings: [] as any[],
    users: [] as any[],
  };

  function createMockClient() {
    return {
      rpc: vi.fn(async (rpcName: string, params: any) => {
        if (rpcName === 'listing_has_future_bookings') {
          const todayStr = '2026-09-08';
          const hasFuture = state.bookings.some((b) => {
            if (b.listing_id !== params.p_listing_id) return false;
            const status = (b.status || '').toUpperCase();
            const bStatus = (b.booking_status || '').toUpperCase();
            if (['CANCELLED', 'REJECTED', 'COMPLETED', 'EXPIRED'].includes(status) || ['CANCELLED', 'REJECTED', 'COMPLETED', 'EXPIRED'].includes(bStatus)) {
              return false;
            }
            const isStalePending = (status === 'PENDING_PAYMENT' || bStatus === 'PENDING_PAYMENT') &&
              b.created_at && b.created_at < new Date(Date.now() - 60 * 60 * 1000).toISOString();
            if (isStalePending) return false;

            if (b.end_date >= todayStr) return true;
            if (['IN_USE', 'IN_PROGRESS', 'DISPUTED', 'RETURNED'].includes(status)) return true;
            return false;
          });
          return { data: hasFuture, error: null };
        }
        return { data: null, error: new Error('Unknown RPC') };
      }),
      from: vi.fn((table: string) => {
        const currentTable = table;
        const filters: { field: string; op: string; val: any }[] = [];
        let selectFields = '*';

        const builder: any = {
          select: vi.fn((fields: string) => {
            selectFields = fields;
            return builder;
          }),
          eq: vi.fn((field: string, val: any) => {
            filters.push({ field, op: 'eq', val });
            return builder;
          }),
          neq: vi.fn((field: string, val: any) => {
            filters.push({ field, op: 'neq', val });
            return builder;
          }),
          in: vi.fn((field: string, val: any[]) => {
            filters.push({ field, op: 'in', val });
            return builder;
          }),
          order: vi.fn(() => builder),
          then: (resolve: any, reject: any) => {
            const rows =
              currentTable === 'listings'
                ? state.listings
                : currentTable === 'users'
                  ? state.users
                  : state.bookings;
            const matches = rows.filter((r) =>
              filters.every((f) => {
                if (f.op === 'eq') return r[f.field] === f.val;
                if (f.op === 'neq') return r[f.field] !== f.val;
                if (f.op === 'in') return f.val.includes(r[f.field]);
                return true;
              })
            );
            return Promise.resolve({ data: matches, error: null }).then(resolve, reject);
          },
          update: vi.fn((updates: any) => {
            return {
              eq: vi.fn((field: string, val: any) => {
                const rows = currentTable === 'listings' ? state.listings : state.bookings;
                for (const row of rows) {
                  if (row[field] === val) {
                    Object.assign(row, updates);
                  }
                }
                return {
                  select: vi.fn(() => ({
                    single: vi.fn(async () => ({ data: updates, error: null })),
                  })),
                  error: null,
                };
              }),
            };
          }),
          maybeSingle: vi.fn(async () => {
            const rows =
              currentTable === 'listings'
                ? state.listings
                : currentTable === 'users'
                  ? state.users
                  : state.bookings;
            const match = rows.find((r) =>
              filters.every((f) => {
                if (f.op === 'eq') return r[f.field] === f.val;
                if (f.op === 'neq') return r[f.field] !== f.val;
                return true;
              })
            );
            return { data: match || null, error: null };
          }),
          single: vi.fn(async () => {
            const rows =
              currentTable === 'listings'
                ? state.listings
                : currentTable === 'users'
                  ? state.users
                  : state.bookings;
            const match = rows.find((r) =>
              filters.every((f) => {
                if (f.op === 'eq') return r[f.field] === f.val;
                if (f.op === 'neq') return r[f.field] !== f.val;
                return true;
              })
            );
            return { data: match || null, error: match ? null : new Error('Not found') };
          }),
        };

        return builder;
      }),
    };
  }

  const mockSharedClient = createMockClient();
  return { state, mockSharedClient };
});

const mockListings = mockDb.state.listings;
const mockBookings = mockDb.state.bookings;
const mockUsers = mockDb.state.users;

function setMockListings(items: any[]) {
  mockListings.length = 0;
  mockListings.push(...items);
}

function setMockBookings(items: any[]) {
  mockBookings.length = 0;
  mockBookings.push(...items);
}

function setMockUsers(items: any[]) {
  mockUsers.length = 0;
  mockUsers.push(...items);
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => mockDb.mockSharedClient),
}));

vi.mock('@supabase/ssr', () => ({
  createBrowserClient: vi.fn(() => mockDb.mockSharedClient),
}));

describe('Owner Inventory Lifecycle & Delete Guardrails', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');

    setMockListings([
      {
        id: LISTING_ID,
        owner_id: OWNER_ID,
        title: 'Sony Alpha A7 IV Camera',
        status: 'active',
        is_bookable: true,
        is_published: true,
        is_available: true,
      },
    ]);

    setMockBookings([]);
    setMockUsers([
      {
        id: OWNER_ID,
        email: 'owner@gorentls.com',
        user_type: 'OWNER',
        is_active: true,
      },
      {
        id: OTHER_USER_ID,
        email: 'other@gorentls.com',
        user_type: 'RENTER',
        is_active: true,
      },
    ]);
    vi.clearAllMocks();
  });

  // ── 1. Future Booking Check Helper ───────────────────────────────────────────
  describe('checkListingHasFutureBookings helper', () => {
    it('should return false when a listing has no bookings at all', async () => {
      setMockBookings([]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(false);
    });

    it('should return false when all bookings are completed in the past', async () => {
      setMockBookings([
        {
          id: 'booking-1',
          listing_id: LISTING_ID,
          status: 'COMPLETED',
          booking_status: 'COMPLETED',
          end_date: pastISTDate(30),
        },
      ]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(false);
    });

    it('should return false when all bookings are cancelled or rejected', async () => {
      setMockBookings([
        {
          id: 'booking-2',
          listing_id: LISTING_ID,
          status: 'CANCELLED',
          booking_status: 'CANCELLED',
          end_date: futureISTDate(10),
        },
        {
          id: 'booking-3',
          listing_id: LISTING_ID,
          status: 'REJECTED',
          booking_status: 'REJECTED',
          end_date: futureISTDate(15),
        },
      ]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(false);
    });

    it('should return true when a confirmed booking has a future end date', async () => {
      setMockBookings([
        {
          id: 'booking-4',
          listing_id: LISTING_ID,
          status: 'CONFIRMED',
          booking_status: 'CONFIRMED',
          end_date: futureISTDate(10),
        },
      ]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(true);
    });

    it('should return true when a booking is actively IN_USE even if past end date', async () => {
      setMockBookings([
        {
          id: 'booking-5',
          listing_id: LISTING_ID,
          status: 'IN_USE',
          booking_status: 'IN_USE',
          end_date: pastISTDate(10), // Date in past, but not yet returned!
        },
      ]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(true);
    });

    it('should return false when a booking is EXPIRED even if end_date is in the future', async () => {
      setMockBookings([
        {
          id: 'booking-expired',
          listing_id: LISTING_ID,
          status: 'EXPIRED',
          booking_status: 'EXPIRED',
          end_date: futureISTDate(20), // Future date, but expired!
        },
      ]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(false);
    });

    it('should return false when a booking is a stale PENDING_PAYMENT created over an hour ago', async () => {
      setMockBookings([
        {
          id: 'booking-stale-pending',
          listing_id: LISTING_ID,
          status: 'PENDING_PAYMENT',
          booking_status: 'PENDING_PAYMENT',
          created_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(), // 3 hours ago
          end_date: futureISTDate(15),
        },
      ]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(false);
    });

    it('should return true when a booking is a fresh PENDING_PAYMENT created 5 minutes ago with future end_date', async () => {
      setMockBookings([
        {
          id: 'booking-fresh-pending',
          listing_id: LISTING_ID,
          status: 'PENDING_PAYMENT',
          booking_status: 'PENDING_PAYMENT',
          created_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(), // 5 minutes ago
          end_date: futureISTDate(15),
        },
      ]);
      const hasFuture = await checkListingHasFutureBookings(LISTING_ID);
      expect(hasFuture).toBe(true);
    });
  });

  // ── 2. DELETE /api/owner/listings/[id] ────────────────────────────────────────
  describe('DELETE /api/owner/listings/[id]', () => {
    it('should reject unauthenticated requests with 401', async () => {
      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'DELETE',
      });

      const res = await deleteHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(401);
    });

    it('should reject requests from non-owners with 403', async () => {
      const token = generateTestJWT(
        { sub: OTHER_USER_ID, userType: 'RENTER', role: 'RENTER' },
        VALID_SECRET
      );

      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await deleteHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(403);
    });

    it('should block deletion with 409 when future bookings exist', async () => {
      setMockBookings([
        {
          id: 'b-active',
          listing_id: LISTING_ID,
          status: 'CONFIRMED',
          booking_status: 'CONFIRMED',
          end_date: futureISTDate(10),
        },
      ]);

      const token = generateTestJWT(
        { sub: OWNER_ID, userType: 'OWNER', role: 'OWNER' },
        VALID_SECRET
      );

      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await deleteHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.success).toBe(false);
      expect(data.code).toBe('LISTING_HAS_FUTURE_BOOKINGS');
      expect(data.message).toBe('This item has upcoming bookings. Turn off new bookings instead.');

      // Verify listing was NOT modified
      expect(mockListings[0].status).toBe('active');
    });

    it('should allow deletion and soft-delete listing when no future bookings exist', async () => {
      setMockBookings([]); // No bookings

      const token = generateTestJWT(
        { sub: OWNER_ID, userType: 'OWNER', role: 'OWNER' },
        VALID_SECRET
      );

      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await deleteHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);

      // Verify soft delete occurred
      expect(mockListings[0].status).toBe('deleted');
      expect(mockListings[0].is_bookable).toBe(false);
      expect(mockListings[0].deleted_at).toBeDefined();
    });

    it('should allow deletion by an ADMIN user even if not the owner', async () => {
      setMockBookings([]); // No bookings
      mockListings[0].status = 'active';
      setMockUsers([
        {
          id: OWNER_ID,
          email: 'owner@gorentls.com',
          user_type: 'OWNER',
          is_active: true,
        },
        {
          id: OTHER_USER_ID,
          email: 'admin@gorentls.com',
          user_type: 'ADMIN',
          is_active: true,
        },
      ]);

      const token = generateTestJWT(
        { sub: OTHER_USER_ID, userType: 'ADMIN', role: 'ADMIN' },
        VALID_SECRET
      );

      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await deleteHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(mockListings[0].status).toBe('deleted');
    });
  });

  // ── 3. PATCH /api/owner/listings/[id]/archive ─────────────────────────────────
  describe('PATCH /api/owner/listings/[id]/archive', () => {
    it('should archive an active listing and set is_bookable=false', async () => {
      const token = generateTestJWT(
        { sub: OWNER_ID, userType: 'OWNER', role: 'OWNER' },
        VALID_SECRET
      );

      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}/archive`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await archiveHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.status).toBe('archived');
      expect(data.is_bookable).toBe(false);

      expect(mockListings[0].status).toBe('archived');
      expect(mockListings[0].is_bookable).toBe(false);
      expect(mockListings[0].archived_at).toBeDefined();
    });
  });

  // ── 4. PATCH /api/owner/listings/[id]/restore ─────────────────────────────────
  describe('PATCH /api/owner/listings/[id]/restore', () => {
    it('should restore an archived listing and set is_bookable=true', async () => {
      mockListings[0].status = 'archived';
      mockListings[0].is_bookable = false;

      const token = generateTestJWT(
        { sub: OWNER_ID, userType: 'OWNER', role: 'OWNER' },
        VALID_SECRET
      );

      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}/restore`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await restoreHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.status).toBe('active');
      expect(data.is_bookable).toBe(true);

      expect(mockListings[0].status).toBe('active');
      expect(mockListings[0].is_bookable).toBe(true);
      expect(mockListings[0].archived_at).toBeNull();
    });

    it('should reject restore if listing is not archived', async () => {
      mockListings[0].status = 'active';

      const token = generateTestJWT(
        { sub: OWNER_ID, userType: 'OWNER', role: 'OWNER' },
        VALID_SECRET
      );

      const req = new NextRequest(`https://www.gorentls.com/api/owner/listings/${LISTING_ID}/restore`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await restoreHandler(req, { params: Promise.resolve({ id: LISTING_ID }) });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.success).toBe(false);
      expect(data.message).toBe('Only archived listings can be restored');
    });
  });

  // ── 5. Booking Guard on Archived / Offline Listings ──────────────────────────
  describe('Checkout & Booking Guardrails on Archived Items', () => {
    let origLaunchMode: string | undefined;

    beforeEach(() => {
      origLaunchMode = process.env.LAUNCH_MODE;
      vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');
    });

    afterEach(() => {
      if (origLaunchMode !== undefined) {
        vi.stubEnv('LAUNCH_MODE', origLaunchMode);
      } else {
        delete process.env.LAUNCH_MODE;
      }
    });

    it('should reject booking attempts on an archived listing', async () => {
      mockListings[0].status = 'archived';
      mockListings[0].is_bookable = false;

      const { createBookingAction } = await import('@/app/actions/bookings');
      const token = generateTestJWT(
        { sub: OTHER_USER_ID, userType: 'RENTER', role: 'RENTER' },
        VALID_SECRET
      );

      mockCookieStore.get.mockImplementation((key: string) => {
        if (key === 'gorentals_token' || key === 'token') return { value: token };
        return undefined;
      });

      const result = await createBookingAction({
        listingId: LISTING_ID,
        startDate: futureISTDate(20),
        endDate: futureISTDate(24),
        quoteId: '00000000-0000-0000-0000-000000000000',
      });

      expect(result).toHaveProperty('error');
      expect(result.error).toBe('This item is no longer available for new bookings.');
    });

    it('should reject rental price quotes with 409 for archived listings', async () => {
      mockListings[0].status = 'archived';
      mockListings[0].is_bookable = false;

      const token = generateTestJWT(
        { sub: OTHER_USER_ID, userType: 'RENTER', role: 'RENTER' },
        VALID_SECRET
      );

      const req = new NextRequest(
        `https://www.gorentls.com/api/payments/quote?listingId=${LISTING_ID}&startDate=${futureISTDate(20)}&endDate=${futureISTDate(24)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const res = await quoteHandler(req);
      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.message).toBe('This item is no longer available for new bookings.');
    });
  });

  // ── 6. GET /api/owner/listings Rich Inventory ─────────────────────────────────
  describe('GET /api/owner/listings', () => {
    it('should return enriched listings with has_future_bookings and exclude deleted', async () => {
      setMockListings([
        {
          id: LISTING_ID,
          owner_id: OWNER_ID,
          title: 'Sony Alpha Camera',
          status: 'active',
          is_bookable: true,
          is_published: true,
        },
        {
          id: 'deleted-listing-id',
          owner_id: OWNER_ID,
          title: 'Deleted Camera',
          status: 'deleted',
          is_bookable: false,
          is_published: false,
          deleted_at: '2026-09-01T00:00:00Z',
        },
      ]);

      setMockBookings([
        {
          id: 'b-future',
          listing_id: LISTING_ID,
          status: 'CONFIRMED',
          booking_status: 'CONFIRMED',
          start_date: '2099-09-20',
          end_date: '2099-09-25',
        },
      ]);

      const token = generateTestJWT(
        { sub: OWNER_ID, userType: 'OWNER', role: 'OWNER' },
        VALID_SECRET
      );

      const req = new NextRequest('https://www.gorentls.com/api/owner/listings', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });

      const res = await getOwnerListingsHandler(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.listings).toHaveLength(1);
      expect(data.listings[0].id).toBe(LISTING_ID);
      expect(data.listings[0].status).toBe('active');
      expect(data.listings[0].has_future_bookings).toBe(true);
      expect(data.listings[0].next_booking_date).toBe('2099-09-20');
    });
  });

  // ── 7. Listings Service Lifecycle Integrity ─────────────────────────────────
  describe('Listing Services Lifecycle Hardening', () => {
    it('publishListing should transition status to active and is_bookable to true', async () => {
      mockListings[0].status = 'draft';
      mockListings[0].is_published = false;
      mockListings[0].is_bookable = false;

      vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, opts: any) => {
        if (url.includes(`/api/owner/listings/${LISTING_ID}/publish`)) {
          mockListings[0].status = 'active';
          mockListings[0].is_published = true;
          mockListings[0].is_bookable = true;
          mockListings[0].archived_at = null;
          return {
            ok: true,
            json: async () => ({
              success: true,
              listing: mockListings[0],
            }),
          };
        }
        return { ok: false, json: async () => ({ success: false }) };
      }));

      try {
        const updated = await publishListing(LISTING_ID);
        expect(mockListings[0].status).toBe('active');
        expect(mockListings[0].is_published).toBe(true);
        expect(mockListings[0].is_bookable).toBe(true);
        expect(mockListings[0].archived_at).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('getListingsByOwner should exclude archived and deleted listings from public view', async () => {
      setMockListings([
        {
          id: 'l-live',
          owner_id: OWNER_ID,
          title: 'Live Camera',
          status: 'active',
          is_bookable: true,
          is_published: true,
        },
        {
          id: 'l-archived',
          owner_id: OWNER_ID,
          title: 'Archived Camera',
          status: 'archived',
          is_bookable: false,
          is_published: true,
        },
        {
          id: 'l-deleted',
          owner_id: OWNER_ID,
          title: 'Deleted Camera',
          status: 'deleted',
          is_bookable: false,
          is_published: false,
        },
      ]);

      const results = await getListingsByOwner(OWNER_ID);
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('l-live');
    });
  });
});
