// __tests__/compliance/admin-and-gates.test.ts
// Comprehensive Unit & Integration Test Suite for Admin Review, Action Endpoints, and Compliance Gates
// Requirements tested:
// 1. Admin endpoints reject non-admin users with 401 / 403.
// 2. Admin action creates append-only decision and verification event rows without overwriting.
// 3. Admin action rejects missing or empty reason with 400.
// 4. Signed URLs generated with short expiration (60-300s TTL).
// 5. Listing activation gate blocks unapproved owners, missing state GSTIN, or unverified bank/consents.
// 6. Listing activation gate allows compliant owners.
// 7. Checkout gate validates compliance rules before payment processing.
// 8. Feature flag disables gates gracefully (legacy mode).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { generateTestJWT } from '../helpers/mockHarness';

const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

// Handlers & Gates under test
import { GET as getQueueHandler } from '@/app/api/admin/compliance/queue/route';
import { GET as getOwnerDetailHandler } from '@/app/api/admin/compliance/[ownerId]/route';
import { POST as postActionHandler } from '@/app/api/admin/compliance/[ownerId]/action/route';
import { POST as postDocumentUrlHandler } from '@/app/api/admin/compliance/document-url/route';
import {
  evaluateListingActivationGate,
  evaluateCheckoutGate,
  resolveListingStateCode,
} from '@/lib/compliance/gates';
import { getComplianceFeatureFlags } from '@/lib/compliance/featureFlags';

// Mock IDs
const ADMIN_USER_ID = '99999999-aaaa-bbbb-cccc-999999999999';
const RENTER_USER_ID = '11111111-2222-3333-4444-555555555555';
const TEST_OWNER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const TEST_DOC_ID = 'dddddddd-1111-2222-3333-444444444444';
const TEST_LISTING_ID = 'llllllll-1111-2222-3333-444444444444';

// In-Memory Database Store for testing
interface InMemoryStore {
  users: any[];
  owner_accounts: any[];
  owner_compliance_decisions: any[];
  owner_tax_profiles: any[];
  owner_gst_registrations: any[];
  owner_supply_states: any[];
  owner_turnover_declarations: any[];
  owner_bank_accounts: any[];
  owner_collection_arrangements: any[];
  owner_documents: any[];
  kyc_document_access_logs: any[];
  owner_consents: any[];
  owner_kyc_cases: any[];
  owner_verification_events: any[];
  owner_verification_results: any[];
  owner_addresses: any[];
  listings: any[];
  bookings: any[];
}

let store: InMemoryStore;

function resetStore() {
  store = {
    users: [
      {
        id: ADMIN_USER_ID,
        full_name: 'Admin Officer',
        email: 'admin@gorentals.com',
        user_type: 'ADMIN',
      },
      {
        id: RENTER_USER_ID,
        full_name: 'Regular Renter',
        email: 'renter@example.com',
        user_type: 'RENTER',
      },
    ],
    owner_accounts: [
      {
        id: TEST_OWNER_ID,
        user_id: 'owner-user-123',
        legal_name: 'Enterprise Rentals India',
        trade_name: 'GoRentls Fleet',
        legal_entity_type: 'PRIVATE_LIMITED',
        onboarding_status: 'SUBMITTED',
        marketplace_status: 'REVIEW_REQUIRED',
        phone: '+919999999999',
        email: 'fleet@enterprise.com',
        created_at: new Date('2026-01-01T00:00:00Z').toISOString(),
        updated_at: new Date('2026-01-01T00:00:00Z').toISOString(),
      },
    ],
    owner_compliance_decisions: [
      {
        id: 'dec-1111',
        owner_id: TEST_OWNER_ID,
        derived_segment: 'GST_REGISTERED_PROPRIETOR',
        decision: 'MANUAL_REVIEW_REQUIRED',
        facts_snapshot: { initial: true },
        reasons: ['Initial submission pending review'],
        rule_version: '1.0.0',
        effective_from: new Date('2026-01-01T00:00:00Z').toISOString(),
        effective_to: null,
        decided_by: null,
        created_at: new Date('2026-01-01T00:00:00Z').toISOString(),
      },
    ],
    owner_tax_profiles: [
      {
        id: 'tax-1111',
        owner_id: TEST_OWNER_ID,
        pan_ciphertext: 'enc_pan_val',
        pan_hash: 'hash_pan_val',
        pan_last4: '1234',
        pan_holder_name: 'Enterprise Rentals India',
        is_verified: true,
        effective_from: new Date('2026-01-01T00:00:00Z').toISOString(),
        effective_to: null,
        created_at: new Date('2026-01-01T00:00:00Z').toISOString(),
      },
    ],
    owner_gst_registrations: [
      {
        id: 'gst-1111',
        owner_id: TEST_OWNER_ID,
        gstin: '36ABCDE1234F1Z5',
        state_code: '36',
        legal_business_name: 'Enterprise Rentals India',
        tax_regime: 'REGULAR',
        verification_status: 'VERIFIED',
        is_primary_for_state: true,
      },
    ],
    owner_supply_states: [
      {
        id: 'supply-1111',
        owner_id: TEST_OWNER_ID,
        state_code: '36',
        state_name: 'Telangana',
        is_active: true,
        effective_to: null,
      },
    ],
    owner_turnover_declarations: [],
    owner_bank_accounts: [
      {
        id: 'bank-1111',
        owner_id: TEST_OWNER_ID,
        account_number_last4: '7890',
        ifsc_code: 'HDFC0001234',
        bank_name: 'HDFC Bank',
        branch_name: 'Hyderabad Central',
        account_holder_name: 'Enterprise Rentals India',
        account_type: 'CURRENT',
        verification_status: 'VERIFIED',
        is_default: true,
        verified_at: new Date('2026-01-01T00:00:00Z').toISOString(),
      },
    ],
    owner_collection_arrangements: [
      {
        id: 'arr-1111',
        owner_id: TEST_OWNER_ID,
        requested_model: 'DIRECT_PAYOUT',
        effective_model: 'DIRECT_PAYOUT',
        collection_status: 'ACTIVE',
        payment_provider: 'RAZORPAY',
        provider_account_id: 'acc_rzp_12345',
        agreement_consent_id: 'consent-1111',
      },
    ],
    owner_documents: [
      {
        id: TEST_DOC_ID,
        owner_id: TEST_OWNER_ID,
        document_type: 'GST_CERTIFICATE',
        file_name: 'gst_cert.pdf',
        storage_bucket: 'owner-compliance-documents',
        storage_path: `${TEST_OWNER_ID}/11111111-2222-3333-4444-555555555555.pdf`,
        file_size_bytes: 102400,
        mime_type: 'application/pdf',
        sha256: 'a'.repeat(64),
        status: 'VERIFIED',
        created_at: new Date('2026-01-01T00:00:00Z').toISOString(),
      },
    ],
    owner_consents: [
      {
        id: 'consent-1111',
        owner_id: TEST_OWNER_ID,
        consent_type: 'COLLECTION_ARRANGEMENT',
        document_version: '1.0.0',
        document_hash: 'hash_val',
        agreed_at: new Date('2026-01-01T00:00:00Z').toISOString(),
      },
    ],
    owner_kyc_cases: [
      {
        id: 'kyc-1111',
        owner_id: TEST_OWNER_ID,
        case_status: 'APPROVED',
        risk_score: 0,
      },
    ],
    owner_verification_events: [],
    kyc_document_access_logs: [],
    owner_verification_results: [
      {
        id: 'verif-1111',
        owner_id: TEST_OWNER_ID,
        verification_type: 'GSTIN',
        provider: 'SANDBOX',
        reference_id: 'ref-111',
        status: 'SUCCESS',
        provider_snapshot: { legalName: 'Enterprise Rentals India' },
        verified_at: new Date('2026-01-01T00:00:00Z').toISOString(),
      },
    ],
    owner_addresses: [
      {
        id: 'addr-1111',
        owner_id: TEST_OWNER_ID,
        address_type: 'REGISTERED',
        line1: '123 Tech Park',
        city: 'Hyderabad',
        state_code: '36',
        state_name: 'Telangana',
        postal_code: '500081',
      },
    ],
    listings: [
      {
        id: TEST_LISTING_ID,
        owner_id: TEST_OWNER_ID,
        title: 'Toyota Innova Crysta',
        state: '36',
        location: 'Hyderabad, Telangana',
        payment_model: 'OWNER_COLLECTS',
        is_published: true,
        is_available: true,
        status: 'active',
      },
    ],
    bookings: [],
  };
}

// Query builder mock
function createQueryBuilder(table: string) {
  const currentFilters: Record<string, any> = {};
  const inFilters: Record<string, any[]> = {};
  const inConditions: Array<{ col: string; list: any[] }> = [];
  const neqFilters: Record<string, any> = {};
  const neqConditions: Array<{ col: string; val: any }> = [];
  const isFilters: Record<string, any> = {};
  let isNullColumn: string | null = null;
  let orCondition: string | null = null;

  const getFilteredData = () => {
    const records = (store as any)[table] || [];
    return records.filter((item: any) => {
      // eq filters
      const matchesEq = Object.entries(currentFilters).every(([k, v]) => item[k] === v);

      // in filters
      const matchesInDict = Object.entries(inFilters).every(([k, list]) => list.includes(item[k]));
      const matchesInCond = inConditions.length === 0 || inConditions.every(({ col, list }) => list.includes(item[col]));

      // neq filters
      const matchesNeqDict = Object.entries(neqFilters).every(([k, v]) => item[k] !== v);
      const matchesNeqCond = neqConditions.length === 0 || neqConditions.every(({ col, val }) => item[col] !== val);

      // is null filter
      const matchesNull = isNullColumn ? item[isNullColumn] == null : true;
      const matchesIs = Object.entries(isFilters).every(([col, val]) => {
        if (val === null || val === undefined) return item[col] == null;
        return item[col] === val;
      });

      // or condition
      let matchesOr = true;
      if (orCondition) {
        // e.g. "id.eq.val,user_id.eq.val"
        const parts = orCondition.split(',');
        matchesOr = parts.some((p) => {
          const match = p.match(/^([a-z_]+)\.eq\.(.*)$/);
          if (match) {
            const [, col, val] = match;
            return item[col] === val;
          }
          return false;
        });
      }

      return matchesEq && matchesInDict && matchesInCond && matchesNeqDict && matchesNeqCond && matchesNull && matchesIs && matchesOr;
    });
  };

  const builder: any = {
    select: vi.fn(() => builder),
    insert: vi.fn((rowOrRows: any) => {
      const rows = Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows];
      const inserted = rows.map((r) => ({
        id: r.id || `mock-${Date.now()}-${Math.random()}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...r,
      }));
      (store as any)[table].push(...inserted);

      return {
        select: vi.fn(() => ({
          single: vi.fn(async () => ({ data: inserted[0], error: null })),
          maybeSingle: vi.fn(async () => ({ data: inserted[0], error: null })),
          then: (resolve: any, reject: any) =>
            Promise.resolve({ data: inserted, error: null }).then(resolve, reject),
          catch: (reject: any) =>
            Promise.resolve({ data: inserted, error: null }).catch(reject),
          finally: (callback: any) =>
            Promise.resolve({ data: inserted, error: null }).finally(callback),
        })),
        then: (resolve: any, reject: any) =>
          Promise.resolve({ data: inserted, error: null }).then(resolve, reject),
        catch: (reject: any) =>
          Promise.resolve({ data: inserted, error: null }).catch(reject),
        finally: (callback: any) =>
          Promise.resolve({ data: inserted, error: null }).finally(callback),
      };
    }),
    update: vi.fn((patch: any) => {
      let executedResult: any[] | null = null;
      const applyPatch = () => {
        if (executedResult !== null) return executedResult;
        const targets = getFilteredData();
        targets.forEach((t: any) => {
          Object.assign(t, patch);
        });
        executedResult = targets;
        return targets;
      };

      const updateBuilder: any = {
        eq: vi.fn((col: string, val: any) => {
          currentFilters[col] = val;
          return updateBuilder;
        }),
        in: vi.fn((col: string, list: any[]) => {
          inFilters[col] = list;
          inConditions.push({ col, list });
          return updateBuilder;
        }),
        neq: vi.fn((col: string, val: any) => {
          neqFilters[col] = val;
          neqConditions.push({ col, val });
          return updateBuilder;
        }),
        is: vi.fn((colNull: string, val?: any) => {
          if (val === undefined || val === null) {
            isNullColumn = colNull;
            isFilters[colNull] = null;
          } else {
            isFilters[colNull] = val;
          }
          return updateBuilder;
        }),
        order: vi.fn(() => updateBuilder),
        limit: vi.fn(() => updateBuilder),
        select: vi.fn(() => updateBuilder),
        single: vi.fn(async () => {
          const targets = applyPatch();
          const data = targets[0] || null;
          return { data, error: data ? null : { message: 'Not found' } };
        }),
        maybeSingle: vi.fn(async () => {
          const targets = applyPatch();
          const data = targets[0] || null;
          return { data, error: null };
        }),
        then: (resolve: any, reject: any) => {
          const targets = applyPatch();
          return Promise.resolve({ data: targets, error: null }).then(resolve, reject);
        },
        catch: (reject: any) => {
          const targets = applyPatch();
          return Promise.resolve({ data: targets, error: null }).catch(reject);
        },
        finally: (callback: any) => {
          const targets = applyPatch();
          return Promise.resolve({ data: targets, error: null }).finally(callback);
        },
      };
      return updateBuilder;
    }),
    eq: vi.fn((col: string, val: any) => {
      currentFilters[col] = val;
      return builder;
    }),
    in: vi.fn((col: string, list: any[]) => {
      inFilters[col] = list;
      inConditions.push({ col, list });
      return builder;
    }),
    neq: vi.fn((col: string, val: any) => {
      neqFilters[col] = val;
      neqConditions.push({ col, val });
      return builder;
    }),
    is: vi.fn((col: string, val?: any) => {
      if (val === undefined || val === null) {
        isNullColumn = col;
        isFilters[col] = null;
      } else {
        isFilters[col] = val;
      }
      return builder;
    }),
    or: vi.fn((cond: string) => {
      orCondition = cond;
      return builder;
    }),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    single: vi.fn(async () => {
      const data = getFilteredData()[0] || null;
      return { data, error: data ? null : { message: 'Not found' } };
    }),
    maybeSingle: vi.fn(async () => {
      const data = getFilteredData()[0] || null;
      return { data, error: null };
    }),
    then: (resolve: any, reject: any) => {
      return Promise.resolve({ data: getFilteredData(), error: null }).then(resolve, reject);
    },
    catch: (reject: any) => {
      return Promise.resolve({ data: getFilteredData(), error: null }).catch(reject);
    },
    finally: (callback: any) => {
      return Promise.resolve({ data: getFilteredData(), error: null }).finally(callback);
    },
  };

  return builder;
}

// Mock Supabase Admin Client
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: vi.fn((table: string) => createQueryBuilder(table)),
    storage: {
      from: vi.fn((bucket: string) => ({
        createSignedUrl: vi.fn(async (path: string, expiresIn: number) => {
          return {
            data: { signedUrl: `https://storage.gorentals.test/${bucket}/${path}?token=signed&exp=${expiresIn}` },
            error: null,
          };
        }),
      })),
    },
  })),
}));

// Mock rate limiter
vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({ isBlocked: false })),
}));

// Helper to create mock NextRequest
function createRequest(
  url: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: any;
  } = {}
): NextRequest {
  const { method = 'GET', headers = {}, body } = options;
  const initHeaders: Record<string, string> = {
    'content-type': 'application/json',
    ...headers,
  };

  if (initHeaders['x-user-id'] && !initHeaders['authorization'] && !initHeaders['Authorization']) {
    const role = (initHeaders['x-user-role'] || 'RENTER').replace(/^ROLE_/, '').toUpperCase();
    const token = generateTestJWT(
      { sub: initHeaders['x-user-id'], role, userType: role as any, email: 'admin@example.com' },
      TEST_SECRET
    );
    initHeaders['Authorization'] = 'Bearer ' + token;
  }

  const init: any = {
    method,
    headers: initHeaders,
  };
  if (body) {
    init.body = JSON.stringify(body);
  }
  return new NextRequest(new URL(url, 'http://localhost:3000'), init);
}

describe('Admin Compliance Review & Gates Suite', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
    vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
    vi.stubEnv('COMPLIANCE_ENCRYPTION_KEY', 'test_compliance_encryption_key_32bytes_min_length_value!');
    vi.stubEnv('OWNER_COMPLIANCE_ONBOARDING', 'true');
    delete process.env.FEATURE_OWNER_COMPLIANCE_ONBOARDING;
    delete process.env.FEATURE_PLATFORM_COLLECTION;
  });

  afterEach(() => {
    delete process.env.OWNER_COMPLIANCE_ONBOARDING;
    delete process.env.FEATURE_OWNER_COMPLIANCE_ONBOARDING;
    delete process.env.FEATURE_PLATFORM_COLLECTION;
  });

  describe('1. Admin Authorization & Security Guards', () => {
    it('rejects unauthenticated requests to /queue with 401', async () => {
      const req = createRequest('/api/admin/compliance/queue');
      const res = await getQueueHandler(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toMatch(/Unauthorized/i);
    });

    it('rejects non-admin (renter) caller to /queue with 403', async () => {
      const req = createRequest('/api/admin/compliance/queue', {
        headers: {
          'x-user-id': RENTER_USER_ID,
          'x-user-role': 'RENTER',
        },
      });
      const res = await getQueueHandler(req);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toMatch(/Forbidden|Administrative/i);
    });

    it('allows verified admin caller to fetch queue', async () => {
      const req = createRequest('/api/admin/compliance/queue', {
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
      });
      const res = await getQueueHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(Array.isArray(json.queue)).toBe(true);
      expect(json.queue.length).toBe(1);
      expect(json.queue[0].ownerId).toBe(TEST_OWNER_ID);
      expect(json.queue[0].proposedDecision).toBeDefined();
      expect(json.queue[0].proposedDecision.decision).toBe('APPROVED');
    });
  });

  describe('2. Owner Detail & Private Document Previews', () => {
    it('returns comprehensive owner details with masked tax and bank numbers', async () => {
      const req = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}`, {
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
      });
      const res = await getOwnerDetailHandler(req, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.owner.id).toBe(TEST_OWNER_ID);
      expect(json.registeredAddress).toBeDefined();
      expect(json.registeredAddress.state_code).toBe('36');
      expect(json.currentTaxProfile.pan_last4).toBe('1234');
      expect(json.bankAccounts[0].account_number_last4).toBe('7890');
      expect(json.gstRegistrations[0].provider_snapshot).toBeDefined();
      // Assert no plaintext leaked
      expect(json.currentTaxProfile.pan_ciphertext).toBeUndefined();
      expect(json.bankAccounts[0].account_number_ciphertext).toBeUndefined();
      // Assert signed URL returned for uploaded document
      expect(json.documents.length).toBe(1);
      expect(json.documents[0].signedUrl).toContain('owner-compliance-documents');
    });

    it('generates short-lived signed URLs for documents (default TTL between 60-300s)', async () => {
      const req = createRequest('/api/admin/compliance/document-url', {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          documentId: TEST_DOC_ID,
          expiresInSeconds: 150,
        },
      });
      const res = await postDocumentUrlHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.expiresInSeconds).toBe(150);
      expect(json.signedUrl).toContain('exp=150');
    });

    it('rejects document preview request when owner record is missing', async () => {
      store.owner_accounts = [];
      const req = createRequest('/api/admin/compliance/document-url', {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          documentId: TEST_DOC_ID,
        },
      });
      const res = await postDocumentUrlHandler(req);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toMatch(/Owner associated with document does not exist/i);
    });
  });

  describe('3. Append-Only Admin Compliance Action', () => {
    it('rejects action request with missing reason with 400', async () => {
      const req = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}/action`, {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          action: 'approve',
          reason: '   ', // whitespace only
        },
      });
      const res = await postActionHandler(req, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toMatch(/Mandatory non-empty reason/i);
    });

    it('executes APPROVE action: creates new decision, audit event, and updates owner status without overwriting', async () => {
      const initialDecisionsCount = store.owner_compliance_decisions.length;
      const initialEventsCount = store.owner_verification_events.length;

      const req = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}/action`, {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          action: 'approve',
          reason: 'All statutory documents and Telangana GSTIN verified against official registry.',
        },
      });

      const res = await postActionHandler(req, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.decision).toBe('APPROVED');
      expect(json.onboardingStatus).toBe('APPROVED');
      expect(json.marketplaceStatus).toBe('ACTIVE');

      // Verify append-only semantics in database store:
      // 1. Previous decision was retired with effective_to set, not deleted or replaced
      const prevDecision = store.owner_compliance_decisions.find((d) => d.id === 'dec-1111');
      expect(prevDecision.effective_to).not.toBeNull();

      // 2. A new decision row was inserted
      expect(store.owner_compliance_decisions.length).toBe(initialDecisionsCount + 1);
      const newDecision = store.owner_compliance_decisions.find((d) => d.effective_to === null);
      expect(newDecision.decision).toBe('APPROVED');
      expect(newDecision.decided_by).toBe(ADMIN_USER_ID);

      // 3. New audit event was appended
      expect(store.owner_verification_events.length).toBe(initialEventsCount + 1);
      const event = store.owner_verification_events[0];
      expect(event.event_type).toBe('ADMIN_COMPLIANCE_APPROVED');
      expect(event.actor_type).toBe('ADMIN');
      expect(event.actor_id).toBe(ADMIN_USER_ID);

      // 4. Owner account status was updated
      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      expect(owner.onboarding_status).toBe('APPROVED');
      expect(owner.marketplace_status).toBe('ACTIVE');

      // 5. KYC case was synchronized to APPROVED
      const kycCase = store.owner_kyc_cases.find((k) => k.owner_id === TEST_OWNER_ID);
      expect(kycCase?.case_status).toBe('APPROVED');
      expect(kycCase?.reviewer_id).toBe(ADMIN_USER_ID);
    });

    it('executes REJECT action: creates new decision, audit event, and suspends marketplace status', async () => {
      const req = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}/action`, {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          action: 'reject',
          reason: 'Company registration certificate does not match registered GSTIN business name.',
        },
      });

      const res = await postActionHandler(req, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.decision).toBe('REJECTED');
      expect(json.onboardingStatus).toBe('REJECTED');
      expect(json.marketplaceStatus).toBe('SUSPENDED');

      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      expect(owner.onboarding_status).toBe('REJECTED');
      expect(owner.marketplace_status).toBe('SUSPENDED');

      // KYC case was synchronized to REJECTED
      const kycCase = store.owner_kyc_cases.find((k) => k.owner_id === TEST_OWNER_ID);
      expect(kycCase?.case_status).toBe('REJECTED');
      expect(kycCase?.reviewer_id).toBe(ADMIN_USER_ID);
    });

    it('successfully updates owner_documents and owner_kyc_cases during approve action without throwing warnings', async () => {
      const warnSpy = vi.spyOn(console, 'warn');

      // Populate owner_documents with statuses: PENDING_UPLOAD, UPLOADED, VERIFYING, and unrelated doc
      store.owner_documents = [
        {
          id: 'doc-pending-upload',
          owner_id: TEST_OWNER_ID,
          document_type: 'PAN_CARD',
          status: 'PENDING_UPLOAD',
        },
        {
          id: 'doc-uploaded',
          owner_id: TEST_OWNER_ID,
          document_type: 'GST_CERTIFICATE',
          status: 'UPLOADED',
        },
        {
          id: 'doc-verifying',
          owner_id: TEST_OWNER_ID,
          document_type: 'CANCELLED_CHEQUE',
          status: 'VERIFYING',
        },
        {
          id: 'doc-other-owner',
          owner_id: 'other-owner-id',
          document_type: 'GST_CERTIFICATE',
          status: 'UPLOADED',
        },
      ];

      // Populate owner_kyc_cases
      store.owner_kyc_cases = [
        {
          id: 'kyc-1111',
          owner_id: TEST_OWNER_ID,
          case_status: 'UNDER_REVIEW',
          reviewer_id: null,
          review_notes: null,
          reviewed_at: null,
        },
      ];

      const approveReason = 'All documents and registration details successfully verified.';
      const req = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}/action`, {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          action: 'approve',
          reason: approveReason,
        },
      });

      const res = await postActionHandler(req, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(res.status).toBe(200);

      // Assert no warnings were logged from KYC/document sync
      const kycDocWarnings = warnSpy.mock.calls.filter((call) =>
        call.some((arg) => typeof arg === 'string' && arg.includes('KYC/document sync warning'))
      );
      expect(kycDocWarnings).toHaveLength(0);

      // Assert owner_documents were updated to VERIFIED for TEST_OWNER_ID
      const docPending = store.owner_documents.find((d) => d.id === 'doc-pending-upload');
      const docUploaded = store.owner_documents.find((d) => d.id === 'doc-uploaded');
      const docVerifying = store.owner_documents.find((d) => d.id === 'doc-verifying');
      const otherDoc = store.owner_documents.find((d) => d.id === 'doc-other-owner');

      expect(docPending?.status).toBe('VERIFIED');
      expect(docUploaded?.status).toBe('VERIFIED');
      expect(docVerifying?.status).toBe('VERIFIED');
      expect(otherDoc?.status).toBe('UPLOADED'); // Unrelated owner document unchanged

      // Assert owner_kyc_cases was updated
      const kycCase = store.owner_kyc_cases.find((k) => k.owner_id === TEST_OWNER_ID);
      expect(kycCase?.case_status).toBe('APPROVED');
      expect(kycCase?.reviewer_id).toBe(ADMIN_USER_ID);
      expect(kycCase?.review_notes).toBe(approveReason);
      expect(kycCase?.reviewed_at).toBeDefined();

      warnSpy.mockRestore();
    });

    it('successfully updates owner_documents and owner_kyc_cases during reject action without throwing warnings', async () => {
      const warnSpy = vi.spyOn(console, 'warn');

      // Populate owner_documents with:
      // - VERIFIED doc for owner (should remain VERIFIED)
      // - UPLOADED doc for owner (should be REJECTED)
      // - VERIFYING doc for owner (should be REJECTED)
      // - UPLOADED doc for another owner (should remain untouched)
      store.owner_documents = [
        {
          id: 'doc-already-verified',
          owner_id: TEST_OWNER_ID,
          document_type: 'PAN_CARD',
          status: 'VERIFIED',
        },
        {
          id: 'doc-unverified',
          owner_id: TEST_OWNER_ID,
          document_type: 'GST_CERTIFICATE',
          status: 'UPLOADED',
        },
        {
          id: 'doc-verifying',
          owner_id: TEST_OWNER_ID,
          document_type: 'BANK_STATEMENT',
          status: 'VERIFYING',
        },
        {
          id: 'doc-other-owner',
          owner_id: 'other-owner-id',
          document_type: 'GST_CERTIFICATE',
          status: 'UPLOADED',
        },
      ];

      // Populate owner_kyc_cases
      store.owner_kyc_cases = [
        {
          id: 'kyc-2222',
          owner_id: TEST_OWNER_ID,
          case_status: 'UNDER_REVIEW',
          reviewer_id: null,
          review_notes: null,
          reviewed_at: null,
        },
      ];

      const rejectReason = 'GST registration certificate name mismatch against official records.';
      const req = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}/action`, {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          action: 'reject',
          reason: rejectReason,
        },
      });

      const res = await postActionHandler(req, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(res.status).toBe(200);

      // Assert no warnings were logged from KYC/document sync
      const kycDocWarnings = warnSpy.mock.calls.filter((call) =>
        call.some((arg) => typeof arg === 'string' && arg.includes('KYC/document sync warning'))
      );
      expect(kycDocWarnings).toHaveLength(0);

      // Assert non-verified documents were updated to REJECTED with rejection_reason
      const verifiedDoc = store.owner_documents.find((d) => d.id === 'doc-already-verified');
      const unverifiedDoc = store.owner_documents.find((d) => d.id === 'doc-unverified');
      const verifyingDoc = store.owner_documents.find((d) => d.id === 'doc-verifying');
      const otherDoc = store.owner_documents.find((d) => d.id === 'doc-other-owner');

      expect(verifiedDoc?.status).toBe('VERIFIED');
      expect(unverifiedDoc?.status).toBe('REJECTED');
      expect(unverifiedDoc?.rejection_reason).toBe(rejectReason);
      expect(verifyingDoc?.status).toBe('REJECTED');
      expect(verifyingDoc?.rejection_reason).toBe(rejectReason);
      expect(otherDoc?.status).toBe('UPLOADED'); // Other owner document remains untouched

      // Assert owner_kyc_cases was updated to REJECTED
      const kycCase = store.owner_kyc_cases.find((k) => k.owner_id === TEST_OWNER_ID);
      expect(kycCase?.case_status).toBe('REJECTED');
      expect(kycCase?.reviewer_id).toBe(ADMIN_USER_ID);
      expect(kycCase?.review_notes).toBe(rejectReason);
      expect(kycCase?.reviewed_at).toBeDefined();

      warnSpy.mockRestore();
    });

    it('successfully updates owner_kyc_cases during request_info and suspend actions without modifying verified documents', async () => {
      const warnSpy = vi.spyOn(console, 'warn');

      store.owner_documents = [
        {
          id: 'doc-verified-keep',
          owner_id: TEST_OWNER_ID,
          document_type: 'GST_CERTIFICATE',
          status: 'VERIFIED',
        },
      ];

      store.owner_kyc_cases = [
        {
          id: 'kyc-3333',
          owner_id: TEST_OWNER_ID,
          case_status: 'SUBMITTED',
          reviewer_id: null,
          review_notes: null,
          reviewed_at: null,
        },
      ];

      // 1. Test request_info
      const reqInfo = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}/action`, {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          action: 'request_info',
          reason: 'Please upload clearer copy of registered business GST certificate.',
        },
      });

      const resInfo = await postActionHandler(reqInfo, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(resInfo.status).toBe(200);

      const kycInfo = store.owner_kyc_cases.find((k) => k.owner_id === TEST_OWNER_ID);
      expect(kycInfo?.case_status).toBe('MANUAL_REVIEW');
      expect(kycInfo?.reviewer_id).toBe(ADMIN_USER_ID);
      expect(kycInfo?.review_notes).toBe('Please upload clearer copy of registered business GST certificate.');
      expect(store.owner_documents[0].status).toBe('VERIFIED'); // untouched

      // 2. Test suspend
      const reqSuspend = createRequest(`/api/admin/compliance/${TEST_OWNER_ID}/action`, {
        method: 'POST',
        headers: {
          'x-user-id': ADMIN_USER_ID,
          'x-user-role': 'ADMIN',
        },
        body: {
          action: 'suspend',
          reason: 'Regulatory suspension triggered by admin compliance audit.',
        },
      });

      const resSuspend = await postActionHandler(reqSuspend, { params: Promise.resolve({ ownerId: TEST_OWNER_ID }) });
      expect(resSuspend.status).toBe(200);

      const kycSuspend = store.owner_kyc_cases.find((k) => k.owner_id === TEST_OWNER_ID);
      expect(kycSuspend?.case_status).toBe('REJECTED');
      expect(kycSuspend?.reviewer_id).toBe(ADMIN_USER_ID);
      expect(kycSuspend?.review_notes).toBe('Regulatory suspension triggered by admin compliance audit.');
      expect(store.owner_documents[0].status).toBe('VERIFIED'); // untouched

      const kycWarnings = warnSpy.mock.calls.filter((call) =>
        call.some((arg) => typeof arg === 'string' && arg.includes('KYC/document sync warning'))
      );
      expect(kycWarnings).toHaveLength(0);

      warnSpy.mockRestore();
    });
  });

  describe('4. Listing Activation Compliance Gate', () => {
    it('blocks listing activation if owner onboarding is not APPROVED', async () => {
      // Owner is currently SUBMITTED
      const gate = await evaluateListingActivationGate(TEST_OWNER_ID, '36');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/must be APPROVED/i);
    });

    it('blocks listing activation if owner is GST registered but has no verified GSTIN for listing state', async () => {
      // Set owner to APPROVED and active decision to APPROVED
      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      owner.onboarding_status = 'APPROVED';
      owner.marketplace_status = 'ACTIVE';

      store.owner_compliance_decisions[0].decision = 'APPROVED';
      store.owner_compliance_decisions[0].derived_segment = 'GST_REGISTERED_PROPRIETOR';

      // Listing state is Karnataka ('29'), but owner only has Telangana ('36') GSTIN
      const gate = await evaluateListingActivationGate(TEST_OWNER_ID, '29');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/no active verified GSTIN for listing state 29/i);
    });

    it('allows listing activation when owner is APPROVED with matching verified state GSTIN', async () => {
      // Set owner to APPROVED
      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      owner.onboarding_status = 'APPROVED';
      owner.marketplace_status = 'ACTIVE';

      store.owner_compliance_decisions[0].decision = 'APPROVED';

      // Listing state is Telangana ('36')
      const gate = await evaluateListingActivationGate(TEST_OWNER_ID, '36');
      expect(gate.allowed).toBe(true);
    });

    it('resolves compound location names and abbreviations correctly', () => {
      expect(resolveListingStateCode('Bangalore, Karnataka')).toBe('29');
      expect(resolveListingStateCode('Mumbai, Maharashtra')).toBe('27');
      expect(resolveListingStateCode('New Delhi, DL')).toBe('07');
      expect(resolveListingStateCode('Chennai, Tamil Nadu')).toBe('33');
      expect(resolveListingStateCode('36')).toBe('36');
      expect(resolveListingStateCode(null)).toBe('36');
    });

    it('blocks listing activation if a KYC document is rejected', async () => {
      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      owner.onboarding_status = 'APPROVED';
      owner.marketplace_status = 'ACTIVE';
      store.owner_compliance_decisions[0].decision = 'APPROVED';

      // Mark document as REJECTED
      store.owner_documents[0].status = 'REJECTED';

      const gate = await evaluateListingActivationGate(TEST_OWNER_ID, '36');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/rejected/i);
    });

    it('blocks listing activation if KYC case is rejected', async () => {
      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      owner.onboarding_status = 'APPROVED';
      owner.marketplace_status = 'ACTIVE';
      store.owner_compliance_decisions[0].decision = 'APPROVED';

      // Mark KYC case as REJECTED
      store.owner_kyc_cases[0].case_status = 'REJECTED';

      const gate = await evaluateListingActivationGate(TEST_OWNER_ID, '36');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/rejected by administration/i);
    });

    it('bypasses listing gate when OWNER_COMPLIANCE_ONBOARDING feature flag is disabled', async () => {
      vi.stubEnv('OWNER_COMPLIANCE_ONBOARDING', 'false');
      vi.stubEnv('FEATURE_OWNER_COMPLIANCE_ONBOARDING', 'false');

      // Owner is unapproved, but flag is off
      const gate = await evaluateListingActivationGate(TEST_OWNER_ID, '36');
      expect(gate.allowed).toBe(true);
    });

    it('honors canonical OWNER_COMPLIANCE_ONBOARDING environment variable without FEATURE_ prefix', () => {
      vi.stubEnv('OWNER_COMPLIANCE_ONBOARDING', 'false');
      expect(getComplianceFeatureFlags().OWNER_COMPLIANCE_ONBOARDING).toBe(false);

      vi.stubEnv('OWNER_COMPLIANCE_ONBOARDING', 'true');
      expect(getComplianceFeatureFlags().OWNER_COMPLIANCE_ONBOARDING).toBe(true);
    });
  });

  describe('5. Checkout Compliance Gate', () => {
    it('blocks checkout payment processing if owner is not approved', async () => {
      // Owner status SUBMITTED
      const gate = await evaluateCheckoutGate({
        ownerId: TEST_OWNER_ID,
        listingId: TEST_LISTING_ID,
        listingStateCode: '36',
        paymentModel: 'OWNER_COLLECTS',
      });
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/Checkout blocked/i);
    });

    it('blocks checkout for platform collection if collection arrangement is missing bank verification', async () => {
      // Approve owner
      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      owner.onboarding_status = 'APPROVED';
      owner.marketplace_status = 'ACTIVE';
      store.owner_compliance_decisions[0].decision = 'APPROVED';

      // Remove bank verification
      store.owner_bank_accounts = [];

      const gate = await evaluateCheckoutGate({
        ownerId: TEST_OWNER_ID,
        listingId: TEST_LISTING_ID,
        listingStateCode: '36',
        paymentModel: 'GORENTLS_COLLECTS',
      });
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/bank account/i);
    });

    it('allows checkout when all compliance gate conditions are satisfied', async () => {
      // Approve owner
      const owner = store.owner_accounts.find((o) => o.id === TEST_OWNER_ID);
      owner.onboarding_status = 'APPROVED';
      owner.marketplace_status = 'ACTIVE';
      store.owner_compliance_decisions[0].decision = 'APPROVED';

      const gate = await evaluateCheckoutGate({
        ownerId: TEST_OWNER_ID,
        listingId: TEST_LISTING_ID,
        listingStateCode: '36',
        paymentModel: 'OWNER_COLLECTS',
      });
      expect(gate.allowed).toBe(true);
    });
  });

  describe('6. Mock QueryBuilder Verification (update, in, neq, chaining & thenable semantics)', () => {
    it('supports .in() and .neq() chaining on updateBuilder with tenant isolation', async () => {
      const qb = createQueryBuilder('owner_documents');
      store.owner_documents = [
        { id: 'd1', owner_id: 'o1', status: 'PENDING' },
        { id: 'd2', owner_id: 'o1', status: 'VERIFIED' },
        { id: 'd3', owner_id: 'o2', status: 'PENDING' },
      ];

      // Update with .eq, .in
      const resIn = await qb.update({ status: 'PROCESSED' }).eq('owner_id', 'o1').in('status', ['PENDING']);
      expect(resIn.error).toBeNull();
      expect(store.owner_documents.find((d) => d.id === 'd1')?.status).toBe('PROCESSED');
      expect(store.owner_documents.find((d) => d.id === 'd2')?.status).toBe('VERIFIED');
      expect(store.owner_documents.find((d) => d.id === 'd3')?.status).toBe('PENDING');

      // Update with .eq, .neq
      const qb2 = createQueryBuilder('owner_documents');
      const resNeq = await qb2.update({ status: 'ARCHIVED' }).eq('owner_id', 'o1').neq('status', 'VERIFIED');
      expect(resNeq.error).toBeNull();
      expect(store.owner_documents.find((d) => d.id === 'd1')?.status).toBe('ARCHIVED');
      expect(store.owner_documents.find((d) => d.id === 'd2')?.status).toBe('VERIFIED');
    });

    it('applies mutation patch when select().single() and select().maybeSingle() are called on updateBuilder', async () => {
      const qbSingle = createQueryBuilder('owner_accounts');
      const resSingle = await qbSingle
        .update({ trade_name: 'Updated Single Trade' })
        .eq('id', TEST_OWNER_ID)
        .select()
        .single();

      expect(resSingle.error).toBeNull();
      expect(resSingle.data?.trade_name).toBe('Updated Single Trade');
      expect(store.owner_accounts.find((o) => o.id === TEST_OWNER_ID)?.trade_name).toBe('Updated Single Trade');

      const qbMaybe = createQueryBuilder('owner_accounts');
      const resMaybe = await qbMaybe
        .update({ trade_name: 'Updated MaybeSingle Trade' })
        .eq('id', TEST_OWNER_ID)
        .select()
        .maybeSingle();

      expect(resMaybe.error).toBeNull();
      expect(resMaybe.data?.trade_name).toBe('Updated MaybeSingle Trade');
      expect(store.owner_accounts.find((o) => o.id === TEST_OWNER_ID)?.trade_name).toBe('Updated MaybeSingle Trade');
    });

    it('safely handles .catch() and .finally() on updateBuilder and builder promises', async () => {
      let finallyRan = false;
      const qb = createQueryBuilder('owner_accounts');
      const res = await qb
        .update({ onboarding_status: 'APPROVED' })
        .eq('id', TEST_OWNER_ID)
        .catch((err: any) => ({ error: err }))
        .finally(() => {
          finallyRan = true;
        });

      expect(res.error).toBeNull();
      expect(finallyRan).toBe(true);
    });
  });
});

