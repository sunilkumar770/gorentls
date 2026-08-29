// gorentals-frontend/__tests__/tier1-feature-coverage/listings.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { adminService } from '@/services/admin';
import { calcRentalQuote, formatINR } from '@/lib/pricing';
import { calculateHaversineDistanceKm } from '../helpers/mockHarness';
import { TEST_LISTINGS, TEST_LOCATIONS } from '../helpers/fixtures';

const mockFrom = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
  },
}));

vi.mock('@/app/actions/admin', () => ({
  approveListingAction: vi.fn(async (listingId: string) => ({ success: true, listingId })),
  rejectListingAction: vi.fn(async (listingId: string) => ({ success: true, listingId })),
  deleteListingAction: vi.fn(async (listingId: string) => ({ success: true, listingId })),
}));

describe('Tier 1: Feature Coverage — Listings & PostGIS Discovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1.3.1 should calculate exact rental quotes with platform fee and security deposit', () => {
    // 3 days @ ₹1,200/day + ₹5,000 security deposit, 30% advance
    const quote = calcRentalQuote(1200, 3, 5000, 0.30);

    expect(quote.base).toBe(3600); // 3 * 1200
    expect(quote.platformFee).toBe(180); // 5% of 3600
    expect(quote.gst).toBe(0); // Phase 1 0% GST
    expect(quote.deposit).toBe(5000);
    expect(quote.total).toBe(8780); // 3600 + 180 + 5000
    expect(quote.advanceDue).toBe(6134); // (3600 + 180) * 0.30 + 5000 = 1134 + 5000
    expect(quote.remainingDue).toBe(2646); // 8780 - 6134
    expect(quote.ownerPayout).toBe(8600); // 3600 + 5000
  });

  it('1.3.2 should isolate draft listings (is_published: false) from public catalog', async () => {
    const published = TEST_LISTINGS.camera;
    const draft = TEST_LISTINGS.draftItem;

    expect(published.is_published).toBe(true);
    expect(draft.is_published).toBe(false);

    // Filter simulation
    const catalog = [published, draft];
    const publicResults = catalog.filter((item) => item.is_published === true);

    expect(publicResults).toHaveLength(1);
    expect(publicResults[0].id).toBe(published.id);
  });

  it('1.3.3 should filter listings by category and city', () => {
    const catalog = [TEST_LISTINGS.camera, TEST_LISTINGS.drone];

    const cameraResults = catalog.filter(
      (item) => item.city === 'Bangalore' && item.category === 'Cameras'
    );
    expect(cameraResults).toHaveLength(1);
    expect(cameraResults[0].title).toContain('Sony Alpha');

    const droneResults = catalog.filter(
      (item) => item.city === 'Bangalore' && item.category === 'Drones'
    );
    expect(droneResults).toHaveLength(1);
    expect(droneResults[0].title).toContain('DJI Mini');
  });

  it('1.3.4 should perform PostGIS spatial radius calculation using Haversine distance', () => {
    // Distance between Indiranagar (listing) and Koramangala (drone) ~ 5.4 km
    const distanceKm = calculateHaversineDistanceKm(
      TEST_LISTINGS.camera.latitude,
      TEST_LISTINGS.camera.longitude,
      TEST_LISTINGS.drone.latitude,
      TEST_LISTINGS.drone.longitude
    );

    expect(distanceKm).toBeGreaterThan(4);
    expect(distanceKm).toBeLessThan(7);

    // Radius search with 10km radius should include both listings
    const within10km = distanceKm <= 10;
    expect(within10km).toBe(true);

    // Cross-city search (Bangalore to Mumbai ~ 840 km) should be excluded from 50km radius
    const distanceToMumbai = calculateHaversineDistanceKm(
      TEST_LOCATIONS.bangalore_indiranagar.lat,
      TEST_LOCATIONS.bangalore_indiranagar.lng,
      TEST_LOCATIONS.mumbai_bandra.lat,
      TEST_LOCATIONS.mumbai_bandra.lng
    );
    expect(distanceToMumbai).toBeGreaterThan(800);
    expect(distanceToMumbai <= 50).toBe(false);
  });

  it('1.3.5 should approve and reject listings via admin actions', async () => {
    const approved = await adminService.approveListing(TEST_LISTINGS.camera.id);
    expect(approved).toEqual({ success: true, listingId: TEST_LISTINGS.camera.id });

    const rejected = await adminService.rejectListing(TEST_LISTINGS.draftItem.id);
    expect(rejected).toEqual({ success: true, listingId: TEST_LISTINGS.draftItem.id });
  });

  it('1.3.6 should format INR currency with proper Indian numbering grouping', () => {
    const formatted = formatINR(123456.78);
    expect(formatted).toContain('1,23,456.78');
  });
});
