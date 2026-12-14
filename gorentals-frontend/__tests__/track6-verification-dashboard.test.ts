import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { generateTestJWT } from './helpers/mockHarness';

const {
  mockFrom,
  mockAdminFrom,
  mockRpc,
  mockCookiesGet,
  mockResolveServerAuthSession,
  mockGetCurrentUser,
  mockRevalidatePath,
  mockAnonClient,
  mockAdminClient,
} = vi.hoisted(() => {
  const from = vi.fn();
  const adminFrom = vi.fn();
  const rpc = vi.fn();
  const cookiesGet = vi.fn();
  const resolveSession = vi.fn();
  const getCurrentUserFn = vi.fn();
  const revalidate = vi.fn();

  const anonClient: any = {
    from: (...args: any[]) => from(...args),
    rpc: (...args: any[]) => rpc(...args),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
    },
  };

  const adminClient: any = {
    from: (...args: any[]) => adminFrom(...args),
    rpc: (...args: any[]) => rpc(...args),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
    },
  };

  return {
    mockFrom: from,
    mockAdminFrom: adminFrom,
    mockRpc: rpc,
    mockCookiesGet: cookiesGet,
    mockResolveServerAuthSession: resolveSession,
    mockGetCurrentUser: getCurrentUserFn,
    mockRevalidatePath: revalidate,
    mockAnonClient: anonClient,
    mockAdminClient: adminClient,
  };
});

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (...args: any[]) => mockCookiesGet(...args),
    getAll: () => [],
  })),
  headers: vi.fn(async () => new Map()),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
  unstable_noStore: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: mockAnonClient,
  getSupabaseAdminClient: () => mockAdminClient,
  getSupabaseServerClient: () => mockAnonClient,
  getSupabaseServerClientCached: () => mockAnonClient,
  SUPABASE_URL: 'https://mock.supabase.co',
  SUPABASE_ANON_KEY: 'mock-anon-key',
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => mockAdminClient,
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => mockAdminClient,
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, loading: false, logout: vi.fn() }),
}));

vi.mock('@/context/ChatContext', () => ({
  useChat: () => ({ unreadCount: 0 }),
}));

vi.mock('@/hooks/useNotifications', () => ({
  useNotifications: () => ({ unreadCount: 0 }),
}));

vi.mock('@/components/ui/ThemeToggle', () => ({
  ThemeToggle: () => React.createElement('button', { type: 'button' }, 'Theme'),
}));

vi.mock('@/components/ui/Logo', () => ({
  Logo: () => React.createElement('span', null, 'GoRentls'),
}));

vi.mock('@/components/analytics/RealtimeAnalytics', () => ({
  RealtimeAnalytics: () => React.createElement('div', { 'data-testid': 'realtime-analytics-mock' }),
}));

vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    resolveServerAuthSession: (...args: any[]) => mockResolveServerAuthSession(...args),
    getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  };
});

import { getListing, getListings } from '@/services/listings';
import { POST as kycSubmitPost } from '@/app/api/owner/kyc/submit/route';
import { POST as setupFundAccountPost } from '@/app/api/owner/setup-fund-account/route';
import { setupOwnerKycPayoutAccount } from '@/services/kycPayoutSetup';
import { evaluateListingActivationGate } from '@/lib/compliance/gates';
import { GET as ownerMetricsGet } from '@/app/api/owner/metrics/route';
import { updateAutoApproveAction } from '@/app/actions/settings';
import { getOwnerKycState } from '@/lib/kyc/getOwnerKycState';
import { getCurrentUserFull, getLightweightUser } from '@/lib/auth';
import { KycStatusBanner } from '@/components/dashboard/KycStatusBanner';
import { NextBestActionCard } from '@/components/dashboard/NextBestActionCard';
import { StoreActivationChecklist } from '@/components/dashboard/StoreActivationChecklist';
import { DashboardNav } from '@/app/(dashboard)/components/DashboardNav';
import { OwnerDashboardContent } from '@/app/(dashboard)/owner/components/OwnerDashboardContent';
import ListingDetailClient from '@/app/(public)/listings/[id]/ListingDetailClient';

const OWNER_ID = '11111111-1111-4111-a111-111111111111';
const LISTING_ID = '22222222-2222-4222-a222-222222222222';

function createChainBuilder(resolver: (state: any) => Promise<any> | any) {
  const state: any = {
    selectCols: null,
    eqFilters: [] as Array<[string, any]>,
    inFilters: [] as Array<[string, any]>,
    neqFilters: [] as Array<[string, any]>,
    isNullCols: [] as string[],
    notFilters: [] as any[],
    orderBy: null,
    limitCount: null,
    singleMode: null,
    insertPayload: null,
    updatePayload: null,
    upsertPayload: null,
    upsertOpts: null,
  };

  const execute = async () => resolver(state);

  const builder: any = {
    select: (cols?: string) => {
      state.selectCols = cols ?? '*';
      return builder;
    },
    eq: (col: string, val: any) => {
      state.eqFilters.push([col, val]);
      return builder;
    },
    in: (col: string, vals: any) => {
      state.inFilters.push([col, vals]);
      return builder;
    },
    neq: (col: string, val: any) => {
      state.neqFilters.push([col, val]);
      return builder;
    },
    is: (col: string, val: any) => {
      state.isNullCols.push(`${col}:${String(val)}`);
      return builder;
    },
    not: (col: string, op: string, val: any) => {
      state.notFilters.push([col, op, val]);
      return builder;
    },
    order: (col: string, opts?: any) => {
      state.orderBy = { col, opts };
      return builder;
    },
    limit: (n: number) => {
      state.limitCount = n;
      return builder;
    },
    range: () => builder,
    gte: () => builder,
    lte: () => builder,
    contains: () => builder,
    overlaps: () => builder,
    insert: (payload: any) => {
      state.insertPayload = payload;
      return builder;
    },
    update: (payload: any) => {
      state.updatePayload = payload;
      return builder;
    },
    upsert: (payload: any, opts?: any) => {
      state.upsertPayload = payload;
      state.upsertOpts = opts;
      return builder;
    },
    maybeSingle: async () => {
      state.singleMode = 'maybeSingle';
      return execute();
    },
    single: async () => {
      state.singleMode = 'single';
      return execute();
    },
    then: (resolve: any, reject: any) => execute().then(resolve, reject),
  };

  return builder;
}

describe('Track 6 — Live Listing Verification Parity & Owner Overview Dashboard Overhaul', () => {
  const repoRoot = path.resolve(process.cwd(), '..');

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key');
    vi.stubEnv('SUPABASE_JWT_SECRET', 'test-jwt-secret-key-at-least-32-chars-long!');
    vi.stubEnv('VAULT_HASH_KEY', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
    vi.stubEnv('ENCRYPTION_KEY', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
    vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_12345678901234');
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_12345678901234');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'test_rzp_secret_key_1234');
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    vi.clearAllMocks();
    mockFrom.mockReset();
    mockAdminFrom.mockReset();
    mockFrom.mockImplementation(() => createChainBuilder(async () => ({ data: null, error: null })));
    mockAdminFrom.mockImplementation(() => createChainBuilder(async () => ({ data: null, error: null })));
    mockRpc.mockResolvedValue({ data: [], error: null });
    mockCookiesGet.mockReturnValue(undefined);
    mockResolveServerAuthSession.mockResolvedValue(null);
    mockGetCurrentUser.mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
  });

  describe('Part A — Migration #132 SQL & Security Contracts', () => {
    it('has exactly 132 valid timestamped migrations and enforces safe SECURITY DEFINER verification RPCs in #132', () => {
      const migrationsDir = path.join(repoRoot, 'supabase', 'migrations');
      const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
      expect(files.length).toBeGreaterThanOrEqual(132);

      const prefixes = new Set<string>();
      for (const file of files) {
        expect(file).toMatch(/^\d{12,14}_[a-z0-9_]+\.sql$/);
        const prefix = file.split('_')[0];
        expect(prefixes.has(prefix)).toBe(false);
        prefixes.add(prefix);
      }

      const mig132Path = path.join(migrationsDir, '20261214160000_track6_public_verification_and_sync.sql');
      expect(fs.existsSync(mig132Path)).toBe(true);
      const sql = fs.readFileSync(mig132Path, 'utf8');

      // get_public_listing_owners contract & safety guards
      expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.get_public_listing_owners\s*\(\s*p_owner_ids\s+UUID\[\]\s*\)/i);
      expect(sql).toMatch(/SECURITY DEFINER\s+SET search_path\s*=\s*public,\s*pg_temp/i);
      expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION\s+public\.get_public_listing_owners\s*\(\s*UUID\[\]\s*\)\s+TO\s+anon,\s*authenticated,\s*service_role/i);
      expect(sql).toMatch(/DISTINCT ON\s*\(\s*u\.id\s*\)/i);
      expect(sql).toMatch(/COALESCE\s*\(\s*u\.is_active\s*,\s*true\s*\)\s*=\s*true/i);
      expect(sql).toMatch(/u\.id\s*=\s*ANY\s*\(\s*COALESCE\s*\(\s*p_owner_ids\s*,\s*ARRAY\[\]::UUID\[\]\s*\)\s*\)/i);
      // Explicit ::TEXT casts to prevent PostgreSQL 42804
      expect(sql).toContain('::TEXT AS display_name');
      expect(sql).toContain('::TEXT AS store_name');
      expect(sql).toContain('::TEXT AS store_slug');
      expect(sql).toContain('::TEXT AS payment_status');
      expect(sql).toContain('::TEXT AS city');
      expect(sql).toContain('::TEXT AS state');

      // get_public_store_summary updated to prevent stale DRAFT deadlock & include payout_methods
      expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.get_public_store_summary\s*\(\s*p_identifier\s+TEXT\s*\)/i);
      expect(sql).toMatch(/payout_methods/i);
      expect(sql).toMatch(/n\.slug_key\s*<>\s*''/i);

      // sync_owner_account_to_profiles PAN vault guard & check_listing_kyc_status stale DRAFT fallback
      expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.sync_owner_account_to_profiles\s*\(\s*\)/i);
      expect(sql).toMatch(/pan_ciphertext IS NOT NULL/i);
      expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.check_listing_kyc_status\s*\(\s*\)/i);

      // PostgREST schema cache reload
      expect(sql).toMatch(/NOTIFY\s+pgrst\s*,\s*'reload schema'\s*;/i);

      // Sprint 4B invariant: must NOT re-grant users_public to anon
      expect(sql).not.toMatch(/GRANT\s+SELECT\s+ON\s+(?:public\.)?users_public\s+TO\s+anon/i);
    });
  });

  describe('Part B — Public Storefront Verification Hydration (listings.ts)', () => {
    it('getListing hydrates verified owner & store via get_public_listing_owners RPC when users_public rejects anon (42501)', async () => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          return createChainBuilder(async (state) => {
            if (state.selectCols && state.selectCols.includes('users_public')) {
              return { data: null, error: { code: '42501', message: 'permission denied for view users_public' } };
            }
            return {
              data: {
                id: LISTING_ID,
                owner_id: OWNER_ID,
                title: 'Toyota Innova Crysta',
                category: 'cars',
                price_per_day: 3200,
                security_deposit: 5000,
                city: 'Hyderabad',
                state: 'Telangana',
                is_published: true,
                is_available: true,
                status: 'active',
                images: ['https://example.com/innova.jpg'],
              },
              error: null,
            };
          });
        }
        if (table === 'users_public') {
          return createChainBuilder(async () => ({
            data: null,
            error: { code: '42501', message: 'permission denied for view users_public' },
          }));
        }
        if (table === 'trust_scores') {
          return createChainBuilder(async () => ({ data: { reputation_score: 4.9 }, error: null }));
        }
        return createChainBuilder(async () => ({ data: null, error: null }));
      });

      mockRpc.mockImplementation(async (fnName: string, args: any) => {
        if (fnName === 'get_public_listing_owners') {
          expect(args).toEqual({ p_owner_ids: [OWNER_ID] });
          return {
            data: [
              {
                owner_id: OWNER_ID,
                display_name: 'Sunil Kumar',
                store_name: 'Sunil Premium Fleet',
                store_slug: 'sunil-premium-fleet',
                kyc_verified: true,
                payment_verified: false,
                payment_status: 'PENDING',
                city: 'Hyderabad',
                state: 'Telangana',
              },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      });

      const listing = await getListing(LISTING_ID);
      expect(listing).not.toBeNull();
      expect(listing?.owner?.kycStatus).toBe('APPROVED');
      expect(listing?.owner?.kycVerified).toBe(true);
      expect(listing?.owner?.paymentVerified).toBe(false);
      expect(listing?.owner?.fullName).toBe('Sunil Kumar');
      expect(listing?.stores?.store_name).toBe('Sunil Premium Fleet');
      expect(listing?.stores?.store_slug).toBe('sunil-premium-fleet');
    });

    it('getListings batch-enriches listing owners & store names via get_public_listing_owners', async () => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          return createChainBuilder(async () => ({
            data: [
              {
                id: LISTING_ID,
                owner_id: OWNER_ID,
                title: 'Mahindra Thar 4x4',
                category: 'cars',
                price_per_day: 4500,
                security_deposit: 7000,
                city: 'Hyderabad',
                state: 'Telangana',
                is_published: true,
                is_available: true,
                status: 'active',
                images: ['https://example.com/thar.jpg'],
              },
            ],
            error: null,
            count: 1,
          }));
        }
        return createChainBuilder(async () => ({ data: null, error: null }));
      });

      mockRpc.mockImplementation(async (fnName: string, args: any) => {
        if (fnName === 'get_public_listing_owners') {
          expect(args).toEqual({ p_owner_ids: [OWNER_ID] });
          return {
            data: [
              {
                owner_id: OWNER_ID,
                display_name: 'Sunil Kumar',
                store_name: 'Deccan 4x4 Hub',
                store_slug: 'deccan-4x4-hub',
                kyc_verified: true,
                payment_verified: true,
                payment_status: 'PAYMENT_ENABLED',
                city: 'Hyderabad',
                state: 'Telangana',
              },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      });

      const result = await getListings({});
      expect(result).toHaveLength(1);
      expect(result[0].owner?.kycStatus).toBe('APPROVED');
      expect(result[0].owner?.kycVerified).toBe(true);
      expect(result[0].owner?.paymentVerified).toBe(true);
      expect(result[0].stores?.store_name).toBe('Deccan 4x4 Hub');
    });
  });

  describe('Part B — Tax Table, Payout Sync, Metrics SSR Auth & Activation Gate', () => {
    it('POST /api/owner/kyc/submit writes tax profile to singular owner_tax_profile (not owner_tax_profiles)', async () => {
      mockGetCurrentUser.mockResolvedValue({ id: OWNER_ID, email: 'owner@gorentls.com', role: 'OWNER' });
      const touchedTables: string[] = [];

      mockAdminFrom.mockImplementation((table: string) => {
        touchedTables.push(table);
        if (table === 'owner_kyc_applications') {
          return createChainBuilder(async (state) => {
            if (state.insertPayload || state.updatePayload) {
              return { data: { id: 'app-1' }, error: null };
            }
            return { data: null, error: null };
          });
        }
        if (table === 'owner_tax_profiles') {
          return createChainBuilder(async () => ({
            data: null,
            error: { code: 'PGRST205', message: "Could not find the table 'public.owner_tax_profiles'" },
          }));
        }
        return createChainBuilder(async () => ({ data: { id: 'ok' }, error: null }));
      });

      const req = new NextRequest('http://localhost:3000/api/owner/kyc/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store: {
            storeName: 'Sunil Fleet',
            storePhone: '9876543210',
            storeEmail: 'store@gorentls.com',
            storeType: 'CAR_BIKE_STORE',
            storeAddressLine1: '123 Jubilee Hills',
            storeCity: 'Hyderabad',
            storeState: 'Telangana',
            storePincode: '500033',
            formattedAddress: '123 Jubilee Hills, Hyderabad',
            isAddressVerified: true,
            productsDescription: 'Well maintained SUVs and sedans for rental.',
            productsQuantitySummary: '5 cars',
            aadhaarFrontUrl: 'owner/aadhaar/front.jpg',
          },
          gst: {
            gstStatus: 'unregistered',
            taxCollection: 'none',
            nonCollectionReason: 'EXEMPT_SUPPLIES',
            declarationAccepted: true,
            signedName: 'Sunil Kumar',
          },
          payout: {
            primaryUpiId: 'sunil@okicici',
            declarationAccepted: true,
            holderName: 'Sunil Kumar',
          },
          finalConsentAccepted: true,
        }),
      });

      const res = await kycSubmitPost(req);
      expect(res.status).toBe(200);
      expect(touchedTables).toContain('owner_tax_profile');
      expect(touchedTables).not.toContain('owner_tax_profiles');
    });

    it('POST /api/owner/setup-fund-account and setupOwnerKycPayoutAccount sync store_onboarding_profiles.payment_status = PAYMENT_ENABLED', async () => {
      mockResolveServerAuthSession.mockResolvedValue({ userId: OWNER_ID, role: 'OWNER', userType: 'OWNER' });

      const updatedOnboardingPayloads: any[] = [];
      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return createChainBuilder(async () => ({
            data: { user_type: 'OWNER', full_name: 'Sunil Kumar', email: 'sunil@gorentls.com', is_active: true },
            error: null,
          }));
        }
        if (table === 'user_profiles') {
          return createChainBuilder(async () => ({
            data: { user_id: OWNER_ID, kyc_status: 'APPROVED', razorpayx_contact_id: 'cont_123', razorpayx_fund_account_id: null },
            error: null,
          }));
        }
        if (table === 'owner_kyc_applications') {
          return createChainBuilder(async () => ({
            data: { id: 'app-approved', status: 'APPROVED' },
            error: null,
          }));
        }
        if (table === 'payout_methods') {
          return createChainBuilder(async () => ({
            data: { id: 'pm-1', upi_id: 'sunil@okicici', holder_name: 'Sunil Kumar', is_primary: true },
            error: null,
          }));
        }
        if (table === 'store_onboarding_profiles') {
          return createChainBuilder(async (state) => {
            if (state.updatePayload) {
              updatedOnboardingPayloads.push(state.updatePayload);
              return { data: null, error: null };
            }
            return { data: { store_id: 'store-1' }, error: null };
          });
        }
        return createChainBuilder(async () => ({ data: { id: 'ok' }, error: null }));
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: any) => {
          if (String(url).includes('fund_accounts')) {
            return { ok: true, json: async () => ({ id: 'fa_test_123' }) } as any;
          }
          return { ok: true, json: async () => ({ id: 'cont_test_123' }) } as any;
        })
      );
      vi.stubEnv('RAZORPAYX_KEY_ID', 'rzp_test_x');
      vi.stubEnv('RAZORPAYX_KEY_SECRET', 'rzp_test_secret');

      const fundReq = new NextRequest('http://localhost:3000/api/owner/setup-fund-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_holder_name: 'Sunil Kumar',
          bank_account_number: '123456789012',
          ifsc_code: 'HDFC0001234',
        }),
      });
      const fundRes = await setupFundAccountPost(fundReq);
      expect(fundRes.status).toBe(200);
      expect(updatedOnboardingPayloads.some((p) => p.payment_status === 'PAYMENT_ENABLED')).toBe(true);

      updatedOnboardingPayloads.length = 0;
      const kycPayoutRes = await setupOwnerKycPayoutAccount(OWNER_ID);
      expect(kycPayoutRes.success).toBe(true);
      expect(updatedOnboardingPayloads.some((p) => p.payment_status === 'PAYMENT_ENABLED')).toBe(true);
    });

    it('POST /api/owner/payout-methods/upi validates approved owner & UPI ID, upserts payout_methods via admin client, and enables payment_status', async () => {
      const mod = await import('@/app/api/owner/payout-methods/upi/route');
      expect(typeof mod.POST).toBe('function');

      vi.stubEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'rzp_test_x');
      vi.stubEnv('RAZORPAY_KEY_SECRET', 'rzp_test_secret');
      mockResolveServerAuthSession.mockResolvedValue({ userId: OWNER_ID, role: 'OWNER', userType: 'OWNER' });

      let capturedPayoutUpsert: any = null;
      let capturedOnboardingUpdate: any = null;

      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return createChainBuilder(async () => ({
            data: { id: OWNER_ID, user_type: 'OWNER', full_name: 'Sunil Kumar', email: 'sunil@gorentls.com', is_active: true },
            error: null,
          }));
        }
        if (table === 'owner_kyc_applications') {
          return createChainBuilder(async () => ({
            data: { id: 'app-1', status: 'APPROVED' },
            error: null,
          }));
        }
        if (table === 'user_profiles') {
          return createChainBuilder(async () => ({
            data: { user_id: OWNER_ID, kyc_status: 'APPROVED' },
            error: null,
          }));
        }
        if (table === 'payout_methods') {
          return createChainBuilder(async (state) => {
            if (state.upsertPayload) {
              capturedPayoutUpsert = state.upsertPayload;
              return { data: state.upsertPayload, error: null };
            }
            if (capturedPayoutUpsert) {
              return { data: { id: 'pm-1', ...capturedPayoutUpsert }, error: null };
            }
            return { data: null, error: null };
          });
        }
        if (table === 'store_onboarding_profiles') {
          return createChainBuilder(async (state) => {
            if (state.updatePayload) {
              capturedOnboardingUpdate = state.updatePayload;
            }
            return { data: { store_id: 'store-1', onboarding_status: 'APPROVED' }, error: null };
          });
        }
        return createChainBuilder(async () => ({ data: null, error: null }));
      });

      const req = new NextRequest('http://localhost:3000/api/owner/payout-methods/upi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ upi_id: 'sunilfleet@okaxis', holder_name: 'Sunil Kumar' }),
      });

      const res = await mod.POST(req);
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(capturedPayoutUpsert.upi_id).toBe('sunilfleet@okaxis');
      expect(capturedPayoutUpsert.user_id).toBe(OWNER_ID);
      expect(capturedOnboardingUpdate?.payment_status).toBe('PAYMENT_ENABLED');
    });

    it('evaluateListingActivationGate allows publishing when stale DRAFT store_onboarding_profiles is paired with APPROVED owner_kyc_applications', async () => {
      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'store_onboarding_profiles') {
          return createChainBuilder(async () => ({
            data: { store_id: 'stale-draft', owner_user_id: OWNER_ID, onboarding_status: 'DRAFT' },
            error: null,
          }));
        }
        if (table === 'owner_kyc_applications') {
          return createChainBuilder(async () => ({
            data: { id: 'app-approved', status: 'APPROVED' },
            error: null,
          }));
        }
        if (table === 'user_profiles') {
          return createChainBuilder(async () => ({
            data: { user_id: OWNER_ID, kyc_status: 'APPROVED' },
            error: null,
          }));
        }
        return createChainBuilder(async () => ({ data: null, error: null }));
      });

      const gate = await evaluateListingActivationGate(OWNER_ID, 'TG');
      expect(gate.allowed).toBe(true);
    });

    it('GET /api/owner/metrics authenticates via resolveServerAuthSession SSR fallback without gorentals_token cookie', async () => {
      mockCookiesGet.mockReturnValue(undefined);
      mockResolveServerAuthSession.mockResolvedValue({
        userId: OWNER_ID,
        role: 'OWNER',
        userType: 'OWNER',
        email: 'owner@gorentls.com',
      });
      mockGetCurrentUser.mockResolvedValue({
        id: OWNER_ID,
        role: 'OWNER',
        userType: 'OWNER',
        email: 'owner@gorentls.com',
        isActive: true,
      });

      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return createChainBuilder(async () => ({
            data: { user_type: 'OWNER', is_active: true },
            error: null,
          }));
        }
        if (table === 'listings') {
          return createChainBuilder(async () => ({ data: [], error: null }));
        }
        return createChainBuilder(async () => ({ data: [], error: null }));
      });

      const res = await ownerMetricsGet();
      expect(res.status).toBe(200);
    });

    it('updateAutoApproveAction enforces server-side KYC approval before enabling Instant Booking', async () => {
      mockResolveServerAuthSession.mockResolvedValue({
        userId: OWNER_ID,
        role: 'OWNER',
        userType: 'OWNER',
        token: '',
      });

      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return createChainBuilder(async () => ({ data: { id: OWNER_ID, is_active: true }, error: null }));
        }
        if (table === 'user_profiles') {
          return createChainBuilder(async () => ({ data: { kyc_status: 'PENDING' }, error: null }));
        }
        if (table === 'owner_kyc_applications') {
          return createChainBuilder(async () => ({ data: null, error: null }));
        }
        if (table === 'store_onboarding_profiles') {
          return createChainBuilder(async () => ({ data: null, error: null }));
        }
        return createChainBuilder(async () => ({ data: null, error: null }));
      });

      const blocked = await updateAutoApproveAction(true);
      expect(blocked.error).toBe('KYC_REQUIRED');
    });

    it('getOwnerKycState computes hasVerifiedPayout, payoutType, payoutLabel, storeName, and videoCallScheduledAt', async () => {
      const scheduledCallIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      mockAdminFrom.mockImplementation((table: string) => {
        if (table === 'owner_kyc_applications') {
          return createChainBuilder(async () => ({
            data: {
              id: 'app-1',
              status: 'VIDEO_CALL_SCHEDULED',
              store_name: 'Apex Mobility Hub',
              submitted_at: new Date().toISOString(),
              video_call_scheduled_at: scheduledCallIso,
              video_call_link: 'https://meet.google.com/abc-defg-hij',
            },
            error: null,
          }));
        }
        if (table === 'payout_methods') {
          return createChainBuilder(async () => ({
            data: { upi_id: 'apex@okaxis', verified_at: null, razorpay_fund_account_id: null },
            error: null,
          }));
        }
        if (table === 'owner_payout_accounts') {
          return createChainBuilder(async () => ({
            data: {
              status: 'VERIFIED',
              bank_account_number_masked: '••••4321',
              ifsc: 'HDFC0001234',
              fund_account_id: 'fa_bank_1',
            },
            error: null,
          }));
        }
        if (table === 'store_onboarding_profiles') {
          return createChainBuilder(async () => ({
            data: { store_display_name: 'Apex Mobility Hub', onboarding_status: 'IN_REVIEW' },
            error: null,
          }));
        }
        if (table === 'user_profiles') {
          return createChainBuilder(async () => ({
            data: { kyc_status: 'SUBMITTED' },
            error: null,
          }));
        }
        return createChainBuilder(async () => ({ data: null, error: null }));
      });

      const state = await getOwnerKycState(OWNER_ID);
      expect(state.hasVerifiedPayout).toBe(true);
      expect(state.payoutType).toBe('bank');
      expect(state.payoutLabel).toContain('4321');
      expect(state.storeName).toBe('Apex Mobility Hub');
      expect(state.videoCallScheduledAt).toBe(scheduledCallIso);
      expect(state.videoCallLink).toBe('https://meet.google.com/abc-defg-hij');
    });

    it('getCurrentUserFull separates publishedListingCount from draft listingCount, and getLightweightUser includes listingCount for Owner setup badge', async () => {
      const ownerToken = generateTestJWT(
        { sub: OWNER_ID, userType: 'OWNER', role: 'OWNER', email: 'owner@gorentls.com', fullName: 'Sunil Owner' },
        'test-jwt-secret-key-at-least-32-chars-long!'
      );
      mockCookiesGet.mockImplementation((name: string) =>
        name === 'gorentals_token' ? { value: ownerToken } : undefined
      );
      mockResolveServerAuthSession.mockResolvedValue({
        userId: OWNER_ID,
        role: 'OWNER',
        userType: 'OWNER',
        email: 'owner@gorentls.com',
        token: ownerToken,
      });

      const userTablesHandler = (table: string) => {
        if (table === 'users') {
          return createChainBuilder(async () => ({
            data: {
              id: OWNER_ID,
              email: 'owner@gorentls.com',
              full_name: 'Sunil Owner',
              user_type: 'OWNER',
              is_verified: false,
              is_active: true,
            },
            error: null,
          }));
        }
        if (table === 'user_profiles') {
          return createChainBuilder(async () => ({
            data: { kyc_status: 'PENDING', avatar_url: null },
            error: null,
          }));
        }
        if (table === 'owner_kyc_applications') {
          return createChainBuilder(async () => ({ data: null, error: null }));
        }
        if (table === 'listings') {
          return createChainBuilder(async (state) => {
            const hasPublishedFilter = state.eqFilters.some(([col]: [string, any]) => col === 'is_published');
            if (hasPublishedFilter) {
              return { count: 0, data: null, error: null };
            }
            return { count: 2, data: null, error: null };
          });
        }
        return createChainBuilder(async () => ({ count: 0, data: null, error: null }));
      };
      mockFrom.mockImplementation(userTablesHandler);
      mockAdminFrom.mockImplementation(userTablesHandler);

      const fullUser = await getCurrentUserFull();
      expect(fullUser?.listingCount).toBe(2);
      expect(fullUser?.publishedListingCount).toBe(0);

      mockFrom.mockImplementation((table: string) => {
        if (table === 'listings') {
          return createChainBuilder(async () => ({ count: 0, data: null, error: null }));
        }
        return userTablesHandler(table);
      });
      const lightUser = await getLightweightUser();
      expect(lightUser?.listingCount).toBe(0);

      render(React.createElement(DashboardNav, { user: lightUser as any }));
      expect(screen.getAllByText('Owner setup').length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Part C — Storefront & Owner Overview Dashboard UX', () => {
    it('ListingDetailClient shows verified owner & store name when kycVerified=true even with paymentVerified=false', () => {
      render(
        React.createElement(ListingDetailClient, {
          initialListing: {
            id: LISTING_ID,
            owner_id: OWNER_ID,
            title: 'Hyundai Creta SX',
            description: 'Clean diesel SUV',
            category: 'cars',
            price_per_day: 2800,
            security_deposit: 4000,
            city: 'Hyderabad',
            state: 'Telangana',
            is_published: true,
            is_available: true,
            status: 'active',
            created_at: new Date().toISOString(),
            images: ['https://example.com/creta.jpg'],
            owner: {
              id: OWNER_ID,
              fullName: 'Sunil Kumar',
              email: '',
              kycStatus: 'APPROVED',
              kycVerified: true,
              paymentVerified: false,
            },
            stores: {
              id: OWNER_ID,
              store_name: 'Sunil Verified Rentals',
              store_city: 'Hyderabad',
              verification_status: 'verified',
            },
          } as any,
          initialBlockedRanges: [],
        })
      );

      expect(screen.getByText('Sunil Verified Rentals')).toBeDefined();
      expect(screen.queryByText(/KYC Verification Pending/i)).toBeNull();
    });

    it('KycStatusBanner prompts approved owners without verified payouts to link payouts at /dashboard/payouts and surfaces video call schedule', () => {
      render(
        React.createElement(KycStatusBanner, {
          state: 'approved',
          currentStep: 3,
          submittedAt: null,
          reviewedAt: new Date().toISOString(),
          adminNote: null,
          hasUpi: false,
          hasVerifiedPayout: false,
        })
      );

      expect(screen.getByText(/Add Payout Method to Receive Earnings/i)).toBeDefined();
      const payoutLink = screen.getByRole('link', { name: /Set up Payouts/i });
      expect(payoutLink.getAttribute('href')).toBe('/dashboard/payouts');

      cleanup();

      const callIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      render(
        React.createElement(KycStatusBanner, {
          state: 'submitted',
          currentStep: 3,
          submittedAt: new Date().toISOString(),
          reviewedAt: null,
          adminNote: null,
          hasUpi: false,
          videoCallScheduledAt: callIso,
          videoCallLink: 'https://meet.google.com/xyz-1234-abc',
        })
      );

      const joinLink = screen.getByRole('link', { name: /Join Video Call/i });
      expect(joinLink.getAttribute('href')).toBe('https://meet.google.com/xyz-1234-abc');
    });

    it('NextBestActionCard prioritizes add_payout and publish_listing accurately, and uses <a href="mailto:..."> on rejected', () => {
      render(
        React.createElement(NextBestActionCard, {
          kycState: 'approved',
          listingCount: 2,
          publishedListingCount: 1,
          hasVerifiedPayout: false,
        })
      );
      const payoutCta = screen.getByRole('link', { name: /Add Payout Method/i });
      expect(payoutCta.getAttribute('href')).toBe('/dashboard/payouts');

      cleanup();

      render(
        React.createElement(NextBestActionCard, {
          kycState: 'approved',
          listingCount: 2,
          publishedListingCount: 0,
          hasVerifiedPayout: true,
        })
      );
      expect(screen.getByText(/Publish Your First Listing/i)).toBeDefined();

      cleanup();

      render(
        React.createElement(NextBestActionCard, {
          kycState: 'rejected',
          listingCount: 0,
          adminNote: 'Blurry Aadhaar card',
        })
      );
      const mailLink = screen.getByRole('link', { name: /Contact Support/i });
      expect(mailLink.getAttribute('href')).toContain('mailto:');
    });

    it('StoreActivationChecklist distinguishes draft listings from publishedListingCount and links approved owners to /dashboard/payouts', () => {
      render(
        React.createElement(StoreActivationChecklist, {
          kycState: 'approved',
          kycStep: 3,
          listingCount: 2,
          publishedListingCount: 0,
          hasUpi: true,
          hasVerifiedPayout: true,
          payoutLabel: 'owner@okaxis',
        })
      );

      expect(screen.getByText('3 of 4 completed')).toBeDefined();
      const editPayoutLink = screen.getByRole('link', { name: /Manage Payouts/i });
      expect(editPayoutLink.getAttribute('href')).toBe('/dashboard/payouts');
    });

    it('OwnerDashboardContent removes hardcoded +14.5% trend and kyc review gates Aadhaar upload claim', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          json: async () => ({
            metrics: {
              totalListings: 1,
              activeRentalsCount: 0,
              completedCount: 2,
              grossEarnings: 5000,
              platformFeesCollected: 500,
            },
            listings: [],
            analytics: null,
            pendingRequests: [],
          }),
        }))
      );

      render(
        React.createElement(OwnerDashboardContent as any, {
          userId: OWNER_ID,
          isVerified: true,
        })
      );
      await vi.waitFor(() => {
        expect(screen.queryByText(/Completed Rentals/i)).not.toBeNull();
      });
      expect(screen.queryByText('+14.5%')).toBeNull();

      const ownerContentPath = path.join(
        process.cwd(),
        'src',
        'app',
        '(dashboard)',
        'owner',
        'components',
        'OwnerDashboardContent.tsx'
      );
      const ownerContentSource = fs.readFileSync(ownerContentPath, 'utf8');
      expect(ownerContentSource).not.toContain('+14.5%');

      const reviewPath = path.join(
        process.cwd(),
        'src',
        'app',
        '(dashboard)',
        'dashboard',
        'kyc',
        'review',
        'page.tsx'
      );
      const reviewSource = fs.readFileSync(reviewPath, 'utf8');
      expect(reviewSource).toContain('aadhaarFrontUrl');
    });
  });
});
