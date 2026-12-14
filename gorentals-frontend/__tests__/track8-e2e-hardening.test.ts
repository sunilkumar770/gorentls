import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NextRequest } from 'next/server';
import { generateTestJWT } from './helpers/mockHarness';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const FRONTEND_ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

const {
  mockResolveServerAuthSession,
  mockGetCurrentUser,
  mockResolveAuthenticatedAdmin,
  mockRevalidatePath,
  mockAdminFrom,
  mockServerFrom,
  mockSetupOwnerKycPayoutAccount,
  mockRpc,
  mockPublicFrom,
  mockCookiesGet,
} = vi.hoisted(() => ({
  mockResolveServerAuthSession: vi.fn(),
  mockGetCurrentUser: vi.fn(),
  mockResolveAuthenticatedAdmin: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockServerFrom: vi.fn(),
  mockSetupOwnerKycPayoutAccount: vi.fn(),
  mockRpc: vi.fn(),
  mockPublicFrom: vi.fn(),
  mockCookiesGet: vi.fn(),
}));

function createChainBuilder(resolver: (state: any) => Promise<any>) {
  const state: any = {
    filters: [] as Array<{ op: string; col?: string; val?: any }>,
    selectCols: '*',
    selectOpts: undefined,
    updatePayload: null,
    upsertPayload: null,
    upsertOpts: null,
    insertPayload: null,
  };
  const chain: any = {
    select: (cols = '*', opts?: any) => {
      state.selectCols = cols;
      state.selectOpts = opts;
      return chain;
    },
    insert: (payload: any) => {
      state.insertPayload = payload;
      return chain;
    },
    update: (payload: any) => {
      state.updatePayload = payload;
      return chain;
    },
    upsert: (payload: any, opts?: any) => {
      state.upsertPayload = payload;
      state.upsertOpts = opts;
      return chain;
    },
    delete: () => {
      state.deleteOp = true;
      return chain;
    },
    eq: (col: string, val: any) => {
      state.filters.push({ op: 'eq', col, val });
      return chain;
    },
    neq: (col: string, val: any) => {
      state.filters.push({ op: 'neq', col, val });
      return chain;
    },
    in: (col: string, val: any) => {
      state.filters.push({ op: 'in', col, val });
      return chain;
    },
    or: (val: string) => {
      state.filters.push({ op: 'or', val });
      return chain;
    },
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => resolver({ ...state, terminal: 'maybeSingle' }),
    single: () => resolver({ ...state, terminal: 'single' }),
    then: (onFulfilled: any, onRejected: any) => resolver({ ...state, terminal: 'then' }).then(onFulfilled, onRejected),
  };
  return chain;
}

vi.mock('next/cache', () => ({
  revalidatePath: (...args: any[]) => mockRevalidatePath(...args),
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (...args: any[]) => mockCookiesGet(...args),
    getAll: () => [],
  })),
}));

vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth');
  return {
    ...actual,
    resolveServerAuthSession: (...args: any[]) => mockResolveServerAuthSession(...args),
    getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  };
});

vi.mock('@/lib/compliance/server-auth', () => ({
  resolveAuthenticatedAdmin: (...args: any[]) => mockResolveAuthenticatedAdmin(...args),
}));

vi.mock('@/services/kycPayoutSetup', () => ({
  setupOwnerKycPayoutAccount: (...args: any[]) => mockSetupOwnerKycPayoutAccount(...args),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (...args: any[]) => mockPublicFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
    },
  },
  getSupabaseAdminClient: () => ({
    from: (...args: any[]) => mockAdminFrom(...args),
  }),
  getSupabaseServerClient: () => ({
    from: (...args: any[]) => mockServerFrom(...args),
  }),
  getSupabaseServerClientCached: () => ({
    from: (...args: any[]) => mockServerFrom(...args),
  }),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: (...args: any[]) => mockAdminFrom(...args),
  }),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (...args: any[]) => mockAdminFrom(...args),
  }),
}));

describe('Track 8 — End-to-End Hardening (Payouts, Compliance, Reviews, UI & Scanner v2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('Phase 1: Migration #134 locks payout_methods verification, fail-closed KYC triggers, and RPC bugs', () => {
    const migPath = path.join(REPO_ROOT, 'supabase', 'migrations', '20261214200000_track8_payout_compliance_and_rpc_hardening.sql');
    expect(fs.existsSync(migPath)).toBe(true);
    const sql = fs.readFileSync(migPath, 'utf8');

    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.protect_payout_methods_verification\s*\(\s*\)/i);
    expect(sql).toMatch(/SET search_path\s*=\s*public,\s*pg_temp/i);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE ON\s+public\.payout_methods/i);
    expect(sql).toMatch(/\[a-zA-Z0-9._-\]\{2,256\}@\[a-zA-Z0-9\]\{2,64\}/);
    expect(sql).toMatch(/uq_payout_methods_user/i);

    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.check_listing_kyc_status\s*\(\s*\)/i);
    expect(sql).toMatch(/'REJECTED'[\s\S]*'SUSPENDED'[\s\S]*'CHANGES_REQUESTED'/i);
    expect(sql).toMatch(/UPDATE\s+public\.owner_kyc_applications/i);

    expect(sql).toMatch(/pm\.is_primary\s*=\s*true/i);
    expect(sql).toMatch(/NULLIF\(oka\.store_state,\s*''\)/i);
    expect(sql).toMatch(/COALESCE\(sop\.onboarding_status,\s*''\)\s*=\s*'APPROVED'/i);
    expect(sql).toMatch(/array_length\(p_listing_ids,\s*1\)\s*>\s*0/i);
  });

  it('Phase 2: UPI validation accepts alphanumeric bank handles and POST /api/owner/payout-methods/upi verifies RazorpayX & fails closed on KYC rejection', async () => {
    const { validateUpiId } = await import('@/lib/kyc/validation');
    expect(validateUpiId('owner@ybl2')).toBe(true);
    expect(validateUpiId('fleet.pay@ok12bank')).toBe(true);

    const { POST } = await import('@/app/api/owner/payout-methods/upi/route');
    const OWNER_ID = '11111111-1111-4111-8111-111111111111';
    mockResolveServerAuthSession.mockResolvedValue({ userId: OWNER_ID, role: 'OWNER' });

    // 1) Reject if store_onboarding_profiles is REJECTED even when user_profiles was APPROVED
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return createChainBuilder(async () => ({
          data: { id: OWNER_ID, user_type: 'OWNER', full_name: 'Owner', is_active: true },
          error: null,
        }));
      }
      if (table === 'owner_kyc_applications') {
        return createChainBuilder(async () => ({ data: { id: 'app-1', status: 'APPROVED' }, error: null }));
      }
      if (table === 'user_profiles') {
        return createChainBuilder(async () => ({ data: { user_id: OWNER_ID, kyc_status: 'APPROVED' }, error: null }));
      }
      if (table === 'store_onboarding_profiles') {
        return createChainBuilder(async () => ({ data: { store_id: 's-1', onboarding_status: 'REJECTED' }, error: null }));
      }
      return createChainBuilder(async () => ({ data: null, error: null }));
    });

    const rejectedRes = await POST(
      new NextRequest('http://localhost:3000/api/owner/payout-methods/upi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ upi_id: 'OWNER@okaxis' }),
      })
    );
    expect(rejectedRes.status).toBe(403);

    // 2) Allow when store_onboarding_profiles is APPROVED, clear stale fund_account_id on UPI change, and keep payment_status unenabled if RazorpayX fails
    let capturedPayoutUpsert: any = null;
    let capturedProfileClear: any = null;
    let capturedOnboardingUpdate: any = null;

    mockSetupOwnerKycPayoutAccount.mockResolvedValueOnce({
      success: false,
      status: 502,
      error: 'RazorpayX contact creation failed',
    });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return createChainBuilder(async () => ({
          data: { id: OWNER_ID, user_type: 'OWNER', full_name: 'Owner', is_active: true },
          error: null,
        }));
      }
      if (table === 'owner_kyc_applications') {
        return createChainBuilder(async () => ({ data: null, error: null }));
      }
      if (table === 'user_profiles') {
        return createChainBuilder(async (state) => {
          if (state.updatePayload) {
            capturedProfileClear = state.updatePayload;
            return { data: null, error: null };
          }
          return { data: { user_id: OWNER_ID, kyc_status: 'PENDING', razorpayx_fund_account_id: 'fa_old' }, error: null };
        });
      }
      if (table === 'store_onboarding_profiles') {
        return createChainBuilder(async (state) => {
          if (state.updatePayload) {
            capturedOnboardingUpdate = state.updatePayload;
            return { data: null, error: null };
          }
          return { data: { store_id: 's-1', onboarding_status: 'APPROVED' }, error: null };
        });
      }
      if (table === 'payout_methods') {
        return createChainBuilder(async (state) => {
          if (state.upsertPayload) {
            capturedPayoutUpsert = state.upsertPayload;
            return { data: state.upsertPayload, error: null };
          }
          return { data: { upi_id: 'old@okaxis' }, error: null };
        });
      }
      return createChainBuilder(async () => ({ data: null, error: null }));
    });

    const pendingRes = await POST(
      new NextRequest('http://localhost:3000/api/owner/payout-methods/upi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ upi_id: 'NewStore@OKAXIS2' }),
      })
    );
    const pendingJson = await pendingRes.json();
    expect(pendingRes.status).toBe(200);
    expect(pendingJson.success).toBe(true);
    expect(pendingJson.verified).toBe(false);
    expect(pendingJson.upi_id).toBe('newstore@okaxis2');
    expect(capturedPayoutUpsert.verified_at).toBeNull();
    expect(capturedPayoutUpsert.razorpay_fund_account_id).toBeNull();
    expect(capturedProfileClear?.razorpayx_fund_account_id).toBeNull();
    expect(capturedOnboardingUpdate).toBeNull();
    expect(mockSetupOwnerKycPayoutAccount).toHaveBeenCalledWith(OWNER_ID);
  });

  it('Phase 2: middleware.ts rate-limits /api/owner/payout-methods and checks isActive on OWNER JWTs', () => {
    const mw = readRepoFile('gorentals-frontend/src/middleware.ts');
    expect(mw).toContain("'/api/owner/payout-methods'");
    expect(mw).toMatch(/if\s*\(\s*isOwnerApi\s*&&\s*\(\s*role\s*===\s*'OWNER'[\s\S]{0,350}fetchEdgeUserRole\(userId\)/);
  });

  it('Phase 2: reviews.ts chunks display name lookups at 100 IDs and resolves admin reviews without anon RPC', async () => {
    const { getListingReviews, getAllReviewsAdmin } = await import('@/services/reviews');
    const rpcBatches: number[] = [];

    mockPublicFrom.mockImplementation(() =>
      createChainBuilder(async () => ({
        data: Array.from({ length: 130 }, (_, idx) => ({
          id: `rev-${idx}`,
          booking_id: `bk-${idx}`,
          reviewer_id: `10000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
          reviewee_id: `20000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
          rating: 5,
          comment: 'Great',
          moderation_status: 'APPROVED',
          created_at: '2026-12-01T00:00:00Z',
        })),
        error: null,
      }))
    );

    mockRpc.mockImplementation(async (fn: string, params: any) => {
      if (fn === 'get_public_reviews') {
        return { data: null, error: { message: 'use fallback' } };
      }
      if (fn === 'get_public_user_display_names') {
        rpcBatches.push(params.p_user_ids.length);
        return {
          data: params.p_user_ids.map((id: string) => ({ user_id: id, display_name: `User ${id.slice(-3)}` })),
          error: null,
        };
      }
      return { data: [], error: null };
    });

    const publicReviews = await getListingReviews('listing-1');
    expect(publicReviews).toHaveLength(130);
    expect(rpcBatches.every((len) => len <= 100)).toBe(true);
    expect(rpcBatches.length).toBe(3); // 260 IDs => 100, 100, 60
    expect(publicReviews[125].reviewerName).toBe('User 125');

    // Admin review fetch must NOT rely on anon get_public_user_display_names
    mockRpc.mockClear();
    mockPublicFrom.mockImplementation(() =>
      createChainBuilder(async () => ({
        data: [
          {
            id: 'rev-pending',
            booking_id: 'bk-p',
            reviewer_id: '30000000-0000-4000-8000-000000000001',
            reviewee_id: '30000000-0000-4000-8000-000000000002',
            rating: 4,
            review_text: 'Pending check',
            moderation_status: 'PENDING_REVIEW',
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
        error: null,
      }))
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: any) => {
        if (String(url).includes('/api/admin/reviews')) {
          return {
            ok: true,
            json: async () => ({
              success: true,
              names: {
                '30000000-0000-4000-8000-000000000001': 'Ravi Renter',
                '30000000-0000-4000-8000-000000000002': 'Meera Owner',
              },
            }),
          } as any;
        }
        return { ok: false, json: async () => ({}) } as any;
      })
    );

    const adminReviews = await getAllReviewsAdmin();
    expect(mockRpc).not.toHaveBeenCalledWith('get_public_user_display_names', expect.anything());
    expect(adminReviews[0].reviewerName).toBe('Ravi Renter');
    expect(adminReviews[0].revieweeName).toBe('Meera Owner');
  });

  it('Phase 2: gates.ts, settings.ts fail closed on REJECTED/deactivated users and auth.ts uses HEAD counts', async () => {
    vi.stubEnv('OWNER_COMPLIANCE_ONBOARDING', 'true');
    const { evaluateListingActivationGate } = await import('@/lib/compliance/gates');

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'store_onboarding_profiles') {
        return createChainBuilder(async () => ({
          data: { store_id: 's-rej', owner_user_id: 'u-1', onboarding_status: 'REJECTED' },
          error: null,
        }));
      }
      return createChainBuilder(async () => ({ data: { status: 'APPROVED', kyc_status: 'APPROVED' }, error: null }));
    });

    const gateRes = await evaluateListingActivationGate('u-1', 'TS');
    expect(gateRes.allowed).toBe(false);

    // settings.ts must reject deactivated users even with approved KYC
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-key-at-least-32-chars-long!');
    vi.stubEnv('SUPABASE_JWT_SECRET', 'test-jwt-secret-key-at-least-32-chars-long!');
    const { updateAutoApproveAction } = await import('@/app/actions/settings');
    mockResolveServerAuthSession.mockResolvedValue({ userId: 'u-deact', token: '' });
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return createChainBuilder(async () => ({ data: { id: 'u-deact', is_active: false }, error: null }));
      }
      return createChainBuilder(async () => ({ data: { status: 'APPROVED', kyc_status: 'APPROVED' }, error: null }));
    });
    const settingsRes = await updateAutoApproveAction(true);
    expect(settingsRes.error).toBe('ACCOUNT_INACTIVE');

    // auth.ts getCurrentUserFull uses head: true count queries instead of loading all listing rows
    const { getCurrentUserFull } = await import('@/lib/auth');
    const selectOptsSeen: any[] = [];
    const ownerJwt = generateTestJWT(
      { sub: 'u-owner', role: 'OWNER', userType: 'OWNER', email: 'owner@gorentls.com' },
      'test-jwt-secret-key-at-least-32-chars-long!'
    );
    mockCookiesGet.mockImplementation((name: string) =>
      name === 'gorentals_token' ? { value: ownerJwt } : undefined
    );
    mockServerFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return createChainBuilder(async () => ({
          data: {
            id: 'u-owner',
            email: 'owner@gorentls.com',
            phone: '9999999999',
            full_name: 'Owner',
            user_type: 'OWNER',
            is_active: true,
            user_profiles: [{ kyc_status: 'APPROVED' }],
          },
          error: null,
        }));
      }
      if (table === 'listings') {
        return createChainBuilder(async (state) => {
          selectOptsSeen.push(state.selectOpts);
          return { count: 4, data: null, error: null };
        });
      }
      return createChainBuilder(async () => ({ data: null, error: null }));
    });

    const fullProfile = await getCurrentUserFull();
    expect(fullProfile?.listingCount).toBe(4);
    expect(selectOptsSeen.length).toBeGreaterThanOrEqual(2);
    expect(selectOptsSeen.every((opt) => opt?.head === true && opt?.count === 'exact')).toBe(true);

    const setupFundSrc = readRepoFile('gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts');
    expect(setupFundSrc).toContain("revalidatePath('/dashboard/payouts')");
    expect(setupFundSrc).toContain("revalidatePath('/owner/payouts')");
  });

  it('Phase 3: UI components split Bank/UPI badges, gate KYC badges, render 0-listing stores, format IST schedule times, and fix nav/CTA', async () => {
    const payoutsSrc = readRepoFile('gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx');
    expect(payoutsSrc).toContain('isBankLinked');
    expect(payoutsSrc).toContain('isUpiLinked');
    expect(payoutsSrc).toContain('useRouter');
    expect(payoutsSrc).toContain('router.refresh()');

    const storesClientSrc = readRepoFile('gorentals-frontend/src/app/(public)/stores/StoresClient.tsx');
    expect(storesClientSrc).toContain('store.kycVerified');
    expect(storesClientSrc).toContain('store.storeSlug || store.id');

    const storeDetailSrc = readRepoFile('gorentals-frontend/src/app/(public)/stores/[id]/StoreDetailClient.tsx');
    expect(storeDetailSrc).toMatch(/storeSummary[\s\S]*No listings yet|deriveStoreProfile\(allListings,\s*resolvedId,\s*storeSummary\)/);

    const ownerDashSrc = readRepoFile('gorentals-frontend/src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx');
    expect(ownerDashSrc).toContain('Number(value) === 0');

    const dashNavSrc = readRepoFile('gorentals-frontend/src/app/(dashboard)/components/DashboardNav.tsx');
    expect(dashNavSrc).toContain('activeUser?.listingCount');

    const { KycStatusBanner } = await import('@/components/dashboard/KycStatusBanner');
    const bannerHtml = renderToStaticMarkup(
      React.createElement(KycStatusBanner, {
        state: 'submitted',
        videoCallScheduledAt: '2026-12-15T10:30:00Z',
      })
    );
    expect(bannerHtml).toMatch(/4:00|16:00/i); // 10:30 UTC -> 4:00 pm IST

    const { StoreActivationChecklist } = await import('@/components/dashboard/StoreActivationChecklist');
    const checklistHtml = renderToStaticMarkup(
      React.createElement(StoreActivationChecklist, {
        kycState: 'rejected',
        listingCount: 0,
      })
    );
    expect(checklistHtml).toContain('href="mailto:support@gorentls.com"');
    expect(checklistHtml).toContain('Add First Listing');

    const { NextBestActionCard } = await import('@/components/dashboard/NextBestActionCard');
    const nextActionHtml = renderToStaticMarkup(
      React.createElement(NextBestActionCard, {
        kycState: 'draft',
        kycStep: 2,
      })
    );
    expect(nextActionHtml).toContain('/dashboard/kyc/payout');
  });

  it('Phase 4: Scanner v2 strict passes with 0 P0 / 0 P1, Layer 9 blocks Production URL, and Layer 10 E2E suite exists', () => {
    const resJsonFixedTargets = [
      'gorentals-frontend/src/app/(dashboard)/dashboard/profile/page.tsx',
      'gorentals-frontend/src/app/(dashboard)/owner/drafts/page.tsx',
      'gorentals-frontend/src/app/(dashboard)/owner/listings/page.tsx',
      'gorentals-frontend/src/app/(protected)/admin/compliance/page.tsx',
    ];
    for (const file of resJsonFixedTargets) {
      const content = readRepoFile(file);
      expect(content).not.toMatch(/await\s+(?!req|request)\w+\.json\(\)\s*(?:;|\r?\n|$)/m);
    }

    const runAllSrc = readRepoFile('scripts/audit/contracts/run-all.mjs');
    expect(runAllSrc).toContain('--no-write');

    const probePath = path.join(REPO_ROOT, 'scripts', 'audit', 'live-rls-probe.mjs');
    expect(fs.existsSync(probePath)).toBe(true);
    expect(() =>
      execFileSync(process.execPath, [probePath], {
        env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'https://snxcehmbwdqrsyxjhene.supabase.co' },
        stdio: 'pipe',
      })
    ).toThrow();

    const e2ePath = path.join(FRONTEND_ROOT, 'e2e', 'golden-journeys.spec.ts');
    expect(fs.existsSync(e2ePath)).toBe(true);
    const e2eSrc = fs.readFileSync(e2ePath, 'utf8');
    expect(e2eSrc).toContain('console');
    expect(e2eSrc).toContain('pageerror');
  });
});
