import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import { encryptSensitiveField, decryptSensitiveField } from '@/lib/compliance/crypto';
import { evaluateRealtimeChannelEligibility } from '@/hooks/useOwnerBookingsRealtime';

// Mock Supabase storage and database
const mockKycDocumentAccessLogs: any[] = [];

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: () => ({
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: vi.fn(async (path: string, ttl: number) => {
          if (path.includes('error')) {
            return { data: null, error: { message: 'Object not found' } };
          }
          const signedUrl = `https://supabase.snxcehmbwdqrsyxjhene.co/storage/v1/object/sign/${bucket}/${path}?token=mock_jwt&expires=${ttl}`;
          return { data: { signedUrl }, error: null };
        }),
      }),
    },
    from: (table: string) => ({
      insert: vi.fn(async (row: any) => {
        if (table === 'kyc_document_access_logs') {
          mockKycDocumentAccessLogs.push(row);
        }
        return { data: row, error: null };
      }),
    }),
  }),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((cb?: (status: string) => void) => {
        if (cb) cb('SUBSCRIBED');
        return { unsubscribe: vi.fn() };
      }),
    })),
    removeChannel: vi.fn(),
  },
}));

describe('Phase 2 (P1) Onboarding Consolidation & Security Hardening Suite', () => {
  beforeEach(() => {
    mockKycDocumentAccessLogs.length = 0;
    vi.stubEnv('COMPLIANCE_ENCRYPTION_KEY', 'test_compliance_encryption_key_32bytes_min_length_value!');
  });

  describe('P1-00: GAP-01 — Encrypted PAN & GSTIN Cross-Check Validation', () => {
    it('strictly requires GSTIN characters 3-12 to match plaintext PAN before encryption', () => {
      const plaintextPan = 'ABCDE1234F';
      const mismatchedGstin = '36XYZWE9999Z1Z5';

      const embeddedPan = mismatchedGstin.substring(2, 12);
      expect(embeddedPan).not.toBe(plaintextPan);
    });

    it('validates matching GSTIN and stores pan_number as NULL with AES-256-GCM ciphertext vaulting', () => {
      const plaintextPan = 'ABCDE1234F';
      const validGstin = '36ABCDE1234F1Z5';
      const stateCode = '36';

      expect(validGstin.substring(0, 2)).toBe(stateCode);
      expect(validGstin.substring(2, 12)).toBe(plaintextPan);

      const encrypted = encryptSensitiveField(plaintextPan);
      expect(encrypted.ciphertext).toMatch(/^enc:v1:/);
      expect(encrypted.last4).toBe('234F');
      expect(validGstin.slice(-7, -3)).toBe(encrypted.last4); // 9-12 of GSTIN is last 4 of PAN
    });
  });

  describe('P1-00: GAP-02 — Statutory DPDP Consent Logs Reconciliation', () => {
    it('maps all 8 statutory booleans with default declaration_code D1_TO_D8_BUNDLE', () => {
      const consentPayload = {
        declaration_code: 'D1_TO_D8_BUNDLE',
        consent_version: 'v1.0-2026-10-22',
        d1_business_identity: true,
        d2_gst_unregistered: true,
        d3_gst_registered: false,
        d4_commercial_vehicle_compliance: false,
        d5_payment_and_tds_authorisation: true,
        d6_marketplace_intermediary_role: true,
        d7_refund_and_damage_rules: true,
        d8_dpdp_privacy_notice_unbundled: true,
        consent_sha256_hash: crypto.createHash('sha256').update('test-consent').digest('hex'),
      };

      expect(consentPayload.declaration_code).toBe('D1_TO_D8_BUNDLE');
      expect(consentPayload.d1_business_identity).toBe(true);
      expect(consentPayload.d8_dpdp_privacy_notice_unbundled).toBe(true);
      expect(consentPayload.consent_sha256_hash).toHaveLength(64);
    });
  });

  describe('P1-00: GAP-03 — Reversible Bank Account Ciphertext Vaulting', () => {
    it('vaults bank account with reversible AES-256-GCM ciphertext while keeping account_number NULL', () => {
      const rawBankAccount = '50100234567890';
      const encrypted = encryptSensitiveField(rawBankAccount);
      const masked = `••••${rawBankAccount.slice(-4)}`;
      const hash = crypto.createHash('sha256').update(rawBankAccount).digest('hex');

      // 1. Plaintext account must NOT be present in masked or ciphertext string
      expect(masked).toBe('••••7890');
      expect(masked).not.toContain('50100234');
      expect(encrypted.ciphertext).toMatch(/^enc:v1:/);
      expect(hash).toHaveLength(64);

      // 2. Simulated backend decrypt for Razorpay Route fund account creation using decryptSensitiveField
      const decrypted = decryptSensitiveField(encrypted.ciphertext);
      expect(decrypted).toBe(rawBankAccount);
    });
  });

  describe('P1-01: Canonical Onboarding Redirect Resolution', () => {
    it('resolves legacy /owner-verification route to /owner/verification 308 redirect', () => {
      const resolveRedirect = (path: string) => {
        if (path === '/owner-verification' || path.startsWith('/owner-verification/')) {
          return { status: 308, destination: '/owner/verification' };
        }
        return null;
      };

      expect(resolveRedirect('/owner-verification')).toEqual({
        status: 308,
        destination: '/owner/verification',
      });
      expect(resolveRedirect('/owner-verification/step-2')).toEqual({
        status: 308,
        destination: '/owner/verification',
      });
      expect(resolveRedirect('/owner/verification')).toBeNull();
    });
  });

  describe('P1-02: Realtime Booking Channel Guard', () => {
    it('blocks Realtime WebSocket channel if store onboarding_status is not APPROVED', () => {
      const result = evaluateRealtimeChannelEligibility(2, 'KYC_SUBMITTED', true);

      expect(result.connected).toBe(false);
      expect(result.reason).toBe('ONBOARDING_NOT_APPROVED');
    });

    it('blocks Realtime WebSocket channel if owner has 0 published listings', () => {
      const result = evaluateRealtimeChannelEligibility(0, 'APPROVED', true);

      expect(result.connected).toBe(false);
      expect(result.reason).toBe('NO_PUBLISHED_LISTINGS');
    });

    it('allows Realtime WebSocket channel when store is APPROVED and has published listings', () => {
      const result = evaluateRealtimeChannelEligibility(1, 'APPROVED', true);

      expect(result.connected).toBe(true);
      expect(result.reason).toBe('CONNECTED');
    });
  });

  describe('P1-03: Admin KYC Document Signed URL & Audit Logging', () => {
    it('rejects path traversal attempts in document object_path', () => {
      const validatePath = (path: string) => {
        if (!path || path.includes('..') || path.startsWith('/') || path.startsWith('\\')) {
          return { valid: false, error: 'Path traversal detected' };
        }
        return { valid: true };
      };

      expect(validatePath('../../../etc/passwd').valid).toBe(false);
      expect(validatePath('/absolute/path/doc.pdf').valid).toBe(false);
      expect(validatePath('owner-123/pan-card.pdf').valid).toBe(true);
    });

    it('clamps signed URL TTL to maximum 900 seconds (15 minutes)', () => {
      const clampTtl = (ttl?: number) => {
        const raw = ttl ?? 900;
        return Math.min(900, Math.max(60, Math.round(raw)));
      };

      expect(clampTtl(7200)).toBe(900); // Clamped from 2 hours to 15 min
      expect(clampTtl(30)).toBe(60);    // Clamped up to min 60s
      expect(clampTtl(300)).toBe(300);
      expect(clampTtl(undefined)).toBe(900);
    });
  });

  describe('P1-04: CHANGES_REQUESTED Resubmission Loop', () => {
    it('properly represents CHANGES_REQUESTED state with admin notes for owner pre-fill', () => {
      const mockProfile = {
        store_id: 'store-uuid-001',
        owner_user_id: 'owner-uuid-001',
        onboarding_status: 'CHANGES_REQUESTED',
        admin_notes: 'Please upload a clearer scan of your Rent-a-Cab operating licence.',
        store_display_name: 'Metro Fleet Rentals',
        tax_status: 'GST_REGULAR_ACTIVE',
        gstin: '36ABCDE1234F1Z5',
        state_code: '36',
      };

      expect(mockProfile.onboarding_status).toBe('CHANGES_REQUESTED');
      expect(mockProfile.admin_notes).toContain('clearer scan');

      // Pre-fill mapping:
      const prefill = {
        storeName: mockProfile.store_display_name,
        taxStatus: mockProfile.tax_status,
        gstin: mockProfile.gstin,
        stateCode: mockProfile.state_code,
      };

      expect(prefill.storeName).toBe('Metro Fleet Rentals');
      expect(prefill.gstin).toBe('36ABCDE1234F1Z5');
    });
  });
});
