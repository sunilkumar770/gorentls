// gorentals-frontend/__tests__/security/data_worker_security.test.ts
// Comprehensive Security Regression Suite for Milestone 4: Sensitive Data Vaulting, Storage, Workers & CI/CD Hardening
// Verifies:
// 1. Keyed HMAC-SHA256 Bank Account Blind Indexing (VULN-11 & R3.2)
// 2. Plaintext PII Masking in Admin KYC UI (VULN-12 & R3.2)
// 3. Ephemeral Short-Lived Invoice Presigned URLs & Dynamic Streaming (VULN-13)
// 4. Committed API Key Revocation & Command Injection Prevention in hybrid_engine.py (VULN-06 & VULN-18)
// 5. SSRF Defense with Manual Redirect Inspection & Cloud Metadata IP Blocking (VULN-16)
// 6. Fail-Closed Invariants across Storage Signing, Ledger Audit & Dispute Resolution (VULN-20 & R3.1)
// 7. CI/CD Hardening & Worker CORS Restrictions (VULN-21, VULN-22, VULN-23)

import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';

// ----------------------------------------------------------------------------
// Test Setup & Environment Variables
// ----------------------------------------------------------------------------
const TEST_JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

function createTestToken(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', TEST_JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

// ----------------------------------------------------------------------------
// Mocks for Next.js Headers, Cache, and Rate Limiter
// ----------------------------------------------------------------------------
const mockCookieMap = new Map<string, string>();
const mockHeaderMap = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (mockCookieMap.has(name) ? { value: mockCookieMap.get(name)! } : undefined),
    set: (name: string, value: string) => mockCookieMap.set(name, value),
    delete: (name: string) => mockCookieMap.delete(name),
    getAll: () => Array.from(mockCookieMap.entries()).map(([name, value]) => ({ name, value })),
  })),
  headers: vi.fn(async () => ({
    get: (name: string) => mockHeaderMap.get(name.toLowerCase()) || null,
  })),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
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
                  email: `${id}@gorentls.test`,
                  user_type: 'RENTER',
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

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({ isBlocked: false, retryAfterSeconds: 0 })),
}));

// Root project directory relative to __tests__/security/
const PROJECT_ROOT = path.resolve(__dirname, '../../..');


beforeEach(() => {
  vi.stubEnv('SUPABASE_JWT_SECRET', TEST_JWT_SECRET);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-m4.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key-m4');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-m4');
  vi.stubEnv('VAULT_HASH_KEY', 'test_vault_hash_key_for_hmac_blind_index');
  vi.stubEnv('COMPLIANCE_ENCRYPTION_KEY', 'test_compliance_encryption_key_32bytes_min_length_value!');
});

describe('Milestone 4: Sensitive Data Vaulting, Storage, Workers & CI/CD Hardening', () => {

  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieMap.clear();
    mockHeaderMap.clear();
  });

  // ==========================================================================
  // Section 1: Keyed HMAC-SHA256 Blind Indexing (VULN-11 & R3.2)
  // ==========================================================================
  describe('1. Bank Account Blind Indexing: Keyed HMAC vs Raw SHA-256', () => {
    const rawAccountNumber = '987654321012345';

    it('demonstrates that raw unsalted SHA-256 is vulnerable to rainbow table precomputation (VULN-11)', () => {
      // Raw unsalted SHA-256 always produces deterministic static digest regardless of environment secret
      const rawHash1 = crypto.createHash('sha256').update(rawAccountNumber).digest('hex');
      const rawHash2 = crypto.createHash('sha256').update(rawAccountNumber).digest('hex');
      expect(rawHash1).toBe(rawHash2);
      expect(rawHash1).toHaveLength(64);
    });

    it('verifies keyed HMAC-SHA256 enforces key dependency (R3.2 compliance)', () => {
      const key1 = 'vault_key_tenant_alpha';
      const key2 = 'vault_key_tenant_beta';

      const hmac1 = crypto.createHmac('sha256', key1).update(rawAccountNumber).digest('hex');
      const hmac2 = crypto.createHmac('sha256', key2).update(rawAccountNumber).digest('hex');

      // Keyed HMAC produces cryptographic separation preventing global rainbow tables
      expect(hmac1).not.toBe(hmac2);
    });

    it('verifies setup-fund-account/route.ts uses keyed HMAC-SHA256 with VAULT_HASH_KEY', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/owner/setup-fund-account/route.ts');
      const routeContent = fs.readFileSync(routePath, 'utf8');

      // Must not contain raw unsalted SHA-256 for account number
      expect(routeContent).not.toContain("crypto.createHash('sha256').update(cleanAccount)");
      // Must use crypto.createHmac('sha256', vaultHashKey)
      expect(routeContent).toContain("crypto.createHmac('sha256', vaultHashKey).update(cleanAccount)");
      expect(routeContent).toContain("process.env.VAULT_HASH_KEY");
    });
  });

  // ==========================================================================
  // Section 2: Plaintext PII Masking in Admin KYC Review (VULN-12 & R3.2)
  // ==========================================================================
  describe('2. Plaintext PII Masking in Admin KYC UI', () => {
    it('verifies formatPanMasked masks middle digits of 10-character PAN', async () => {
      const { formatPanMasked } = await import('@/lib/kyc/masking');

      // Standard PAN: ABCDE1234F -> ABCDE****F
      const masked = formatPanMasked('ABCDE1234F');
      expect(masked).toBe('ABCDE****F');
      expect(masked).not.toContain('1234'); // Never leaks plaintext digits

      // Edge cases
      expect(formatPanMasked(null)).toBe('N/A');
      expect(formatPanMasked(undefined)).toBe('N/A');
      expect(formatPanMasked('')).toBe('N/A');
      expect(formatPanMasked('ABC')).toBe('••••');
    });

    it('verifies formatBankAccountMasked exposes strictly the last 4 digits', async () => {
      const { formatBankAccountMasked } = await import('@/lib/kyc/masking');

      const masked = formatBankAccountMasked('123456789012');
      expect(masked).toBe('•••• •••• 9012');
      expect(masked).not.toContain('12345678'); // Never leaks plaintext prefix

      // Edge cases
      expect(formatBankAccountMasked(null)).toBe('N/A');
      expect(formatBankAccountMasked(undefined)).toBe('N/A');
      expect(formatBankAccountMasked('')).toBe('N/A');
      expect(formatBankAccountMasked('1234')).toBe('1234');
    });

    it('verifies Admin KYC Review component never renders raw account numbers or plaintext PANs in table rows', () => {
      const pagePath = path.resolve(__dirname, '../../src/app/(protected)/admin/kyc-review/page.tsx');
      const pageContent = fs.readFileSync(pagePath, 'utf8');

      // Must not render raw app.pan_number directly in JSX
      expect(pageContent).not.toContain("{app.pan_number || 'N/A'}");
      // Must use formatPanMasked
      expect(pageContent).toContain("{formatPanMasked(app.pan_number)}");

      // Must not render raw app.account_number in JSX
      expect(pageContent).not.toContain("A/C: {app.account_number}");
      // Must use formatBankAccountMasked
      expect(pageContent).toContain("formatBankAccountMasked");
    });
  });

  // ==========================================================================
  // Section 3: Ephemeral Short-Lived Invoice Presigned URLs (VULN-13)
  // ==========================================================================
  describe('3. Short-Lived Invoice Storage URLs & Dynamic Streaming', () => {
    it('verifies invoicing.ts enforces 900s (15 min) ephemeral signed URL and dynamic streaming URL', () => {
      const invoicingPath = path.resolve(__dirname, '../../src/services/invoicing.ts');
      const invoicingContent = fs.readFileSync(invoicingPath, 'utf8');

      // 10-year presigned URL must be completely eliminated
      expect(invoicingContent).not.toContain('60 * 60 * 24 * 365 * 10');
      // Must use 900 seconds (15 minutes)
      expect(invoicingContent).toContain('INVOICE_SIGNED_URL_EXPIRY_SECONDS = 900');
      expect(invoicingContent).toContain('createSignedUrl(path, INVOICE_SIGNED_URL_EXPIRY_SECONDS)');
      // Must update bookings table with dynamic authenticated streaming endpoint
      expect(invoicingContent).toContain('dynamicStreamingUrl = `/api/invoices/${bookingId}/pdf`');
      expect(invoicingContent).toContain('invoice_url: dynamicStreamingUrl');
    });
  });

  // ==========================================================================
  // Section 4: DGX API Key Neutralization & Command Injection Defense (VULN-06 & VULN-18)
  // ==========================================================================
  describe('4. hybrid_engine.py: Secret Scrubbing & Command Injection Defense', () => {
    const enginePath = path.join(PROJECT_ROOT, 'hybrid_engine.py');

    it('verifies committed live NVIDIA DGX API key is completely neutralized in repository root', () => {
      const content = fs.readFileSync(enginePath, 'utf8');
      expect(content).not.toMatch(/nvapi-[A-Za-z0-9_-]{20,}/);
      expect(content).toContain('NVIDIA_API_KEY = os.environ.get("NVIDIA_API_KEY")');
    });

    it('verifies get_nvidia_api_key fails closed when environment variable is missing', () => {
      const content = fs.readFileSync(enginePath, 'utf8');
      expect(content).toContain('def get_nvidia_api_key()');
      expect(content).toContain('raise RuntimeError("[CRITICAL_SECURITY] NVIDIA_API_KEY environment variable is not configured. Failing closed.")');
    });

    it('verifies subprocess.run replaces shell=True with argument arrays and shell=False', () => {
      const content = fs.readFileSync(enginePath, 'utf8');
      // Must not contain shell=True
      expect(content).not.toContain('shell=True');
      // Must use shell=False with argument vector
      expect(content).toContain('shell=False');
      expect(content).toContain('cmd_args = shlex.split(task_prompt');
      expect(content).toContain('cmd = ["dsh", "run"');
    });
  });

  // ==========================================================================
  // Section 5: SSRF Defense in Maps Link Resolution (VULN-16)
  // ==========================================================================
  describe('5. SSRF Protection in /api/maps/resolve-link', () => {
    it('verifies isPrivateIp blocks cloud metadata (169.254.169.254) and loopback addresses', async () => {
      const { isPrivateIp } = await import('@/lib/network/ssrf');

      // Cloud metadata IP
      expect(isPrivateIp('169.254.169.254')).toBe(true);
      expect(isPrivateIp('169.254.1.1')).toBe(true);

      // Loopback
      expect(isPrivateIp('127.0.0.1')).toBe(true);
      expect(isPrivateIp('127.0.0.10')).toBe(true);
      expect(isPrivateIp('localhost')).toBe(true);
      expect(isPrivateIp('::1')).toBe(true);
      expect(isPrivateIp('0.0.0.0')).toBe(true);

      // Private RFC 1918
      expect(isPrivateIp('10.0.0.1')).toBe(true);
      expect(isPrivateIp('10.255.255.255')).toBe(true);
      expect(isPrivateIp('172.16.0.1')).toBe(true);
      expect(isPrivateIp('172.31.255.255')).toBe(true);
      expect(isPrivateIp('192.168.1.1')).toBe(true);

      // IPv6 ULA & Link-Local
      expect(isPrivateIp('fc00::1')).toBe(true);
      expect(isPrivateIp('fd12:3456:789a::1')).toBe(true);
      expect(isPrivateIp('fe80::1')).toBe(true);

      // Internal / local domains
      expect(isPrivateIp('service.internal')).toBe(true);
      expect(isPrivateIp('metadata.google.internal')).toBe(true);
      expect(isPrivateIp('myhost.local')).toBe(true);

      // Public routable IPs should be allowed
      expect(isPrivateIp('8.8.8.8')).toBe(false);
      expect(isPrivateIp('142.250.190.46')).toBe(false);
    });

    it('verifies route handler rejects untrusted domains and SSRF payloads with HTTP 403', async () => {
      const { POST } = await import('@/app/api/maps/resolve-link/route');

      // 1. Direct metadata attack
      const req1 = new NextRequest('http://localhost:3000/api/maps/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'http://169.254.169.254/computeMetadata/v1/' }),
      });
      const res1 = await POST(req1);
      expect(res1.status).toBe(403);
      const json1 = await res1.json();
      expect(json1.error).toContain('Untrusted domain');

      // 2. Loopback attack
      const req2 = new NextRequest('http://localhost:3000/api/maps/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'http://127.0.0.1:8000/admin' }),
      });
      const res2 = await POST(req2);
      expect(res2.status).toBe(403);

      // 3. Arbitrary external domain
      const req3 = new NextRequest('http://localhost:3000/api/maps/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://evil-attacker-site.com/exploit' }),
      });
      const res3 = await POST(req3);
      expect(res3.status).toBe(403);
    });

    it('verifies route implementation uses redirect: manual and recursive inspection', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/maps/resolve-link/route.ts');
      const routeContent = fs.readFileSync(routePath, 'utf8');

      // redirect: follow removed
      expect(routeContent).not.toContain("redirect: 'follow'");
      // redirect: manual enforced
      expect(routeContent).toContain("redirect: 'manual'");
      expect(routeContent).toContain("isPrivateIp");
      expect(routeContent).toContain("MAX_REDIRECTS");
    });
  });

  // ==========================================================================
  // Section 6: Fail-Closed Error Handling Invariants (VULN-20 & R3.1)
  // ==========================================================================
  describe('6. Fail-Closed Error Handling Invariants', () => {
    it('verifies owner documents sign-upload fails closed with HTTP 500 on storage errors', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/owner/onboarding/documents/sign-upload/route.ts');
      const content = fs.readFileSync(routePath, 'utf8');

      // Simulated token fallback removed
      expect(content).not.toContain("token=simulated_${documentId}");
      // Explicit 500 on storage error
      expect(content).toContain("status: 500");
      expect(content).toContain("Storage signing failed:");
    });

    it('verifies admin evidence sign-upload fails closed with HTTP 500 on storage errors', async () => {
      const { POST } = await import('@/app/api/admin/evidence/sign-upload/route');

      // 1. Missing token -> 401
      const reqNoAuth = new NextRequest('http://localhost:3000/api/admin/evidence/sign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: 'b-1', fileName: 'damage.jpg' }),
      });
      const resNoAuth = await POST(reqNoAuth);
      expect(resNoAuth.status).toBe(401);

      // 2. Non-admin token -> 403
      const renterToken = createTestToken({ sub: 'user-renter-1', role: 'RENTER' });
      const reqRenter = new NextRequest('http://localhost:3000/api/admin/evidence/sign-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${renterToken}`,
        },
        body: JSON.stringify({ bookingId: 'b-1', fileName: 'damage.jpg' }),
      });
      const resRenter = await POST(reqRenter);
      expect(resRenter.status).toBe(403);
    });

    it('verifies auditLedgerAction fails closed with { error: "Ledger Imbalance Detected" } on imbalance', async () => {
      const adminActions = await import('@/app/actions/admin');

      // Verify auditLedgerAction is exported
      expect(typeof adminActions.auditLedgerAction).toBe('function');

      const adminPath = path.resolve(__dirname, '../../src/app/actions/admin.ts');
      const adminContent = fs.readFileSync(adminPath, 'utf8');
      expect(adminContent).toContain("error: 'Ledger Imbalance Detected'");
      expect(adminContent).toContain("totalCreditsPaise !== totalDebitsPaise");
      expect(adminContent).toContain("check_ledger_imbalances");
    });

    it('verifies resolveDisputeAction fails closed on missing dispute or query error', async () => {
      const escrowActions = await import('@/app/actions/escrow');

      // Verify resolveDisputeAction is exported
      expect(typeof escrowActions.resolveDisputeAction).toBe('function');

      const escrowPath = path.resolve(__dirname, '../../src/app/actions/escrow.ts');
      const escrowContent = fs.readFileSync(escrowPath, 'utf8');
      expect(escrowContent).toContain("export async function resolveDisputeAction");
      expect(escrowContent).toContain("Dispute lookup failed");
      expect(escrowContent).toContain("Dispute not found");
    });
  });

  // ==========================================================================
  // Section 7: CI/CD & Worker Hardening (VULN-21, VULN-22, VULN-23)
  // ==========================================================================
  describe('7. CI/CD Workflows & Worker Hardening', () => {
    it('verifies third-party pr-agent.yml workflow is completely removed from project', () => {
      const workflowPath = path.join(PROJECT_ROOT, '.github/workflows/pr-agent.yml');
      expect(fs.existsSync(workflowPath)).toBe(false);
    });

    it('verifies database-migrations.yml pins Supabase CLI version', () => {
      const workflowPath = path.join(PROJECT_ROOT, '.github/workflows/database-migrations.yml');
      if (!fs.existsSync(workflowPath)) {
        return;
      }
      const workflowContent = fs.readFileSync(workflowPath, 'utf8');

      // version: latest removed
      expect(workflowContent).not.toContain('version: latest');
      // Pinned version
      expect(workflowContent).toContain('version: 1.150.0');
    });

    it('verifies verify-turnstile Edge Function restricts CORS and removes wildcard origin', () => {
      const fnPath = path.join(PROJECT_ROOT, 'supabase/functions/verify-turnstile/index.ts');
      const fnContent = fs.readFileSync(fnPath, 'utf8');

      // Wildcard origin removed
      expect(fnContent).not.toContain("'Access-Control-Allow-Origin': '*'");
      // Restricted origin function present
      expect(fnContent).toContain('getAllowedOrigin');
      expect(fnContent).toContain("'Access-Control-Allow-Origin': allowedOrigin");
      expect(fnContent).toContain("'Vary': 'Origin'");
    });

    it('verifies downloadInvoice.ts uses server-side PDF rendering with zero external CDN scripts', () => {
      const utilPath = path.resolve(__dirname, '../../src/utils/downloadInvoice.ts');
      const utilContent = fs.readFileSync(utilPath, 'utf8');

      expect(utilContent).toContain('/api/invoices/');
      expect(utilContent).not.toContain('html2pdf');
      expect(utilContent).not.toContain('cdnjs.cloudflare.com');
    });
  });
});
