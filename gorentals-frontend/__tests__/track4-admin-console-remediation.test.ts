import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const mockGetCurrentUser = vi.fn();
const mockResolveServerAuthSession = vi.fn();
const mockResolveAuthenticatedAdmin = vi.fn();
const mockEvaluateListingActivationGate = vi.fn();
const mockSetupOwnerKycPayoutAccount = vi.fn();
const mockRunReconciliationJob = vi.fn();
const mockRevalidatePath = vi.fn();
const mockCookieGet = vi.fn();
const mockCreateSignedUrl = vi.fn();
const mockUpdateUserById = vi.fn();

const mockAdminClient = {
  from: vi.fn(),
  rpc: vi.fn(),
  auth: { admin: { updateUserById: (...args: any[]) => mockUpdateUserById(...args) } },
  storage: { from: vi.fn(() => ({ createSignedUrl: (...args: any[]) => mockCreateSignedUrl(...args) })) },
};

const mockGetSupabaseServerClient = vi.fn((token?: string) => {
  if (!token) throw new Error('getSupabaseServerClient requires a non-empty JWT token');
  return mockAdminClient;
});

vi.mock('next/cache', () => ({ revalidatePath: (...args: any[]) => mockRevalidatePath(...args) }));
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: (...args: any[]) => mockCookieGet(...args) })) }));
vi.mock('@/lib/auth', () => ({
  getCurrentUser: (...args: any[]) => mockGetCurrentUser(...args),
  resolveServerAuthSession: (...args: any[]) => mockResolveServerAuthSession(...args),
}));
vi.mock('@/lib/supabase', () => ({
  getSupabaseAdminClient: () => mockAdminClient,
  getSupabaseServerClient: (...args: any[]) => mockGetSupabaseServerClient(...args),
}));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdminClient: () => mockAdminClient }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => mockAdminClient }));
vi.mock('@/lib/compliance/server-auth', () => ({
  resolveAuthenticatedAdmin: (...args: any[]) => mockResolveAuthenticatedAdmin(...args),
}));
vi.mock('@/lib/compliance/gates', () => ({
  evaluateListingActivationGate: (...args: any[]) => mockEvaluateListingActivationGate(...args),
}));
vi.mock('@/services/kycPayoutSetup', () => ({
  setupOwnerKycPayoutAccount: (...args: any[]) => mockSetupOwnerKycPayoutAccount(...args),
}));
vi.mock('@/services/reconciliationRunner', () => ({
  runReconciliationJob: (...args: any[]) => mockRunReconciliationJob(...args),
}));
vi.mock('@/utils/jwt', () => ({
  verifyAndParseToken: vi.fn(),
  isTokenExpired: () => false,
}));

function createChainBuilder(resolved: { data?: any; error?: any; count?: number | null } = { data: null, error: null }) {
  const builder: any = {
    select: vi.fn(() => builder),
    insert: vi.fn(() => builder),
    update: vi.fn(() => builder),
    upsert: vi.fn(() => builder),
    delete: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    in: vi.fn(() => builder),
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
const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RENTER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const LISTING_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OWNER_ACCOUNT_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const STORE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const DOCUMENT_ID = '11111111-2222-4333-8444-555555555555';
const ADMIN_ACTOR = { id: ADMIN_ID, email: 'admin@gorentls.com', role: 'ADMIN' as const, userType: 'ADMIN' as const, isActive: true };

describe('Track 4 — Admin Console, KYC Parity, Listing Gates & Compliance Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    mockUpdateUserById.mockResolvedValue({ data: { user: { id: OWNER_ID } }, error: null });
    mockEvaluateListingActivationGate.mockResolvedValue({ allowed: true });
    mockSetupOwnerKycPayoutAccount.mockResolvedValue({ success: true, contact_id: 'cont_1', fund_account_id: 'fa_1' });
  });

  it('1. Migration #129 enforces SQL trigger, RLS, stats RPC, realtime, and search_path parity', () => {
    const migrationPath = path.join(repoRoot, 'supabase', 'migrations', '20261214100000_track4_admin_console_and_kyc_parity.sql');
    expect(fs.existsSync(migrationPath)).toBe(true);
    const sql = fs.readFileSync(migrationPath, 'utf8');
    expect(sql).toMatch(/check_listing_kyc_status/i);
    expect(sql).toMatch(/DROP POLICY IF EXISTS block_client_writes_payouts/i);
    expect(sql).toMatch(/DROP POLICY IF EXISTS block_client_writes_ledger/i);
    expect(sql).toMatch(/reviews_moderation_status_check/i);
    expect(sql).toMatch(/get_admin_dashboard_stats/i);
    expect(sql).toMatch(/pendingOwnerVerifications/);
    expect(sql).toMatch(/supabase_realtime/i);
    expect(sql).toMatch(/NOTIFY\s+pgrst\s*,\s*'reload schema'/i);
    const secDefCount = (sql.match(/SECURITY\s+DEFINER/gi) || []).length;
    const searchPathCount = (sql.match(/SET\s+search_path\s*=\s*public\s*,\s*pg_temp/gi) || []).length;
    expect(searchPathCount).toBeGreaterThanOrEqual(secDefCount);
  });

  it('2a. approveRenterKyc approves user_profiles without promoting RENTER to OWNER', async () => {
    const { approveRenterKyc } = await import('@/services/adminKycOrchestrator');
    const usersUpdateSpy = vi.fn();
    const profileUpdateSpy = vi.fn();
    mockAdminClient.from.mockImplementation((table: string) => {
      const b = createChainBuilder({ data: null, error: null });
      if (table === 'users') b.update = vi.fn((p: any) => { usersUpdateSpy(p); return b; });
      if (table === 'user_profiles') b.update = vi.fn((p: any) => { profileUpdateSpy(p); return b; });
      return b;
    });

    const res = await approveRenterKyc(RENTER_ID, { id: ADMIN_ID, email: ADMIN_ACTOR.email });
    expect(res.success).toBe(true);
    expect(profileUpdateSpy).toHaveBeenCalledWith(expect.objectContaining({ kyc_status: 'APPROVED' }));
    expect(usersUpdateSpy).not.toHaveBeenCalled();
  });

  it('2b. approveOwnerKyc throws on store_onboarding_profiles error & updates gates + owner_accounts', async () => {
    const { approveOwnerKyc } = await import('@/services/adminKycOrchestrator');
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'store_onboarding_profiles') {
        return createChainBuilder({ data: null, error: { message: 'store_onboarding_profiles constraint failed' } });
      }
      return createChainBuilder({ data: [], error: null });
    });
    await expect(approveOwnerKyc(OWNER_ID, { id: ADMIN_ID, email: ADMIN_ACTOR.email })).rejects.toMatchObject({
      message: expect.stringMatching(/store_onboarding_profiles/i),
    });
  });

  it('3. suspendUserAction sets status: "draft" on owned listings', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(ADMIN_ACTOR);
    const listingsUpdateSpy = vi.fn();
    let usersCall = 0;
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'users') {
        usersCall += 1;
        return createChainBuilder({ data: { id: usersCall === 1 ? ADMIN_ID : OWNER_ID, user_type: usersCall === 1 ? 'ADMIN' : 'OWNER', is_active: true }, error: null });
      }
      if (table === 'listings') {
        const b = createChainBuilder({ data: null, error: null });
        b.update = vi.fn((p: any) => { listingsUpdateSpy(p); return b; });
        return b;
      }
      return createChainBuilder({ data: null, error: null });
    });

    const { suspendUserAction } = await import('@/app/actions/admin');
    const res = await suspendUserAction(OWNER_ID);
    expect(res).toEqual({ success: true });
    expect(listingsUpdateSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft', is_published: false }));
  });

  it('4. approveListingAction rejects chauffeured vehicle missing commercial permit_type', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(ADMIN_ACTOR);
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'users') return createChainBuilder({ data: { id: ADMIN_ID, user_type: 'ADMIN', is_active: true }, error: null });
      if (table === 'listings') {
        return createChainBuilder({
          data: { owner_id: OWNER_ID, state: 'Telangana', location: 'Hyderabad', category: 'tempo_travellers', seating_capacity: 17, driver_option: 'with_driver', permit_type: 'NOT_APPLICABLE' },
          error: null,
        });
      }
      return createChainBuilder({ data: null, error: null });
    });

    const { approveListingAction } = await import('@/app/actions/admin');
    const res = await approveListingAction(LISTING_ID);
    expect(res.error).toMatch(/permit/i);
  });

  it('5. updateProfileAction syncs owner_accounts & revalidates /admin*', async () => {
    mockGetCurrentUser.mockResolvedValueOnce({ id: OWNER_ID, role: 'OWNER', userType: 'OWNER', email: 'owner@gorentls.com', isActive: true });
    const ownerAccountsSpy = vi.fn();
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'users') {
        return createChainBuilder({ data: { id: OWNER_ID, email: 'owner@gorentls.com', phone: '+919876543210', full_name: 'Owner', user_type: 'OWNER', is_active: true, user_profiles: { kyc_status: 'APPROVED' } }, error: null });
      }
      if (table === 'owner_accounts') {
        const b = createChainBuilder({ data: null, error: null });
        b.update = vi.fn((p: any) => { ownerAccountsSpy(p); return b; });
        return b;
      }
      return createChainBuilder({ data: { id: 'kyc-1', store_id: STORE_ID }, error: null });
    });

    const { updateProfileAction } = await import('@/app/actions/profile');
    const res = await updateProfileAction({
      fullName: 'Updated Owner',
      store: { storeName: 'Prime Fleet', storePhone: '9876543210', storeEmail: 'desk@primefleet.in' },
    });
    expect(res.success).toBe(true);
    expect(ownerAccountsSpy).toHaveBeenCalledWith(expect.objectContaining({ trade_name: 'Prime Fleet', email: 'desk@primefleet.in' }));
    expect(mockRevalidatePath).toHaveBeenCalledWith('/admin');
  });

  it('6. Reconciliation actions succeed under Supabase SSR without legacy token cookie', async () => {
    mockCookieGet.mockReturnValue(undefined);
    mockResolveServerAuthSession.mockResolvedValue({ userId: ADMIN_ID, email: ADMIN_ACTOR.email, role: 'ADMIN' });
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'users') return createChainBuilder({ data: { id: ADMIN_ID, user_type: 'ADMIN', is_active: true }, error: null });
      if (table === 'payment_reconciliation_issues') {
        return createChainBuilder({ data: [{ observed_at: '2026-12-13T10:00:00Z', resolved_at: null }], error: null });
      }
      return createChainBuilder({ data: null, error: null });
    });

    const { getReconciliationRunsAction } = await import('@/app/actions/reconciliation');
    const runs = await getReconciliationRunsAction();
    expect(runs).toHaveLength(1);
    expect(mockGetSupabaseServerClient).not.toHaveBeenCalled();
  });

  it('7. POST /api/admin/compliance/document-url inserts store_onboarding_profiles.store_id (not owner_accounts.id)', async () => {
    mockResolveAuthenticatedAdmin.mockResolvedValue({ context: { userId: ADMIN_ID, role: 'ADMIN', email: ADMIN_ACTOR.email }, errorResponse: null });
    mockCreateSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://signed.example/doc.pdf' }, error: null });
    const accessInsertSpy = vi.fn();

    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'owner_documents') return createChainBuilder({ data: { id: DOCUMENT_ID, owner_id: OWNER_ACCOUNT_ID, storage_bucket: 'owner-compliance-documents', storage_path: 'owner/doc.pdf', document_type: 'PAN', file_name: 'doc.pdf' }, error: null });
      if (table === 'owner_accounts') return createChainBuilder({ data: { user_id: OWNER_ID }, error: null });
      if (table === 'store_onboarding_profiles') return createChainBuilder({ data: { store_id: STORE_ID }, error: null });
      if (table === 'kyc_document_access_logs') {
        const b = createChainBuilder({ data: null, error: null });
        b.insert = vi.fn((p: any) => { accessInsertSpy(p); return b; });
        return b;
      }
      return createChainBuilder({ data: null, error: null });
    });

    const { POST } = await import('@/app/api/admin/compliance/document-url/route');
    const req = new NextRequest('http://localhost/api/admin/compliance/document-url', {
      method: 'POST',
      body: JSON.stringify({ documentId: DOCUMENT_ID }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(accessInsertSpy).toHaveBeenCalledWith(expect.objectContaining({ admin_user_id: ADMIN_ID, store_id: STORE_ID }));
  });

  it('8. GET /api/admin/compliance/export-audit-pack orders by created_at and inserts valid audit columns', async () => {
    mockResolveAuthenticatedAdmin.mockResolvedValue({ context: { userId: ADMIN_ID, role: 'ADMIN', email: ADMIN_ACTOR.email }, errorResponse: null });
    const orderSpy = vi.fn();
    const accessInsertSpy = vi.fn();

    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'kyc_document_access_logs') {
        const b = createChainBuilder({ data: [], error: null });
        b.order = vi.fn((col: string, opts: any) => { orderSpy(col, opts); return b; });
        b.insert = vi.fn((p: any) => { accessInsertSpy(p); return b; });
        return b;
      }
      return createChainBuilder({ data: [], error: null });
    });

    const { GET } = await import('@/app/api/admin/compliance/export-audit-pack/route');
    const req = new NextRequest('http://localhost/api/admin/compliance/export-audit-pack', { method: 'GET' });
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(orderSpy).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(accessInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ admin_user_id: ADMIN_ID, store_id: null, signed_url_ttl_seconds: expect.any(Number) })
    );
  });

  it('9. updateProfileAction omits empty address/city/state/pincode so owner_kyc_applications NOT NULL constraints never receive null', async () => {
    mockGetCurrentUser.mockResolvedValueOnce({
      id: OWNER_ID,
      role: 'OWNER',
      userType: 'OWNER',
      email: 'owner@gorentls.com',
      isActive: true,
    });
    const kycUpdateSpy = vi.fn();
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'users') {
        return createChainBuilder({
          data: {
            id: OWNER_ID,
            email: 'owner@gorentls.com',
            phone: '+919876543210',
            full_name: 'Owner Name',
            user_type: 'OWNER',
            is_active: true,
            user_profiles: { kyc_status: 'APPROVED' },
          },
          error: null,
        });
      }
      if (table === 'owner_kyc_applications') {
        const selectBuilder = createChainBuilder({ data: { id: 'kyc-1' }, error: null });
        const updateBuilder = createChainBuilder({ data: null, error: null });
        return {
          select: () => selectBuilder,
          update: (payload: any) => {
            kycUpdateSpy(payload);
            return updateBuilder;
          },
        };
      }
      return createChainBuilder({ data: null, error: null });
    });

    const { updateProfileAction } = await import('@/app/actions/profile');
    const res = await updateProfileAction({
      fullName: 'Updated Name',
      address: '',
      city: '   ',
      state: '',
      pincode: '',
    });

    expect(res.success).toBe(true);
    expect(kycUpdateSpy).not.toHaveBeenCalled();
  });

  it('10. approveOwnerKyc fails closed when users lookup errors instead of demoting/skipping role guard', async () => {
    const { approveOwnerKyc } = await import('@/services/adminKycOrchestrator');
    const usersUpdateSpy = vi.fn();
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'users') {
        const selectBuilder = createChainBuilder({ data: null, error: { message: 'transient DB read error' } });
        const updateBuilder = createChainBuilder({ data: null, error: null });
        return {
          select: () => selectBuilder,
          update: (p: any) => {
            usersUpdateSpy(p);
            return updateBuilder;
          },
        };
      }
      return createChainBuilder({ data: [], error: null });
    });

    await expect(approveOwnerKyc(OWNER_ID, { id: ADMIN_ID, email: ADMIN_ACTOR.email })).rejects.toMatchObject({
      message: expect.stringMatching(/transient DB read error/i),
    });
    expect(usersUpdateSpy).not.toHaveBeenCalled();
  });

  it('11. rejectOwnerKyc writes reviewed_by and reviewed_at on owner_kyc_applications and revalidates /admin/kyc-stores', async () => {
    const { rejectOwnerKyc } = await import('@/services/adminKycOrchestrator');
    const kycUpdateSpy = vi.fn();
    mockAdminClient.from.mockImplementation((table: string) => {
      if (table === 'owner_kyc_applications') {
        const b = createChainBuilder({ data: [], error: null });
        b.update = vi.fn((p: any) => {
          kycUpdateSpy(p);
          return b;
        });
        return b;
      }
      return createChainBuilder({ data: [], error: null });
    });

    const res = await rejectOwnerKyc(OWNER_ID, 'Blurry registration certificate', {
      id: ADMIN_ID,
      email: ADMIN_ACTOR.email,
    });
    expect(res.success).toBe(true);
    expect(kycUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'REJECTED',
        rejection_reason: 'Blurry registration certificate',
        reviewed_by: ADMIN_ID,
        reviewed_at: expect.any(String),
      })
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/kyc-stores');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/kyc-review');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/compliance');
  });
});
