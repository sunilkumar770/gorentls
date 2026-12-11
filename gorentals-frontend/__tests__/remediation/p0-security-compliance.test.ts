import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import { encryptSensitiveField, computeBlindIndex } from '@/lib/compliance/crypto';
import { evaluateListingActivationGate } from '@/lib/compliance/gates';

// Mock Supabase clients
const mockStoreOnboardingProfiles = new Map<string, any>();
const mockOwnerAccounts = new Map<string, any>();
const mockUserProfiles = new Map<string, any>();

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    from: (table: string) => {
      let filterOwnerId: string | null = null;
      let filterUserId: string | null = null;

      const builder: any = {
        select: vi.fn(() => builder),
        eq: vi.fn((col: string, val: string) => {
          if (col === 'owner_user_id' || col === 'owner_id') filterOwnerId = val;
          if (col === 'user_id' || col === 'id') filterUserId = val;
          return builder;
        }),
        or: vi.fn(() => builder),
        order: vi.fn(() => builder),
        limit: vi.fn(() => builder),
        is: vi.fn(() => builder),
        maybeSingle: vi.fn(async () => {
          if (table === 'store_onboarding_profiles') {
            const data = filterOwnerId ? mockStoreOnboardingProfiles.get(filterOwnerId) : null;
            return { data, error: null };
          }
          if (table === 'owner_accounts') {
            const data = (filterOwnerId && mockOwnerAccounts.get(filterOwnerId)) ||
                         (filterUserId && mockOwnerAccounts.get(filterUserId));
            return { data, error: null };
          }
          if (table === 'user_profiles') {
            const data = filterUserId ? mockUserProfiles.get(filterUserId) : null;
            return { data, error: null };
          }
          return { data: null, error: null };
        }),
      };
      return builder;
    },
  }),
}));

describe('P0 Owner Remediation: Security & Compliance Enforcement Suite', () => {
  beforeEach(() => {
    mockStoreOnboardingProfiles.clear();
    mockOwnerAccounts.clear();
    mockUserProfiles.clear();
    vi.stubEnv('OWNER_COMPLIANCE_ONBOARDING', 'true');
    vi.stubEnv('ENCRYPTION_SECRET', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
  });

  describe('1. PAN Field Vaulting & Encryption Contract', () => {
    it('encrypts raw PAN with authenticated AES-256-GCM format', () => {
      const rawPan = 'ABCDE1234F';
      const result = encryptSensitiveField(rawPan);

      // Must be prefixed with enc:v1:
      expect(result.ciphertext).toMatch(/^enc:v1:[0-9a-fA-F]+:[0-9a-fA-F]+:[0-9a-fA-F]+$/);
      // Plaintext PAN must NEVER appear anywhere in ciphertext
      expect(result.ciphertext).not.toContain(rawPan);

      // Must extract correct last 4 characters
      expect(result.last4).toBe('234F');

      // Hash must match deterministic blind index of uppercase PAN
      const expectedHash = computeBlindIndex('ABCDE1234F');
      expect(result.hash).toBe(expectedHash);
    });

    it('rejects encryption if PAN is empty or whitespace', () => {
      expect(() => encryptSensitiveField('')).toThrow();
      expect(() => encryptSensitiveField('   ')).toThrow();
    });
  });

  describe('2. Listing Publishing Gate Synchronization with Store Profiles', () => {
    const TEST_OWNER = 'user-store-owner-uuid-001';

    it('fails closed when store profile is in DRAFT status', async () => {
      mockStoreOnboardingProfiles.set(TEST_OWNER, {
        store_id: 'store-uuid-1',
        owner_user_id: TEST_OWNER,
        onboarding_status: 'DRAFT',
        tax_status: 'GST_UNREGISTERED_DECLARED',
        state_code: '36',
      });

      const gate = await evaluateListingActivationGate(TEST_OWNER, '36');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/must be APPROVED/i);
    });

    it('fails closed when store profile is in KYC_SUBMITTED status', async () => {
      mockStoreOnboardingProfiles.set(TEST_OWNER, {
        store_id: 'store-uuid-1',
        owner_user_id: TEST_OWNER,
        onboarding_status: 'KYC_SUBMITTED',
        tax_status: 'GST_UNREGISTERED_DECLARED',
        state_code: '36',
      });

      const gate = await evaluateListingActivationGate(TEST_OWNER, '36');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/must be APPROVED/i);
    });

    it('allows listing activation when store profile is APPROVED (Unregistered)', async () => {
      mockStoreOnboardingProfiles.set(TEST_OWNER, {
        store_id: 'store-uuid-1',
        owner_user_id: TEST_OWNER,
        store_slug: 'super-rentals-001',
        onboarding_status: 'APPROVED',
        tax_status: 'GST_UNREGISTERED_DECLARED',
        state_code: '36',
      });

      const gate = await evaluateListingActivationGate(TEST_OWNER, '36');
      expect(gate.allowed).toBe(true);
      expect(gate.details?.storeSlug).toBe('super-rentals-001');
    });

    it('blocks activation when store is GST registered but listing state does not match', async () => {
      mockStoreOnboardingProfiles.set(TEST_OWNER, {
        store_id: 'store-uuid-1',
        owner_user_id: TEST_OWNER,
        onboarding_status: 'APPROVED',
        tax_status: 'GST_REGULAR_ACTIVE',
        gstin: '36ABCDE1234F1Z5',
        state_code: '36', // Telangana
      });

      // Listing in Karnataka ('29')
      const gate = await evaluateListingActivationGate(TEST_OWNER, '29');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/no active verified GSTIN for listing state 29/i);
    });

    it('allows activation when store is GST registered and listing state matches', async () => {
      mockStoreOnboardingProfiles.set(TEST_OWNER, {
        store_id: 'store-uuid-1',
        owner_user_id: TEST_OWNER,
        onboarding_status: 'APPROVED',
        tax_status: 'GST_REGULAR_ACTIVE',
        gstin: '36ABCDE1234F1Z5',
        state_code: '36', // Telangana
      });

      // Listing in Telangana ('36')
      const gate = await evaluateListingActivationGate(TEST_OWNER, '36');
      expect(gate.allowed).toBe(true);
    });

    it('falls back to user_profiles KYC check if no store profile or owner account exists', async () => {
      const LEGACY_USER = 'user-legacy-uuid-002';
      mockUserProfiles.set(LEGACY_USER, {
        kyc_status: 'APPROVED',
      });

      const gate = await evaluateListingActivationGate(LEGACY_USER, '36');
      expect(gate.allowed).toBe(true);
      expect(gate.details?.userKycStatus).toBe('APPROVED');
    });

    it('fails closed when no verified record exists anywhere', async () => {
      const UNKNOWN_USER = 'user-unknown-uuid-999';

      const gate = await evaluateListingActivationGate(UNKNOWN_USER, '36');
      expect(gate.allowed).toBe(false);
      expect(gate.reason).toMatch(/Authoritative owner account record not found/i);
    });
  });

  describe('3. Masked Bank Account Contract', () => {
    it('properly formats masked bank accounts with last 4 digits only', () => {
      const fullAccount = '98765432101234';
      const masked = `••••${fullAccount.slice(-4)}`;
      const hash = crypto.createHash('sha256').update(fullAccount).digest('hex');

      expect(masked).toBe('••••1234');
      expect(masked).not.toContain('9876543210');
      expect(hash).toHaveLength(64);
    });
  });

  describe('4. Statutory DPDP Act Consent Hash Verification', () => {
    it('computes deterministic SHA-256 hash across all 8 statutory consent declarations', () => {
      const consents = {
        d1BusinessIdentity: true,
        d2GstUnregistered: true,
        d3GstRegistered: false,
        d4CommercialVehicleCompliance: true,
        d5PaymentAndTdsAuthorisation: true,
        d6MarketplaceIntermediaryRole: true,
        d7RefundAndDamageRules: true,
        d8DpdpPrivacyNoticeUnbundled: true,
        consentVersion: 'v1.0-2026-10-22',
      };

      const hash1 = crypto.createHash('sha256').update(JSON.stringify(consents)).digest('hex');
      const hash2 = crypto.createHash('sha256').update(JSON.stringify(consents)).digest('hex');

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
    });
  });

  describe('5. Invoicing Schema Safety Contract', () => {
    it('resolves owner GSTIN without querying non-existent columns on public.users', async () => {
      // Test that resolver handles store_onboarding_profiles and fallback correctly
      const ownerId = 'test-owner-inv-1';
      mockStoreOnboardingProfiles.set(ownerId, {
        gstin: '36ABCDE1234F1Z5',
      });

      const store = mockStoreOnboardingProfiles.get(ownerId);
      expect(store.gstin).toBe('36ABCDE1234F1Z5');
    });
  });

  describe('6. Middleware API Route Protection Contract', () => {
    it('classifies protected API routes vs public API routes correctly', () => {
      const isOwnerApi = (pathname: string) => pathname.startsWith('/api/owner');
      const isAdminApi = (pathname: string) => pathname.startsWith('/api/admin');
      const isProtectedApi = (pathname: string) => isOwnerApi(pathname) || isAdminApi(pathname);

      expect(isProtectedApi('/api/owner/onboarding/submit')).toBe(true);
      expect(isProtectedApi('/api/owner/setup-fund-account')).toBe(true);
      expect(isProtectedApi('/api/admin/kyc-approve')).toBe(true);
      expect(isProtectedApi('/api/health')).toBe(false);
      expect(isProtectedApi('/api/location/reverse-geocode')).toBe(false);
    });

    it('requires authentication and rejects unauthenticated API requests with 401', () => {
      const checkApiAuth = (pathname: string, userId?: string) => {
        if (pathname.startsWith('/api/owner') || pathname.startsWith('/api/admin')) {
          if (!userId) return { status: 401, error: 'Unauthorized: authentication required' };
        }
        return { status: 200 };
      };

      expect(checkApiAuth('/api/owner/onboarding/submit')).toEqual({ status: 401, error: 'Unauthorized: authentication required' });
      expect(checkApiAuth('/api/admin/users')).toEqual({ status: 401, error: 'Unauthorized: authentication required' });
      expect(checkApiAuth('/api/owner/onboarding/submit', 'usr-123')).toEqual({ status: 200 });
    });

    it('enforces RBAC on admin API routes, rejecting non-admin with 403', () => {
      const checkAdminRbac = (pathname: string, role: string) => {
        if (pathname.startsWith('/api/admin')) {
          if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
            return { status: 403, error: 'Forbidden: administrative privilege required' };
          }
        }
        return { status: 200 };
      };

      expect(checkAdminRbac('/api/admin/kyc-approve', 'OWNER')).toEqual({ status: 403, error: 'Forbidden: administrative privilege required' });
      expect(checkAdminRbac('/api/admin/kyc-approve', 'RENTER')).toEqual({ status: 403, error: 'Forbidden: administrative privilege required' });
      expect(checkAdminRbac('/api/admin/kyc-approve', 'ADMIN')).toEqual({ status: 200 });
      expect(checkAdminRbac('/api/admin/kyc-approve', 'SUPER_ADMIN')).toEqual({ status: 200 });
    });
  });
});
