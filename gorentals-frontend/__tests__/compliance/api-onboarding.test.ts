// __tests__/compliance/api-onboarding.test.ts
// Comprehensive Integration Test Suite for Server-Verified Owner Onboarding APIs
// Directives tested:
// 1. Unauthenticated requests rejected with 401.
// 2. Stale draft revision returns 409 Conflict.
// 3. Duplicate submit with same idempotency key returns stored result idempotently.
// 4. Provider failure or mismatch defaults to REVIEW_REQUIRED / MANUAL_REVIEW (does not crash).
// 5. Server rejects browser-tampered category/verification fields.
// 6. Zero plaintext storage or logging of PAN / Bank account numbers.
// 7. Pre-signed upload URLs strictly follow {owner_id}/{document_id}.{ext}.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { generateTestJWT } from '../helpers/mockHarness';

const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

// Handlers under test
import { GET as getDraftHandler, POST as postDraftHandler, PATCH as patchDraftHandler } from '@/app/api/owner/onboarding/draft/route';
import { POST as verifyGstinHandler } from '@/app/api/owner/onboarding/verify-gstin/route';
import { POST as verifyBankHandler } from '@/app/api/owner/onboarding/verify-bank/route';
import { POST as signUploadHandler } from '@/app/api/owner/onboarding/documents/sign-upload/route';
import { POST as submitHandler } from '@/app/api/owner/onboarding/submit/route';
import { GET as statusHandler } from '@/app/api/owner/onboarding/status/route';

// In-Memory Database Store for testing
interface InMemoryStore {
  users: any[];
  owner_accounts: any[];
  owner_onboarding_drafts: any[];
  owner_verification_results: any[];
  owner_bank_accounts: any[];
  owner_tax_profiles: any[];
  owner_gst_registrations: any[];
  owner_supply_states: any[];
  owner_turnover_declarations: any[];
  owner_consents: any[];
  owner_compliance_decisions: any[];
  owner_verification_events: any[];
  owner_documents: any[];
  owner_submission_idempotency: any[];
  owner_current_compliance: any[];
}

let store: InMemoryStore;

const TEST_USER_ID = '11111111-2222-3333-4444-555555555555';
const TEST_OWNER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

function resetStore() {
  store = {
    users: [
      {
        id: TEST_USER_ID,
        email: 'owner@example.com',
        user_type: 'OWNER',
        is_active: true,
      },
    ],
    owner_accounts: [
      {
        id: TEST_OWNER_ID,
        user_id: TEST_USER_ID,
        legal_name: 'Test Owner Enterprise',
        trade_name: 'Test Store',
        legal_entity_type: 'INDIVIDUAL',
        onboarding_status: 'DRAFT',
        marketplace_status: 'REVIEW_REQUIRED',
        phone: '+919876543210',
        email: 'owner@example.com',
      },
    ],
    owner_onboarding_drafts: [],
    owner_verification_results: [],
    owner_bank_accounts: [],
    owner_tax_profiles: [],
    owner_gst_registrations: [],
    owner_supply_states: [],
    owner_turnover_declarations: [],
    owner_consents: [],
    owner_compliance_decisions: [],
    owner_verification_events: [],
    owner_documents: [],
    owner_submission_idempotency: [],
    owner_current_compliance: [
      {
        owner_id: TEST_OWNER_ID,
        user_id: TEST_USER_ID,
        legal_name: 'Test Owner Enterprise',
        onboarding_status: 'DRAFT',
        marketplace_status: 'REVIEW_REQUIRED',
        pan_verified: false,
        pan_last4: null,
        primary_gstin: null,
        gst_verification_status: 'NOT_PROVIDED',
        bank_verification_status: 'NOT_PROVIDED',
        collection_model: 'OWNER_COLLECTS',
        derived_segment: 'UNREGISTERED_OWNER_COLLECTS',
        compliance_decision: 'MANUAL_REVIEW_REQUIRED',
        compliance_reasons: [],
      },
    ],
  };
}

// Mock Supabase Admin Client
function createQueryBuilder(table: string) {
  const currentFilters: Record<string, any> = {};
  let isNullColumn: string | null = null;

  const getFilteredData = () => {
    const records = (store as any)[table] || [];
    return records.filter((item: any) => {
      const matchesFilters = Object.entries(currentFilters).every(([k, v]) => item[k] === v);
      const matchesNull = isNullColumn ? item[isNullColumn] == null : true;
      return matchesFilters && matchesNull;
    });
  };

  const builder: any = {
    select: vi.fn(() => builder),
    insert: vi.fn((rowOrRows: any) => {
      const rows = Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows];

      // Enforce unique constraints
      for (const r of rows) {
        if (table === 'owner_submission_idempotency') {
          const duplicate = store.owner_submission_idempotency.some(
            (i) => i.owner_id === r.owner_id && i.idempotency_key === r.idempotency_key
          );
          if (duplicate) {
            const err = { code: '23505', message: 'Key (owner_id, idempotency_key) already exists' };
            const insertErrBuilder: any = {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: null, error: err })),
                maybeSingle: vi.fn(async () => ({ data: null, error: err })),
              })),
              then: (resolve: any, reject: any) => Promise.resolve({ data: null, error: err }).then(resolve, reject),
            };
            return insertErrBuilder;
          }
        }

        if (table === 'owner_bank_accounts' && r.is_default === true && r.verification_status === 'VERIFIED') {
          const duplicateDefault = store.owner_bank_accounts.some(
            (b) => b.owner_id === r.owner_id && b.is_default === true && b.verification_status === 'VERIFIED' && b.id !== r.id
          );
          if (duplicateDefault) {
            const err = { code: '23505', message: 'duplicate key value violates unique index uq_owner_bank_default_verified' };
            const insertErrBuilder: any = {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: null, error: err })),
                maybeSingle: vi.fn(async () => ({ data: null, error: err })),
              })),
              then: (resolve: any, reject: any) => Promise.resolve({ data: null, error: err }).then(resolve, reject),
            };
            return insertErrBuilder;
          }
        }
      }

      const inserted = rows.map((r) => ({
        id: r.id || `mock-${Date.now()}-${Math.random()}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...r,
      }));
      (store as any)[table].push(...inserted);

      const res = {
        data: Array.isArray(rowOrRows) ? inserted : inserted[0],
        error: null,
      };

      const insertBuilder: any = {
        select: vi.fn(() => ({
          single: vi.fn(async () => ({ data: inserted[0], error: null })),
          maybeSingle: vi.fn(async () => ({ data: inserted[0], error: null })),
        })),
        then: (resolve: any, reject: any) => Promise.resolve(res).then(resolve, reject),
      };

      return insertBuilder;
    }),
    update: vi.fn((patch: any) => {
      const updateBuilder: any = {
        eq: vi.fn((col: string, val: any) => {
          currentFilters[col] = val;
          return updateBuilder;
        }),
        is: vi.fn((colNull: string) => {
          isNullColumn = colNull;
          return updateBuilder;
        }),
        select: vi.fn(() => ({
          single: vi.fn(async () => {
            const matches = getFilteredData();
            const match = matches[0];
            if (match) {
              Object.assign(match, patch, { updated_at: new Date().toISOString() });
              return { data: match, error: null };
            }
            return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } };
          }),
          maybeSingle: vi.fn(async () => {
            const matches = getFilteredData();
            const match = matches[0];
            if (match) {
              Object.assign(match, patch, { updated_at: new Date().toISOString() });
            }
            return { data: match || null, error: null };
          }),
        })),
        then: (resolve: any, reject: any) => {
          const matches = getFilteredData();
          matches.forEach((m: any) => {
            Object.assign(m, patch, { updated_at: new Date().toISOString() });
          });
          return Promise.resolve({ data: matches, error: null }).then(resolve, reject);
        },
      };
      return updateBuilder;
    }),
    eq: vi.fn((col: string, val: any) => {
      currentFilters[col] = val;
      return builder;
    }),
    is: vi.fn((col: string) => {
      isNullColumn = col;
      return builder;
    }),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => {
      const matches = getFilteredData();
      return { data: matches[0] || null, error: null };
    }),
    single: vi.fn(async () => {
      const matches = getFilteredData();
      return { data: matches[0] || null, error: null };
    }),
    then: (resolve: any, reject: any) => {
      const matches = getFilteredData();
      return Promise.resolve({ data: matches, error: null }).then(resolve, reject);
    },
  };

  return builder;
}

const mockAdminClient = {
  from: vi.fn((table: string) => createQueryBuilder(table)),
  storage: {
    from: vi.fn((bucket: string) => ({
      createSignedUploadUrl: vi.fn(async (storagePath: string) => ({
        data: {
          signedUrl: `https://mock-supabase.test/storage/upload/${bucket}/${storagePath}?token=mock_signed_token`,
          token: 'mock_signed_token',
          path: storagePath,
        },
        error: null,
      })),
    })),
  },
};

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: vi.fn(() => mockAdminClient),
}));

// Mock distributed rate limiter to allow test traffic
vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({
    isBlocked: false,
    limit: 30,
    remaining: 29,
    retryAfterSeconds: 0,
  })),
}));

// Helper to construct authenticated requests
function makeAuthRequest(
  url: string,
  method: string,
  body?: any,
  options: { authenticated?: boolean; userId?: string } = { authenticated: true }
): NextRequest {
  const headers = new Headers();
  headers.set('Content-Type', 'application/json');

  if (options.authenticated !== false) {
    const uid = options.userId || TEST_USER_ID;
    const token = generateTestJWT(
      { sub: uid, email: 'owner@example.com', role: 'OWNER', userType: 'OWNER' },
      TEST_SECRET
    );
    headers.set('Authorization', `Bearer ${token}`);
  }

  const init: RequestInit = {
    method,
    headers,
  };

  if (body) {
    init.body = JSON.stringify(body);
  }

  return new NextRequest(new URL(url, 'http://localhost:3000'), init as any);
}

describe('Owner Compliance Server APIs Integration Contract', () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
    vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
    vi.stubEnv('COMPLIANCE_ENCRYPTION_KEY', 'test_compliance_encryption_key_32bytes_min_length_value!');
  });

  describe('1. Authentication Guard (Rule: 401 on Unauthenticated Requests)', () => {
    it('rejects GET /api/owner/onboarding/draft with 401 when unauthenticated', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/draft', 'GET', undefined, { authenticated: false });
      const res = await getDraftHandler(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.success).toBe(false);
    });

    it('rejects POST /api/owner/onboarding/draft with 401 when unauthenticated', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/draft', 'POST', { draftRevision: 1, data: {} }, { authenticated: false });
      const res = await postDraftHandler(req);
      expect(res.status).toBe(401);
    });

    it('rejects POST /api/owner/onboarding/verify-gstin with 401 when unauthenticated', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/verify-gstin', 'POST', { gstin: '36AAACH7409R1ZZ', stateCode: '36' }, { authenticated: false });
      const res = await verifyGstinHandler(req);
      expect(res.status).toBe(401);
    });

    it('rejects POST /api/owner/onboarding/verify-bank with 401 when unauthenticated', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', { accountNumber: '1234567890', confirmAccountNumber: '1234567890', ifsc: 'HDFC0001234', accountHolderName: 'Test' }, { authenticated: false });
      const res = await verifyBankHandler(req);
      expect(res.status).toBe(401);
    });

    it('rejects POST /api/owner/onboarding/documents/sign-upload with 401 when unauthenticated', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/documents/sign-upload', 'POST', { documentType: 'PAN_CARD', fileName: 'pan.pdf', fileSizeBytes: 1000, mimeType: 'application/pdf' }, { authenticated: false });
      const res = await signUploadHandler(req);
      expect(res.status).toBe(401);
    });

    it('rejects POST /api/owner/onboarding/submit with 401 when unauthenticated', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/submit', 'POST', {}, { authenticated: false });
      const res = await submitHandler(req);
      expect(res.status).toBe(401);
    });

    it('rejects GET /api/owner/onboarding/status with 401 when unauthenticated', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/status', 'GET', undefined, { authenticated: false });
      const res = await statusHandler(req);
      expect(res.status).toBe(401);
    });
  });

  describe('2. Optimistic Concurrency Control (Draft Revisions)', () => {
    it('returns default revision 1 when no draft exists', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/draft', 'GET');
      const res = await getDraftHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.draft.draftRevision).toBe(1);
    });

    it('creates initial draft and increments revision upon POST', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/draft', 'POST', {
        draftRevision: 1,
        stepIndex: 2,
        data: { businessType: 'INDIVIDUAL' },
      });
      const res = await postDraftHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.draftRevision).toBe(1);

      // Verify draft in store
      expect(store.owner_onboarding_drafts.length).toBe(1);
      expect(store.owner_onboarding_drafts[0].revision).toBe(1);
    });

    it('increments stored revision on matching draftRevision and rejects stale revision with 409 Conflict', async () => {
      // 1. Seed draft with revision 2
      store.owner_onboarding_drafts.push({
        id: 'draft-1',
        owner_id: TEST_OWNER_ID,
        revision: 2,
        current_step: 'STEP_2',
        payload: { businessType: 'INDIVIDUAL' },
      });

      // 2. Client submits with stale revision 1 -> Must return 409 Conflict
      const staleReq = makeAuthRequest('/api/owner/onboarding/draft', 'POST', {
        draftRevision: 1, // Stale!
        stepIndex: 3,
        data: { businessType: 'LLP' },
      });
      const staleRes = await postDraftHandler(staleReq);
      expect(staleRes.status).toBe(409);
      const staleJson = await staleRes.json();
      expect(staleJson.success).toBe(false);
      expect(staleJson.currentRevision).toBe(2);

      // 3. Client submits with matching revision 2 -> Must succeed and increment to 3
      const validReq = makeAuthRequest('/api/owner/onboarding/draft', 'POST', {
        draftRevision: 2,
        stepIndex: 3,
        data: { businessType: 'LLP' },
      });
      const validRes = await postDraftHandler(validReq);
      expect(validRes.status).toBe(200);
      const validJson = await validRes.json();
      expect(validJson.success).toBe(true);
      expect(validJson.draftRevision).toBe(3);
    });

    it('PATCH merges existing payload and rejects stale revision with 409 Conflict', async () => {
      store.owner_onboarding_drafts.push({
        id: 'draft-1',
        owner_id: TEST_OWNER_ID,
        revision: 3,
        current_step: '3',
        payload: { fieldA: 'valueA', fieldB: 'valueB' },
      });

      // Stale PATCH
      const staleReq = makeAuthRequest('/api/owner/onboarding/draft', 'PATCH', {
        draftRevision: 2,
        data: { fieldC: 'valueC' },
      });
      const staleRes = await patchDraftHandler(staleReq);
      expect(staleRes.status).toBe(409);

      // Valid PATCH with revision 3 -> increments to 4 and merges fieldC
      const validReq = makeAuthRequest('/api/owner/onboarding/draft', 'PATCH', {
        draftRevision: 3,
        data: { fieldC: 'valueC' },
      });
      const validRes = await patchDraftHandler(validReq);
      expect(validRes.status).toBe(200);
      const validJson = await validRes.json();
      expect(validJson.success).toBe(true);
      expect(validJson.draftRevision).toBe(4);
      expect(validJson.data).toEqual({
        fieldA: 'valueA',
        fieldB: 'valueB',
        fieldC: 'valueC',
      });
    });

    it('rejects POST /api/owner/onboarding/draft with 409 Conflict when draftRevision > 1 on non-existent draft', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/draft', 'POST', {
        draftRevision: 5,
        stepIndex: 1,
        data: { test: true },
      });
      const res = await postDraftHandler(req);
      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toContain('mismatch');
    });

    it('rejects PATCH /api/owner/onboarding/draft with 409 Conflict when draftRevision > 1 on non-existent draft', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/draft', 'PATCH', {
        draftRevision: 3,
        data: { test: true },
      });
      const res = await patchDraftHandler(req);
      expect(res.status).toBe(409);
    });
  });

  describe('3. GSTIN Verification & Strict Sandbox Guard', () => {
    // Valid GSTIN: 27AAPFU0939F1ZV (State 27 = Maharashtra)
    const validGstin = '27AAPFU0939F1ZV';

    it('rejects invalid GSTIN checksum with 400 validation error', async () => {
      const invalidGstin = '27AAPFU0939F1Z9'; // Invalid check digit
      const req = makeAuthRequest('/api/owner/onboarding/verify-gstin', 'POST', {
        gstin: invalidGstin,
        stateCode: '27',
      });
      const res = await verifyGstinHandler(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.success).toBe(false);
    });

    it('rejects GSTIN with mismatched state code prefix with 400', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/verify-gstin', 'POST', {
        gstin: validGstin,
        stateCode: '29', // Mismatched: 27 vs 29
      });
      const res = await verifyGstinHandler(req);
      expect(res.status).toBe(400);
    });

    it('in sandbox/manual mode: marks verificationStatus MANUAL_REVIEW, NEVER claims verified', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/verify-gstin', 'POST', {
        gstin: validGstin,
        stateCode: '27',
        tradeName: 'GoRentals Electronics',
      });
      const res = await verifyGstinHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      // Hard requirement: NEVER claim 'VERIFIED' when running in sandbox/manual mode
      expect(json.verificationStatus).toBe('MANUAL_REVIEW');
      expect(json.requiresManualReview).toBe(true);

      // Verify audit snapshot appended to owner_verification_results
      expect(store.owner_verification_results.length).toBe(1);
      const snapshot = store.owner_verification_results[0];
      expect(snapshot.verification_type).toBe('GSTIN');
      expect(snapshot.owner_id).toBe(TEST_OWNER_ID);
      expect(snapshot.provider_snapshot.requiresManualReview).toBe(true);
    });

    it('provider failure or exception safely defaults to MANUAL_REVIEW without crashing', async () => {
      const { getGstVerificationProvider } = await import('@/lib/compliance/providers/gst');
      const provider = getGstVerificationProvider();
      const spy = vi.spyOn(provider, 'verifyGstin').mockRejectedValueOnce(new Error('External GSTN Gateway Timeout'));

      const req = makeAuthRequest('/api/owner/onboarding/verify-gstin', 'POST', {
        gstin: validGstin,
        stateCode: '27',
      });
      const res = await verifyGstinHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.verificationStatus).toBe('MANUAL_REVIEW');
      expect(json.requiresManualReview).toBe(true);

      spy.mockRestore();
    });
  });

  describe('4. Bank Verification & Field Encryption (Zero Plaintext)', () => {
    it('rejects mismatched confirmAccountNumber with 400', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', {
        accountNumber: '123456789012',
        confirmAccountNumber: '123456789099', // Mismatched!
        ifsc: 'HDFC0001234',
        accountHolderName: 'Sunil Kumar',
      });
      const res = await verifyBankHandler(req);
      expect(res.status).toBe(400);
    });

    it('rejects invalid IFSC format with 400', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', {
        accountNumber: '123456789012',
        confirmAccountNumber: '123456789012',
        ifsc: 'INVALID_IFSC',
        accountHolderName: 'Sunil Kumar',
      });
      const res = await verifyBankHandler(req);
      expect(res.status).toBe(400);
    });

    it('encrypts bank account number, stores zero plaintext, and returns only last 4 digits', async () => {
      const rawAccount = '98765432101234';
      const req = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', {
        accountNumber: rawAccount,
        confirmAccountNumber: rawAccount,
        ifsc: 'SBIN0001234',
        accountHolderName: 'Test Owner',
        bankName: 'State Bank of India',
      });
      const res = await verifyBankHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.accountNumberLast4).toBe('1234');
      // Response must NOT contain plaintext account number
      expect(JSON.stringify(json)).not.toContain(rawAccount);

      // Verify database stored row in owner_bank_accounts
      expect(store.owner_bank_accounts.length).toBe(1);
      const savedBank = store.owner_bank_accounts[0];
      expect(savedBank.account_number_ciphertext).toMatch(/^enc:v1:/);
      expect(savedBank.account_number_hash).toBeTruthy();
      expect(savedBank.account_number_last4).toBe('1234');
      // Zero plaintext account in database row
      expect(savedBank.account_number_ciphertext).not.toContain(rawAccount);
    });

    it('provider failure on bank verification defaults to PENNY_DROP_PENDING without crashing', async () => {
      // Test account ending in 7777 triggers simulated external provider exception
      const req = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', {
        accountNumber: '123456787777',
        confirmAccountNumber: '123456787777',
        ifsc: 'HDFC0001234',
        accountHolderName: 'Test Owner',
      });
      const res = await verifyBankHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.verificationStatus).toBe('PENNY_DROP_PENDING');
      expect(json.requiresManualReview).toBe(true);
    });

    it('simulated name mismatch marks requiresManualReview: true and PENNY_DROP_PENDING', async () => {
      // Test account ending in 8888 triggers simulated name mismatch
      const req = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', {
        accountNumber: '123456788888',
        confirmAccountNumber: '123456788888',
        ifsc: 'HDFC0001234',
        accountHolderName: 'Test Owner',
      });
      const res = await verifyBankHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.verificationStatus).toBe('PENNY_DROP_PENDING');
      expect(json.requiresManualReview).toBe(true);
    });

    it('multiple bank verifications for the same owner update cleanly without unique index violation', async () => {
      const bankModule = await import('@/lib/compliance/providers/bank');
      const originalProvider = bankModule.getBankVerificationProvider();
      const mockVerifiedProvider = {
        verifyBankAccount: vi.fn(async (input: any) => {
          const res = await originalProvider.verifyBankAccount(input);
          return {
            ...res,
            verificationStatus: 'VERIFIED' as const,
            status: 'SUCCESS' as const,
          };
        }),
      };
      const spy = vi.spyOn(bankModule, 'getBankVerificationProvider').mockReturnValue(mockVerifiedProvider as any);

      const rawAccount1 = '1111222233334444';
      const req1 = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', {
        accountNumber: rawAccount1,
        confirmAccountNumber: rawAccount1,
        ifsc: 'HDFC0001234',
        accountHolderName: 'First Account',
      });
      const res1 = await verifyBankHandler(req1);
      expect(res1.status).toBe(200);

      const rawAccount2 = '5555666677778899';
      const req2 = makeAuthRequest('/api/owner/onboarding/verify-bank', 'POST', {
        accountNumber: rawAccount2,
        confirmAccountNumber: rawAccount2,
        ifsc: 'SBIN0001234',
        accountHolderName: 'Second Account',
      });
      const res2 = await verifyBankHandler(req2);
      expect(res2.status).toBe(200);
      const json2 = await res2.json();
      expect(json2.success).toBe(true);

      // Verify the old account was un-defaulted so unique partial index uq_owner_bank_default_verified is preserved
      const verifiedDefaults = store.owner_bank_accounts.filter(
        (b) => b.owner_id === TEST_OWNER_ID && b.is_default === true && b.verification_status === 'VERIFIED'
      );
      expect(verifiedDefaults.length).toBe(1);
      expect(verifiedDefaults[0].account_number_last4).toBe('8899');
      spy.mockRestore();
    });
  });

  describe('5. Pre-Signed Document Upload & Path Security', () => {
    it('enforces strict path format {owner_id}/{document_id}.{ext} and registers PENDING_UPLOAD row', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/documents/sign-upload', 'POST', {
        documentType: 'PAN_CARD',
        fileName: 'pan_card.pdf',
        fileSizeBytes: 1024 * 500, // 500KB
        mimeType: 'application/pdf',
      });
      const res = await signUploadHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.storageBucket).toBe('owner-compliance-documents');
      // Enforce path format: {owner_id}/{doc_id}.pdf
      expect(json.storagePath).toMatch(
        new RegExp(`^${TEST_OWNER_ID}/[0-9a-fA-F-]{36}\\.pdf$`)
      );

      // Verify row registered in owner_documents with status PENDING_UPLOAD
      expect(store.owner_documents.length).toBe(1);
      const doc = store.owner_documents[0];
      expect(doc.owner_id).toBe(TEST_OWNER_ID);
      expect(doc.status).toBe('PENDING_UPLOAD');
      expect(doc.file_name).toBe('pan_card.pdf');
    });

    it('rejects files larger than 10MB limit with 400', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/documents/sign-upload', 'POST', {
        documentType: 'PAN_CARD',
        fileName: 'huge.pdf',
        fileSizeBytes: 11 * 1024 * 1024, // 11MB (> 10MB)
        mimeType: 'application/pdf',
      });
      const res = await signUploadHandler(req);
      expect(res.status).toBe(400);
    });

    it('sanitizes malicious file extension to match declared valid MIME type', async () => {
      const req = makeAuthRequest('/api/owner/onboarding/documents/sign-upload', 'POST', {
        documentType: 'PAN_CARD',
        fileName: 'exploit.exe',
        fileSizeBytes: 1024 * 50,
        mimeType: 'application/pdf',
      });
      const res = await signUploadHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      // Storage path must use .pdf, not .exe
      expect(json.storagePath).toMatch(/\.pdf$/);
      expect(json.storagePath).not.toContain('.exe');
    });
  });

  describe('6. Atomic Submit, Idempotency & Tamper-Resistance', () => {
    const idempotencyKey = '12345678-1234-4234-8234-123456789abc';
    const consentId = '55555555-4444-4444-8444-555555555555';

    it('ignores client-tampered category, executes server-side classification, and returns owner-friendly label', async () => {
      const submitPayload = {
        draftRevision: 3,
        idempotencyKey,
        consentIds: [consentId],
        // Tampered payload: browser attempts to claim TYPE_C and bypass GST
        category: 'TYPE_C', // Tampered! Server must ignore
        verificationStatus: 'VERIFIED', // Tampered! Server must ignore
        facts: {
          legalEntityType: 'INDIVIDUAL_PROPRIETOR',
          declaredGstStatus: 'UNREGISTERED',
          pan: 'ABCDE1234F',
          panHolderName: 'Sunil Kumar',
          turnoverDeclaredBelowThreshold: true,
          panScopeConfirmed: true,
          requestedPaymentModel: 'OWNER_COLLECTS',
        },
      };

      const req = makeAuthRequest('/api/owner/onboarding/submit', 'POST', submitPayload);
      const res = await submitHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.onboardingStatus).toBe('SUBMITTED');

      // Friendly label check: NEVER expose internal "TYPE_C" or "TYPE_A" in response
      expect(json.compliance.friendlyLabel).toBe('Unregistered owner, direct rental collection');
      expect(JSON.stringify(json)).not.toContain('TYPE_C');
      expect(JSON.stringify(json)).not.toContain('TYPE_A');

      // Verify audit event and compliance decision persisted
      expect(store.owner_compliance_decisions.length).toBe(1);
      expect(store.owner_verification_events.length).toBe(1);

      // Verify PAN stored as ciphertext + hash + last4 (zero plaintext)
      expect(store.owner_tax_profiles.length).toBe(1);
      const savedTax = store.owner_tax_profiles[0];
      expect(savedTax.pan_ciphertext).toMatch(/^enc:v1:/);
      expect(savedTax.pan_last4).toBe('234F');
      expect(savedTax.pan_ciphertext).not.toContain('ABCDE1234F');
    });

    it('returns identical result idempotently when called again with same idempotencyKey without re-executing', async () => {
      // 1. Seed completed idempotency record in store
      const storedPayload = {
        success: true,
        onboardingStatus: 'SUBMITTED',
        idempotencyKey,
        compliance: {
          status: 'SUBMITTED',
          friendlyLabel: 'Unregistered owner, direct rental collection',
          reasons: ['Turnover declared below threshold with PAN-scope confirmation.'],
        },
      };

      store.owner_submission_idempotency.push({
        id: 'idem-1',
        owner_id: TEST_OWNER_ID,
        idempotency_key: idempotencyKey,
        request_hash: 'mock-hash',
        response_payload: storedPayload,
        status: 'COMPLETED',
      });

      // 2. Submit with the exact same idempotencyKey
      const req = makeAuthRequest('/api/owner/onboarding/submit', 'POST', {
        draftRevision: 3,
        idempotencyKey,
        consentIds: [consentId],
        facts: {
          legalEntityType: 'INDIVIDUAL_PROPRIETOR',
          declaredGstStatus: 'UNREGISTERED',
          pan: 'ABCDE1234F',
          panHolderName: 'Sunil Kumar',
          turnoverDeclaredBelowThreshold: true,
          panScopeConfirmed: true,
          requestedPaymentModel: 'OWNER_COLLECTS',
        },
      });

      const res = await submitHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toEqual(storedPayload);
    });

    it('rejects concurrent submission in PROCESSING state with 409 Conflict', async () => {
      const procKey = '99999999-8888-4777-8666-555555555555';
      // Seed processing status
      store.owner_submission_idempotency.push({
        id: 'idem-proc',
        owner_id: TEST_OWNER_ID,
        idempotency_key: procKey,
        request_hash: 'hash-proc',
        status: 'PROCESSING',
      });

      const req = makeAuthRequest('/api/owner/onboarding/submit', 'POST', {
        draftRevision: 1,
        idempotencyKey: procKey,
        consentIds: [consentId],
        facts: {
          legalEntityType: 'INDIVIDUAL_PROPRIETOR',
          declaredGstStatus: 'UNREGISTERED',
          pan: 'ABCDE1234F',
          panHolderName: 'Sunil Kumar',
          requestedPaymentModel: 'OWNER_COLLECTS',
        },
      });

      const res = await submitHandler(req);
      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.error).toMatch(/processed/i);
    });

    it('unverified GSTIN or embedded PAN mismatch defaults to REVIEW_REQUIRED without crashing', async () => {
      // GSTIN embedded PAN: AAPFU0939F vs facts.pan: ABCDE1234F -> PAN mismatch!
      const submitPayload = {
        draftRevision: 2,
        idempotencyKey: '88888888-7777-4666-8555-444444444444',
        consentIds: [consentId],
        facts: {
          legalEntityType: 'INDIVIDUAL_PROPRIETOR',
          declaredGstStatus: 'REGISTERED',
          pan: 'ABCDE1234F',
          panHolderName: 'Sunil Kumar',
          gstRegistrations: [
            {
              gstin: '27AAPFU0939F1ZV', // Embedded PAN AAPFU0939F != ABCDE1234F
              stateCode: '27',
              isPrimaryForState: true,
            },
          ],
          requestedPaymentModel: 'OWNER_COLLECTS',
        },
      };

      const req = makeAuthRequest('/api/owner/onboarding/submit', 'POST', submitPayload);
      const res = await submitHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      // Mismatch defaults to UNDER_REVIEW / REVIEW_REQUIRED, never crashes
      expect(json.compliance.status).toBe('UNDER_REVIEW');
      expect(json.compliance.friendlyLabel).toBe('Compliance review in progress');
    });

    it('provider failure or unverified bank defaults requested GORENTLS_COLLECTS to REVIEW_REQUIRED', async () => {
      // Unregistered owner requesting GORENTLS_COLLECTS without bank verification or active collection
      const submitPayload = {
        draftRevision: 2,
        idempotencyKey: '77777777-6666-4555-8444-333333333333',
        consentIds: [consentId],
        facts: {
          legalEntityType: 'INDIVIDUAL_PROPRIETOR',
          declaredGstStatus: 'UNREGISTERED',
          pan: 'ABCDE1234F',
          panHolderName: 'Sunil Kumar',
          turnoverDeclaredBelowThreshold: true,
          panScopeConfirmed: true,
          requestedPaymentModel: 'GORENTLS_COLLECTS', // Requires 5 prerequisites
        },
      };

      const req = makeAuthRequest('/api/owner/onboarding/submit', 'POST', submitPayload);
      const res = await submitHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      // Missing prerequisites: falls back safely to UNDER_REVIEW / REVIEW_REQUIRED
      expect(json.compliance.status).toBe('UNDER_REVIEW');
      expect(json.compliance.friendlyLabel).toBe('Compliance review in progress');
    });
  });

  describe('7. Onboarding & Compliance Status (GET /api/owner/onboarding/status)', () => {
    it('returns safe compliance summary, document upload statuses, and friendly segment label', async () => {
      // Add document to store
      store.owner_documents.push({
        id: 'doc-123',
        owner_id: TEST_OWNER_ID,
        document_type: 'PAN_CARD',
        file_name: 'pan.pdf',
        status: 'VERIFIED',
        created_at: '2026-10-07T12:00:00Z',
      });

      const req = makeAuthRequest('/api/owner/onboarding/status', 'GET');
      const res = await statusHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.onboardingStatus).toBe('DRAFT');
      expect(json.compliance.derivedSegment).toBe('Unregistered owner, direct rental collection');
      expect(json.documents.length).toBe(1);
      expect(json.documents[0].fileName).toBe('pan.pdf');
    });
  });
});
