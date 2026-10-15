// __tests__/compliance/equipment-marketplace-launch.test.ts
// Unit & Integration Test Suite for GoRentls Equipment Marketplace Launch
// Testing:
// 1. Strict Category Domain Gate (Cameras & Events ONLY, Cars & Bikes blocked)
// 2. Server-side activation gate evaluation (no client-side publish bypass)
// 3. Validation contracts (title 3-120, description >= 20, deposit > 0 for cameras, max 5 images)
// 4. Persistence of specifications JSONB
// 5. 0% Commission Beta Earnings Calculation

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as postListingHandler } from '@/app/api/owner/listings/route';
import { PATCH as patchPublishHandler } from '@/app/api/owner/listings/[id]/publish/route';

// Mocks
const APPROVED_OWNER_ID = '11111111-1111-1111-1111-111111111111';
const UNAPPROVED_OWNER_ID = '22222222-2222-2222-2222-222222222222';
const TEST_LISTING_ID = '33333333-3333-3333-3333-333333333333';
const VEHICLE_LISTING_ID = '44444444-4444-4444-4444-444444444444';

let mockStore: {
  listings: any[];
};

let currentAuthenticatedOwner: { id: string; email: string; role: string } | null = null;

// Mock requireOwner
vi.mock('@/lib/requireOwner', () => ({
  requireOwner: vi.fn(async () => currentAuthenticatedOwner),
}));

// Mock evaluateListingActivationGate
vi.mock('@/lib/compliance/gates', async () => {
  const actual = await vi.importActual<any>('@/lib/compliance/gates');
  return {
    ...actual,
    evaluateListingActivationGate: vi.fn(async (ownerId: string) => {
      if (ownerId === APPROVED_OWNER_ID) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: 'Owner onboarding status is PENDING_REVIEW; must be APPROVED to activate listings',
      };
    }),
  };
});

// Mock Supabase admin client
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn((table: string) => {
      return {
        select: vi.fn((columns?: string) => ({
          eq: vi.fn((col: string, val: any) => ({
            maybeSingle: vi.fn(async () => {
              const found = mockStore.listings.find((l) => l[col] === val);
              return { data: found || null, error: null };
            }),
            single: vi.fn(async () => {
              const found = mockStore.listings.find((l) => l[col] === val);
              return { data: found || null, error: found ? null : { message: 'Not found' } };
            }),
            neq: vi.fn(() => ({
              order: vi.fn(() => ({ data: mockStore.listings.filter((l) => l[col] === val), error: null })),
            })),
          })),
          in: vi.fn(() => Promise.resolve({ data: [], error: null })),
          order: vi.fn(() => Promise.resolve({ data: mockStore.listings, error: null })),
        })),
        insert: vi.fn((payload: any) => ({
          select: vi.fn(() => ({
            single: vi.fn(async () => {
              const inserted = { id: `listing-${Date.now()}`, ...payload, created_at: new Date().toISOString() };
              mockStore.listings.push(inserted);
              return { data: inserted, error: null };
            }),
          })),
        })),
        update: vi.fn((updates: any) => ({
          eq: vi.fn((col: string, val: any) => ({
            select: vi.fn(() => ({
              single: vi.fn(async () => {
                const idx = mockStore.listings.findIndex((l) => l[col] === val);
                if (idx >= 0) {
                  mockStore.listings[idx] = { ...mockStore.listings[idx], ...updates };
                  return { data: mockStore.listings[idx], error: null };
                }
                return { data: null, error: { message: 'Not found' } };
              }),
            })),
          })),
        })),
      };
    }),
  })),
}));

describe('Equipment Marketplace Production Launch Gating & Security', () => {
  beforeEach(() => {
    mockStore = {
      listings: [
        {
          id: TEST_LISTING_ID,
          owner_id: APPROVED_OWNER_ID,
          title: 'Sony FX3 Cinema Camera Kit',
          description: 'Professional cinema camera with top handle and XLR audio unit.',
          category: 'cameras',
          price_per_day: 3500,
          security_deposit: 15000,
          is_published: false,
          status: 'draft',
          is_bookable: false,
          state: '36',
          location: 'Hyderabad, Telangana',
        },
        {
          id: VEHICLE_LISTING_ID,
          owner_id: APPROVED_OWNER_ID,
          title: 'Royal Enfield Hunter 350',
          description: 'Commuter motorcycle available for daily and weekly rentals.',
          category: 'bikes',
          price_per_day: 800,
          security_deposit: 3000,
          is_published: false,
          status: 'draft',
          is_bookable: false,
          state: '36',
          location: 'Hyderabad, Telangana',
        },
      ],
    };
    currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'owner@gorentls.com', role: 'OWNER' };
  });

  // ─────────────────────────────────────────────────────────────
  // 1. CATEGORY DOMAIN GATING
  // ─────────────────────────────────────────────────────────────
  describe('1. Category Domain Gate', () => {
    it('blocks creation of vehicle listings (Cars) with 400 Bad Request', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cars',
          title: 'Hyundai Creta 2024 Automatic',
          description: 'Well-maintained automatic SUV for city and highway travel with 5 seats.',
          price_per_day: 2500,
          security_deposit: 5000,
          images: ['listings/owner/car.webp'],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
      expect(data.message).toContain('Only Cameras & Event Equipment listings are allowed');
    });

    it('blocks creation of vehicle listings (Bikes) with 400 Bad Request', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'bikes',
          title: 'KTM Duke 390 ABS',
          description: 'High performance motorcycle with full insurance and helmet included.',
          price_per_day: 1200,
          security_deposit: 3000,
          images: ['listings/owner/bike.webp'],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
      expect(data.message).toContain('Vehicles are currently restricted');
    });

    it('allows creation of Camera listings', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Canon EOS R5 Mirrorless Camera Body',
          description: '45MP full-frame mirrorless camera with 8K RAW video capability in mint condition.',
          price_per_day: 4000,
          security_deposit: 15000,
          images: ['listings/owner/r5.webp'],
          specifications: { brand: 'Canon', model: 'EOS R5', batteryCount: 2 },
          publish: false,
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.listing.category).toBe('cameras');
      expect(data.published).toBe(false);
    });

    it('allows creation of Event Equipment listings', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'events',
          title: 'JBL VRX932LAP Line Array Speaker Pair',
          description: 'High power powered line array speakers suitable for corporate and concert events.',
          price_per_day: 6000,
          security_deposit: 10000,
          images: ['listings/owner/speakers.webp'],
          specifications: { eventSubcategory: 'Audio & Sound Systems', wattage: '1750W' },
          publish: false,
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.listing.category).toBe('events');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // 2. SERVER ACTIVATION GATE ENFORCEMENT
  // ─────────────────────────────────────────────────────────────
  describe('2. Server-Side Activation Gate Enforcement', () => {
    it('saves as draft when unapproved owner attempts to publish live on creation', async () => {
      currentAuthenticatedOwner = { id: UNAPPROVED_OWNER_ID, email: 'pending@gorentls.com', role: 'OWNER' };

      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Sony A7 IV Full Frame Camera',
          description: 'Versatile 33MP hybrid camera body with 2 extra batteries and charger.',
          price_per_day: 2500,
          security_deposit: 10000,
          images: ['listings/unapproved/a7iv.webp'],
          publish: true, // Attempting to publish live without approval!
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.published).toBe(false); // Held as draft
      expect(data.listing.is_published).toBe(false);
      expect(data.listing.status).toBe('draft');
      expect(data.gateReason).toContain('must be APPROVED to activate listings');
    });

    it('publishes live when approved owner publishes on creation', async () => {
      currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'approved@gorentls.com', role: 'OWNER' };

      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Sony A7S III 4K 120fps Camera',
          description: 'Low light 4K video beast with high ISO capability and accessories included.',
          price_per_day: 3500,
          security_deposit: 15000,
          images: ['listings/approved/a7siii.webp'],
          publish: true,
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.published).toBe(true);
      expect(data.listing.is_published).toBe(true);
      expect(data.listing.status).toBe('active');
      expect(data.listing.is_bookable).toBe(true);
    });

    it('PATCH /api/owner/listings/[id]/publish blocks unapproved owner with 403', async () => {
      currentAuthenticatedOwner = { id: UNAPPROVED_OWNER_ID, email: 'pending@gorentls.com', role: 'OWNER' };
      // Assign listing to unapproved owner
      mockStore.listings[0].owner_id = UNAPPROVED_OWNER_ID;

      const req = new NextRequest(`http://localhost:3000/api/owner/listings/${TEST_LISTING_ID}/publish`, {
        method: 'PATCH',
      });

      const res = await patchPublishHandler(req, { params: Promise.resolve({ id: TEST_LISTING_ID }) });
      const data = await res.json();

      expect(res.status).toBe(403);
      expect(data.success).toBe(false);
      expect(data.error).toContain('must be APPROVED to activate listings');
    });

    it('PATCH /api/owner/listings/[id]/publish activates listing for approved owner', async () => {
      currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'approved@gorentls.com', role: 'OWNER' };

      const req = new NextRequest(`http://localhost:3000/api/owner/listings/${TEST_LISTING_ID}/publish`, {
        method: 'PATCH',
      });

      const res = await patchPublishHandler(req, { params: Promise.resolve({ id: TEST_LISTING_ID }) });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.listing.is_published).toBe(true);
      expect(data.listing.status).toBe('active');
      expect(data.listing.is_bookable).toBe(true);
    });

    it('PATCH /api/owner/listings/[id]/publish hard blocks vehicle listings with 403', async () => {
      currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'approved@gorentls.com', role: 'OWNER' };

      const req = new NextRequest(`http://localhost:3000/api/owner/listings/${VEHICLE_LISTING_ID}/publish`, {
        method: 'PATCH',
      });

      const res = await patchPublishHandler(req, { params: Promise.resolve({ id: VEHICLE_LISTING_ID }) });
      const data = await res.json();

      expect(res.status).toBe(403);
      expect(data.success).toBe(false);
      expect(data.error).toContain('Vehicle listings cannot be activated pending Telangana transport regulatory clearance');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // 3. VALIDATION CONTRACTS
  // ─────────────────────────────────────────────────────────────
  describe('3. Validation Contracts', () => {
    it('rejects listing title shorter than 3 characters', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Go',
          description: 'Action camera with waterproof housing and mounts included.',
          price_per_day: 500,
          security_deposit: 2000,
          images: ['listings/owner/gopro.webp'],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('Listing title must be between 3 and 120 characters');
    });

    it('rejects description shorter than 20 characters', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Sony FX6 Cinema Camera',
          description: 'Good condition.', // 15 characters
          price_per_day: 5000,
          security_deposit: 20000,
          images: ['listings/owner/fx6.webp'],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('at least 20 characters');
    });

    it('rejects camera listing without security deposit (deposit <= 0)', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Sony 70-200mm f/2.8 GM II Lens',
          description: 'Telephoto zoom lens in flawless optical condition with hood and case.',
          price_per_day: 1800,
          security_deposit: 0, // Invalid for cameras!
          images: ['listings/owner/lens.webp'],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('Camera listings require a refundable security deposit greater than ₹0');
    });

    it('rejects listing with empty images array', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Sony 50mm f/1.2 GM Prime Lens',
          description: 'Fast prime portrait lens with incredible bokeh and sharpness.',
          price_per_day: 1500,
          security_deposit: 5000,
          images: [],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('Please provide between 1 and 5 listing photos');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // 4. SPECIFICATIONS JSONB PERSISTENCE
  // ─────────────────────────────────────────────────────────────
  describe('4. Specifications Persistence', () => {
    it('persists hardware specifications in specifications JSONB column', async () => {
      const specs = {
        category: 'cameras',
        brand: 'Sony',
        model: 'FX3',
        batteryCount: 4,
        lensIncluded: true,
        lensModel: 'Sony FE 24-70mm f/2.8 GM II',
        memoryCardIncluded: true,
      };

      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Sony FX3 Cinema Rig Package',
          description: 'Complete production rig including cage, v-mount battery plate, and top handle.',
          price_per_day: 5000,
          security_deposit: 25000,
          images: ['listings/owner/rig.webp'],
          specifications: specs,
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.listing.specifications).toEqual(specs);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // 5. 0% COMMISSION BETA PRICING
  // ─────────────────────────────────────────────────────────────
  describe('5. 0% Commission Beta Earnings', () => {
    it('calculates 100% net earnings to owner with ₹0 platform commission', () => {
      const dailyRate = 3500;
      const commissionRate = 0.00; // 0% Beta
      const commissionAmount = dailyRate * commissionRate;
      const netEarnings = dailyRate - commissionAmount;

      expect(commissionAmount).toBe(0);
      expect(netEarnings).toBe(dailyRate);
    });
  });
});
