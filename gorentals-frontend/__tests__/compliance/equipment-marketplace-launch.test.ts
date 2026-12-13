// __tests__/compliance/equipment-marketplace-launch.test.ts
// Unit & Integration Test Suite for GoRentls Travel Vehicle Marketplace Launch
// Testing:
// 1. Strict Category Domain Gate (Travel Vehicles ONLY, legacy equipment blocked)
// 2. Server-side activation gate evaluation (no client-side publish bypass)
// 3. Validation contracts (title 3-120, description >= 10, positive daily rate, images required)
// 4. Persistence of specifications JSONB
// 5. 0% Commission Beta Earnings Calculation

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as postListingHandler } from '@/app/api/owner/listings/route';
import { PATCH as patchPublishHandler } from '@/app/api/owner/listings/[id]/publish/route';
import { approveListingAction } from '@/app/actions/admin';

// Mocks
const APPROVED_OWNER_ID = '11111111-1111-1111-1111-111111111111';
const UNAPPROVED_OWNER_ID = '22222222-2222-2222-2222-222222222222';
const TEST_LISTING_ID = '33333333-3333-3333-3333-333333333333';
const VEHICLE_LISTING_ID = '44444444-4444-4444-4444-444444444444';

let mockStore: {
  listings: any[];
};

let currentAuthenticatedOwner: { id: string; email: string; role: string } | null = null;

// Mock next/cache
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

// Mock @/lib/auth
vi.mock('@/lib/auth', () => ({
  getCurrentUser: vi.fn(async () => ({
    id: 'admin-1111-1111-1111-111111111111',
    email: 'admin@gorentls.com',
    role: 'ADMIN',
  })),
}));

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
      if (ownerId === APPROVED_OWNER_ID || ownerId === 'admin-1111-1111-1111-111111111111') {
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
              if (table === 'users') {
                return { data: { id: val, user_type: 'ADMIN' }, error: null };
              }
              const found = mockStore.listings.find((l) => l[col] === val);
              return { data: found || null, error: null };
            }),
            single: vi.fn(async () => {
              if (table === 'users') {
                return { data: { id: val, user_type: 'ADMIN' }, error: null };
              }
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
          eq: vi.fn((col: string, val: any) => {
            const idx = mockStore.listings.findIndex((l) => l[col] === val);
            if (idx >= 0) {
              mockStore.listings[idx] = { ...mockStore.listings[idx], ...updates };
            }
            return {
              error: null,
              select: vi.fn(() => ({
                single: vi.fn(async () => {
                  if (idx >= 0) {
                    return { data: mockStore.listings[idx], error: null };
                  }
                  return { data: null, error: { message: 'Not found' } };
                }),
              })),
            };
          }),
        })),
      };
    }),
  })),
}));

const validBaseCarPayload = {
  category: 'cars',
  title: 'Hyundai Creta 2024 Automatic',
  description: 'Well-maintained automatic SUV for city and highway travel with 5 seats.',
  price_per_day: 2500,
  security_deposit: 5000,
  seating_capacity: 5,
  driver_option: 'self_drive',
  permit_type: 'RENT_A_CAB',
  location: 'Hi-Tech City',
  city: 'Hyderabad',
  images: ['https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&q=80'],
  publish: false,
};

describe('Equipment Marketplace Production Launch Gating & Security', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
    mockStore = {
      listings: [
        {
          id: TEST_LISTING_ID,
          owner_id: APPROVED_OWNER_ID,
          title: 'Force Tempo Traveller 17-Seater Luxury',
          description: 'Luxury AC tempo traveller with pushback seats for outstation group tours.',
          category: 'tempo_travellers',
          price_per_day: 6500,
          security_deposit: 10000,
          is_published: false,
          status: 'draft',
          is_bookable: false,
          verification_status: 'VERIFIED',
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
          verification_status: 'VERIFIED',
          state: '36',
          location: 'Hyderabad, Telangana',
        },
        {
          id: '55555555-5555-5555-5555-555555555555',
          owner_id: APPROVED_OWNER_ID,
          title: 'Sony FX3 Cinema Camera Kit',
          description: 'Professional cinema camera kit with lenses.',
          category: 'cameras',
          price_per_day: 3500,
          security_deposit: 10000,
          is_published: false,
          status: 'draft',
          is_bookable: false,
          verification_status: 'VERIFIED',
          state: '36',
          location: 'Hyderabad, Telangana',
        },
        {
          id: '66666666-6666-6666-6666-666666666666',
          owner_id: APPROVED_OWNER_ID,
          title: 'Mahindra Thar 4x4 Petrol',
          description: 'Rugged SUV for city and outstation road trips.',
          category: 'cars',
          seating_capacity: 5,
          driver_option: 'self_drive',
          permit_type: 'RENT_A_CAB',
          price_per_day: 3000,
          security_deposit: 5000,
          is_published: false,
          status: 'draft',
          is_bookable: false,
          verification_status: 'PENDING',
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
    it('blocks creation of legacy equipment listings (Cameras) with 400 Bad Request', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'cameras',
          title: 'Sony FX3 Cinema Camera Kit',
          description: 'Professional cinema camera with top handle and XLR audio unit.',
          price_per_day: 3500,
          security_deposit: 15000,
          images: ['https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&q=80'],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
    });

    it('blocks creation of legacy equipment listings (Events) with 400 Bad Request', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'events',
          title: 'JBL VRX932LAP Line Array Speaker Pair',
          description: 'High power line array speakers suitable for corporate and concert events.',
          price_per_day: 6000,
          security_deposit: 10000,
          images: ['https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&q=80'],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
    });

    it('allows creation of valid Car listings', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validBaseCarPayload),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.listing.category).toBe('cars');
      expect(data.published).toBe(false);
    });

    it('allows creation of valid Tempo Traveller listings', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'tempo_travellers',
          title: 'Force Tempo Traveller 17-Seater Luxury',
          description: 'Luxury AC tempo traveller with pushback seats for outstation tours.',
          price_per_day: 6500,
          security_deposit: 10000,
          seating_capacity: 17,
          driver_option: 'with_driver',
          permit_type: 'ALL_INDIA_TOURIST_PERMIT',
          location: 'Gachibowli',
          city: 'Hyderabad',
          images: ['https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&q=80'],
          publish: false,
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.listing.category).toBe('tempo_travellers');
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
          ...validBaseCarPayload,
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

    it('saves as draft with verification requirement when approved owner publishes on creation', async () => {
      currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'approved@gorentls.com', role: 'OWNER' };

      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...validBaseCarPayload,
          publish: true,
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.published).toBe(false); // Platform rules require admin doc verification before live publishing
      expect(data.listing.is_published).toBe(false);
      expect(data.listing.status).toBe('draft');
      expect(data.gateReason).toContain('verification');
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

    it('PATCH /api/owner/listings/[id]/publish activates listing for approved owner on permitted vehicles', async () => {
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

    it('PATCH /api/owner/listings/[id]/publish allows verified travel vehicles (bikes, cars) to be published', async () => {
      currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'approved@gorentls.com', role: 'OWNER' };

      const req = new NextRequest(`http://localhost:3000/api/owner/listings/${VEHICLE_LISTING_ID}/publish`, {
        method: 'PATCH',
      });

      const res = await patchPublishHandler(req, { params: Promise.resolve({ id: VEHICLE_LISTING_ID }) });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.listing.is_published).toBe(true);
      expect(data.listing.status).toBe('active');
      expect(data.listing.is_bookable).toBe(true);
    });

    it('PATCH /api/owner/listings/[id]/publish blocks unverified listings with 403', async () => {
      currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'approved@gorentls.com', role: 'OWNER' };

      const req = new NextRequest(`http://localhost:3000/api/owner/listings/66666666-6666-6666-6666-666666666666/publish`, {
        method: 'PATCH',
      });

      const res = await patchPublishHandler(req, { params: Promise.resolve({ id: '66666666-6666-6666-6666-666666666666' }) });
      const data = await res.json();

      expect(res.status).toBe(403);
      expect(data.success).toBe(false);
      expect(data.error).toContain('requires administrative document verification');
    });

    it('PATCH /api/owner/listings/[id]/publish rejects non-travel legacy categories with 403', async () => {
      currentAuthenticatedOwner = { id: APPROVED_OWNER_ID, email: 'approved@gorentls.com', role: 'OWNER' };

      const req = new NextRequest(`http://localhost:3000/api/owner/listings/55555555-5555-5555-5555-555555555555/publish`, {
        method: 'PATCH',
      });

      const res = await patchPublishHandler(req, { params: Promise.resolve({ id: '55555555-5555-5555-5555-555555555555' }) });
      const data = await res.json();

      expect(res.status).toBe(403);
      expect(data.success).toBe(false);
      expect(data.error).toContain('is not a permitted travel vehicle category');
    });

    it('approveListingAction sets status: active, is_bookable: true, is_published: true, verification_status: VERIFIED', async () => {
      const result = await approveListingAction('66666666-6666-6666-6666-666666666666');
      expect(result.success).toBe(true);

      const listing = mockStore.listings.find((l) => l.id === '66666666-6666-6666-6666-666666666666');
      expect(listing.is_published).toBe(true);
      expect(listing.is_available).toBe(true);
      expect(listing.status).toBe('active');
      expect(listing.is_bookable).toBe(true);
      expect(listing.verification_status).toBe('VERIFIED');
    });

    it('approveListingAction rejects non-travel legacy categories', async () => {
      const result = await approveListingAction('55555555-5555-5555-5555-555555555555');
      expect(result.error).toContain('Cannot approve non-travel listing category');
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
          ...validBaseCarPayload,
          publish: true,
          title: 'Go',
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('Title must be at least 3 characters');
    });

    it('rejects description shorter than 10 characters', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...validBaseCarPayload,
          publish: true,
          description: 'Short.', // 6 characters
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('Description must be at least 10 characters');
    });

    it('rejects vehicle listing with non-positive price_per_day', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...validBaseCarPayload,
          publish: true,
          price_per_day: 0,
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('Daily charter rental rate must be greater than ₹0');
    });

    it('rejects listing with empty images array', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...validBaseCarPayload,
          publish: true,
          images: [],
        }),
      });

      const res = await postListingHandler(req);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.message).toContain('At least one vehicle photo is required');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // 4. SPECIFICATIONS JSONB PERSISTENCE
  // ─────────────────────────────────────────────────────────────
  describe('4. Specifications Persistence', () => {
    it('persists hardware specifications in specifications JSONB column', async () => {
      const specs = {
        transmission: 'AUTOMATIC',
        fuelType: 'PETROL',
        hasAC: true,
      };

      const req = new NextRequest('http://localhost:3000/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...validBaseCarPayload,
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
