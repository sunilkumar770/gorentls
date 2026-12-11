// __tests__/remediation/database-and-auth-fixes.test.ts
// Comprehensive Regression Test Suite for Database and Backend Security Remediation
// Verifies:
// 1. x-user-id spoofing defense in requireOwner & server-auth.ts
// 2. /api/payments, /api/owner, /api/admin middleware session gates
// 3. Bank verification provider returns PENNY_DROP_PENDING (never mock-VERIFIED)
// 4. Rate limiting on verify-gstin, verify-bank, and recovery links
// 5. COMPLIANCE_ENCRYPTION_KEY mandatory in validateEnv.ts without JWT secret fallback
// 6. Migration SQL invariants: hard null constraints, pg_trigger_depth, view permissions, search_path

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';

// Mock distributed rate limiter for predictable testing
let mockRateLimitBlocked = false;
vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({
    isBlocked: mockRateLimitBlocked,
    limit: 30,
    remaining: mockRateLimitBlocked ? 0 : 29,
    retryAfterSeconds: mockRateLimitBlocked ? 60 : 0,
  })),
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn((_col: string, id: string) => ({
          maybeSingle: vi.fn(async () => {
            if (table === 'users') {
              return {
                data: {
                  id,
                  email: 'owner@gorentls.test',
                  user_type: 'OWNER',
                  is_active: true,
                },
                error: null,
              };
            }
            return { data: null, error: null };
          }),
        })),
      })),
    })),
  })),
}));

// Handlers & Helpers under test
import { requireOwner } from '@/lib/requireOwner';
import { resolveAuthenticatedOwner, resolveAuthenticatedAdmin } from '@/lib/compliance/server-auth';
import { baseMiddleware } from '@/middleware';
import { SandboxBankVerificationProvider, ExternalBankVerificationProvider } from '@/lib/compliance/providers/bank';
import { validateEnv } from '@/lib/validateEnv';
import { generateTestJWT } from '../helpers/mockHarness';

const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';
const VALID_KEY = 'test_compliance_encryption_key_32bytes_min_length_value!';

describe('Database & Auth Remediation Regression Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRateLimitBlocked = false;
    vi.stubEnv('SUPABASE_JWT_SECRET', TEST_SECRET);
    vi.stubEnv('COMPLIANCE_ENCRYPTION_KEY', VALID_KEY);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 1. Spoofed Header Rejection (server-auth.ts and requireOwner)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Spoofed x-user-id & x-user-role Header Defense', () => {
    it('requireOwner rejects request with only spoofed x-user-id and x-user-role headers', async () => {
      const spoofedReq = new NextRequest('http://localhost:3000/api/owner/listings', {
        headers: {
          'x-user-id': '00000000-0000-0000-0000-000000000001',
          'x-user-role': 'OWNER',
        },
      });

      const owner = await requireOwner(spoofedReq);
      expect(owner).toBeNull();
    });

    it('requireOwner succeeds when cryptographically signed JWT token is provided', async () => {
      const token = generateTestJWT(
        { sub: '11111111-2222-3333-4444-555555555555', role: 'OWNER', userType: 'OWNER' },
        TEST_SECRET
      );
      const authenticatedReq = new NextRequest('http://localhost:3000/api/owner/listings', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const owner = await requireOwner(authenticatedReq);
      expect(owner).not.toBeNull();
      expect(owner?.id).toBe('11111111-2222-3333-4444-555555555555');
      expect(owner?.role).toBe('OWNER');
    });

    it('resolveAuthenticatedOwner rejects request with spoofed x-user-id with HTTP 401', async () => {
      const spoofedReq = new NextRequest('http://localhost:3000/api/owner/onboarding/draft', {
        headers: {
          'x-user-id': '00000000-0000-0000-0000-000000000001',
          'x-user-role': 'OWNER',
        },
      });

      const { context, errorResponse } = await resolveAuthenticatedOwner(spoofedReq);
      expect(context).toBeNull();
      expect(errorResponse).not.toBeNull();
      expect(errorResponse?.status).toBe(401);
    });

    it('resolveAuthenticatedAdmin rejects request with spoofed x-user-id with HTTP 401', async () => {
      const spoofedReq = new NextRequest('http://localhost:3000/api/admin/compliance/queue', {
        headers: {
          'x-user-id': '00000000-0000-0000-0000-000000000001',
          'x-user-role': 'ADMIN',
        },
      });

      const { context, errorResponse } = await resolveAuthenticatedAdmin(spoofedReq);
      expect(context).toBeNull();
      expect(errorResponse).not.toBeNull();
      expect(errorResponse?.status).toBe(401);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Middleware API Gate (/api/payments, /api/owner, /api/admin)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Middleware API Protection & Header Stripping', () => {
    it('blocks unauthenticated requests to /api/payments with HTTP 401', async () => {
      const req = new NextRequest('http://localhost:3000/api/payments/quote');
      const res = await baseMiddleware(req);

      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error).toMatch(/Unauthorized/i);
    });

    it('blocks unauthenticated requests to /api/owner/listings with HTTP 401', async () => {
      const req = new NextRequest('http://localhost:3000/api/owner/listings');
      const res = await baseMiddleware(req);

      expect(res.status).toBe(401);
    });

    it('blocks unauthenticated requests to /api/admin/compliance/queue with HTTP 401', async () => {
      const req = new NextRequest('http://localhost:3000/api/admin/compliance/queue');
      const res = await baseMiddleware(req);

      expect(res.status).toBe(401);
    });

    it('blocks authenticated renter accessing /api/admin routes with HTTP 403', async () => {
      const renterToken = generateTestJWT(
        { sub: 'user-renter-1', role: 'RENTER', userType: 'RENTER' },
        TEST_SECRET
      );
      const req = new NextRequest('http://localhost:3000/api/admin/compliance/queue', {
        headers: {
          Authorization: `Bearer ${renterToken}`,
        },
      });
      const res = await baseMiddleware(req);

      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toMatch(/administrative privilege required/i);
    });

    it('strips incoming client x-user-id, x-user-role, x-user-email, and x-user-phone headers', async () => {
      const req = new NextRequest('http://localhost:3000/api/public/listings', {
        headers: {
          'x-user-id': 'spoofed-id',
          'x-user-role': 'ADMIN',
          'x-user-email': 'admin@spoof.test',
          'x-user-phone': '+919999999999',
        },
      });
      await baseMiddleware(req);

      expect(req.headers.get('x-user-id')).toBeNull();
      expect(req.headers.get('x-user-role')).toBeNull();
      expect(req.headers.get('x-user-email')).toBeNull();
      expect(req.headers.get('x-user-phone')).toBeNull();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Bank Verification Fail-Closed Invariant
  // ───────────────────────────────────────────────────────────────────────────
  describe('Bank Verification Provider Strict Invariants', () => {
    it('SandboxBankVerificationProvider returns PENNY_DROP_PENDING by default (never VERIFIED)', async () => {
      const provider = new SandboxBankVerificationProvider();
      const result = await provider.verifyBankAccount({
        accountNumber: '123456789012',
        ifsc: 'HDFC0001234',
        accountHolderName: 'Sunil Kumar',
        bankName: 'HDFC Bank',
      });

      expect(result.status).toBe('SUCCESS');
      expect(result.verificationStatus).toBe('PENNY_DROP_PENDING');
      expect(result.accountHolderNameMatch).toBe(false);
      expect(result.rawResponse.verifiedAt).toBeNull();
      expect(result.encryptedAccount.ciphertext).toMatch(/^enc:v1:/);
      expect(result.encryptedAccount.last4).toBe('9012');
    });

    it('ExternalBankVerificationProvider returns PENNY_DROP_PENDING when credentials unconfigured', async () => {
      const provider = new ExternalBankVerificationProvider('');
      const result = await provider.verifyBankAccount({
        accountNumber: '987654321098',
        ifsc: 'SBIN0001234',
        accountHolderName: 'Sunil Kumar',
      });

      expect(result.verificationStatus).toBe('PENNY_DROP_PENDING');
      expect(result.rawResponse.mode).toBe('external_unconfigured');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Rate Limiting Enforced on Sensitive Endpoints
  // ───────────────────────────────────────────────────────────────────────────
  describe('Rate Limiting on Sensitive Compliance & Recovery Endpoints', () => {
    it('includes verify-gstin, verify-bank, and recovery in rate-limited routes', () => {
      const middlewarePath = path.resolve(__dirname, '../../src/middleware.ts');
      const content = fs.readFileSync(middlewarePath, 'utf8');

      expect(content).toContain("'/forgot-password'");
      expect(content).toContain("'/reset-password'");
      expect(content).toContain("'/api/owner/onboarding/verify-gstin'");
      expect(content).toContain("'/api/owner/onboarding/verify-bank'");
    });

    it('generateRecoveryLinkAction enforces checkRateLimit check', () => {
      const recoveryPath = path.resolve(__dirname, '../../src/app/actions/recovery.ts');
      const content = fs.readFileSync(recoveryPath, 'utf8');

      expect(content).toContain("import { checkRateLimit } from '@/utils/rateLimiter';");
      expect(content).toContain("await checkRateLimit(ip, cleanEmail, '/forgot-password')");
      expect(content).toContain('Too many recovery requests');
    });

    it('blocks request when rate limiter triggers on onboarding route', async () => {
      mockRateLimitBlocked = true;
      const token = generateTestJWT(
        { sub: 'user-rate-limited', role: 'OWNER', userType: 'OWNER' },
        TEST_SECRET
      );
      const req = new NextRequest('http://localhost:3000/api/owner/onboarding/draft', {
        headers: { Authorization: `Bearer ${token}` },
      });

      const { errorResponse } = await resolveAuthenticatedOwner(req);
      expect(errorResponse?.status).toBe(429);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Startup Validation & Crypto Module
  // ───────────────────────────────────────────────────────────────────────────
  describe('COMPLIANCE_ENCRYPTION_KEY Startup Validation & Zero Fallback', () => {
    it('validateEnv("api-admin") throws when COMPLIANCE_ENCRYPTION_KEY is missing', () => {
      const envWithoutKey = {
        NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      };

      expect(() => {
        validateEnv('api-admin', { envSource: envWithoutKey, throwOnMissing: true });
      }).toThrow(/COMPLIANCE_ENCRYPTION_KEY/);
    });

    it('validateEnv("owner-compliance") requires COMPLIANCE_ENCRYPTION_KEY', () => {
      const envWithKey = {
        NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
        COMPLIANCE_ENCRYPTION_KEY: 'test-key',
      };

      const result = validateEnv('owner-compliance', { envSource: envWithKey, throwOnMissing: true });
      expect(result.ok).toBe(true);
    });

    it('crypto.ts does NOT fall back to SUPABASE_JWT_SECRET', () => {
      const cryptoPath = path.resolve(__dirname, '../../src/lib/compliance/crypto.ts');
      const content = fs.readFileSync(cryptoPath, 'utf8');

      expect(content).not.toContain('SUPABASE_JWT_SECRET');
      expect(content).toContain('COMPLIANCE_ENCRYPTION_KEY');
      expect(content).toContain('[CRITICAL_SECURITY]');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 6. Database Migration SQL Verification (20261024190000)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Database Migration SQL Invariants & Hard Constraints', () => {
    const migrationPath = path.resolve(
      __dirname,
      '../../../supabase/migrations/20261024190000_security_audit_remediation.sql'
    );
    const rollbackPath = path.resolve(
      __dirname,
      '../../../supabase/rollbacks/20261024190000_security_audit_remediation.rollback.sql'
    );

    it('migration file exists with valid forward migration SQL', () => {
      expect(fs.existsSync(migrationPath)).toBe(true);
      const sql = fs.readFileSync(migrationPath, 'utf8');

      // 1. Hard NULL checks
      expect(sql).toContain('ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_pan_plaintext_must_be_null CHECK (pan_number IS NULL);');
      expect(sql).toContain('ALTER TABLE public.owner_payout_accounts ADD CONSTRAINT chk_bank_account_plaintext_must_be_null CHECK (account_number IS NULL);');

      // 2. Views security_invoker = true and revocations
      expect(sql).toContain('ALTER VIEW public.active_rental_bookings SET (security_invoker = true);');
      expect(sql).toContain('REVOKE ALL ON public.active_rental_bookings FROM anon;');
      expect(sql).toContain('ALTER VIEW public.user_effective_kyc SET (security_invoker = true);');
      expect(sql).toContain('REVOKE ALL ON public.user_effective_kyc FROM anon;');
      expect(sql).toContain('REVOKE ALL ON public.schema_columns FROM anon, authenticated, PUBLIC;');

      // 3. Trigger bypass hardening with pg_trigger_depth() > 1
      expect(sql).toContain('pg_trigger_depth() > 1');
      expect(sql).not.toContain("current_setting('gorentls.in_sync_trigger'");

      // 4. Listing publication gate: owner KYC and store onboarding approval
      expect(sql).toContain('CANNOT_PUBLISH_UNAPPROVED_OWNER');
      expect(sql).toContain('check_listing_kyc_status()');

      // 5. search_path pinned on SECURITY DEFINER functions
      expect(sql).toContain('SET search_path = public, pg_temp');
      expect(sql).toContain('REVOKE EXECUTE ON FUNCTION public.protect_profile_kyc_status_update() FROM PUBLIC;');
    });

    it('rollback script exists and reverts constraints and policies cleanly', () => {
      expect(fs.existsSync(rollbackPath)).toBe(true);
      const rollbackSql = fs.readFileSync(rollbackPath, 'utf8');

      expect(rollbackSql).toContain('DROP CONSTRAINT IF EXISTS chk_pan_plaintext_must_be_null;');
      expect(rollbackSql).toContain('DROP CONSTRAINT IF EXISTS chk_bank_account_plaintext_must_be_null;');
      expect(rollbackSql).toContain('GRANT SELECT ON public.active_rental_bookings TO anon;');
      expect(rollbackSql).toContain('GRANT SELECT ON public.user_effective_kyc TO anon;');
      expect(rollbackSql).toContain('GRANT SELECT ON public.schema_columns TO anon, authenticated;');
    });
  });
});
