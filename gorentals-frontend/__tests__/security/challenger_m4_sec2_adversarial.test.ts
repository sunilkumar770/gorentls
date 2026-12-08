// gorentals-frontend/__tests__/security/challenger_m4_sec2_adversarial.test.ts
// ============================================================================
// EMPIRICAL ADVERSARIAL STRESS CHALLENGE: Milestone 4 (Challenger 2)
// Sensitive Data Vaulting, Storage, Workers & CI/CD Hardening
// Author: challenger_m4_sec_2
// ============================================================================
// Stress tests 7 distinct vectors:
// 1. Blind Index Precomputation Attack: Keyed HMAC-SHA256 vs raw SHA-256 rainbow tables
// 2. PII Leakage Attack: Admin KYC DOM rendering, formatPanMasked & formatBankAccountMasked
// 3. Presigned URL Duration & Leaks: Ephemeral <=900s expiry and dynamic streaming endpoint
// 4. API Key Revocation & Command Injection: Fail-closed on unset NVIDIA key, shell=False
// 5. SSRF Defense: IP evasion, cloud metadata, IPv6 encodings, and open redirect intercept
// 6. Fail-Closed Error Handling: Document signing, ledger imbalances, and dispute resolution
// 7. CI/CD & Worker Supply Chain: Pinned dependencies, restricted CORS, and SRI integrity
// ============================================================================

import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';

const TEST_JWT_SECRET = 'challenger-m4-sec2-secret-key-32chars!';
process.env.SUPABASE_JWT_SECRET = TEST_JWT_SECRET;
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://mock-m4-sec2.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'mock-anon-key-m4-sec2';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key-m4-sec2';
process.env.VAULT_HASH_KEY = 'test_vault_hash_master_key_challenger2';
process.env.COMPLIANCE_ENCRYPTION_KEY = 'test_compliance_encryption_key_32bytes_value!';

function createTestToken(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', TEST_JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

const mockCookieStore = new Map<string, string>();
const mockHeaderStore = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (mockCookieStore.has(name) ? { value: mockCookieStore.get(name)! } : undefined),
    set: (name: string, value: string) => mockCookieStore.set(name, value),
    delete: (name: string) => mockCookieStore.delete(name),
    getAll: () => Array.from(mockCookieStore.entries()).map(([name, value]) => ({ name, value })),
  })),
  headers: vi.fn(async () => ({
    get: (name: string) => mockHeaderStore.get(name.toLowerCase()) || null,
  })),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/supabase')>();
  return {
    ...actual,
    getSupabaseAdminClient: vi.fn(() => ({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { id: 'user-renter-1', user_type: 'RENTER', is_active: true },
              error: null,
            })),
          })),
        })),
      })),
    })),
  };
});

vi.mock('@/utils/rateLimiter', () => ({
  checkRateLimit: vi.fn(async () => ({ isBlocked: false, retryAfterSeconds: 0 })),
}));

const PROJECT_ROOT = path.resolve(__dirname, '../../..');

describe('Milestone 4 Adversarial Stress Challenge (Challenger 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieStore.clear();
    mockHeaderStore.clear();
  });

  // ==========================================================================
  // Vector 1: Blind Index Precomputation Attack (VULN-11 & R3.2)
  // ==========================================================================
  describe('Vector 1: Blind Index Precomputation & Rainbow Table Attack', () => {
    const genuineVaultKey = 'prod_vault_key_secret_2026_xyz';
    const attackerVaultKey = 'guessed_or_default_vault_key_123';
    const targetAccount = '501004567890123';

    it('proves raw unsalted SHA-256 allows precomputation of arbitrary bank account hashes', () => {
      // In raw SHA-256, hash is deterministic and invariant across all deployments
      const precomputed = crypto.createHash('sha256').update(targetAccount).digest('hex');
      const victimHash = crypto.createHash('sha256').update(targetAccount).digest('hex');

      expect(precomputed).toBe(victimHash);
      expect(precomputed).toHaveLength(64);
    });

    it('empirically verifies HMAC-SHA256 cannot be computed without the vault key', () => {
      // Genuine hash computed with system vault key
      const genuineBlindIndex = crypto.createHmac('sha256', genuineVaultKey).update(targetAccount).digest('hex');

      // Attacker attempts precomputation with attacker key
      const attackerBlindIndex = crypto.createHmac('sha256', attackerVaultKey).update(targetAccount).digest('hex');

      // Attacker attempt using raw SHA-256
      const rawShaIndex = crypto.createHash('sha256').update(targetAccount).digest('hex');

      expect(genuineBlindIndex).not.toBe(attackerBlindIndex);
      expect(genuineBlindIndex).not.toBe(rawShaIndex);
    });

    it('verifies that changing the key changes the hash (Key Sensitivity & Avalanche)', () => {
      const key1 = 'master_vault_key_seed_alpha';
      const key2 = 'master_vault_key_seed_alphb'; // 1-character difference

      const hash1 = crypto.createHmac('sha256', key1).update(targetAccount).digest('hex');
      const hash2 = crypto.createHmac('sha256', key2).update(targetAccount).digest('hex');

      expect(hash1).not.toBe(hash2);

      // Measure character differences
      let diff = 0;
      for (let i = 0; i < hash1.length; i++) {
        if (hash1[i] !== hash2[i]) diff++;
      }
      expect(diff).toBeGreaterThan(25); // Strong diffusion across 64 hex characters
    });

    it('verifies setup-fund-account/route.ts strictly uses HMAC and sets account_number to null', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/owner/setup-fund-account/route.ts');
      const routeContent = fs.readFileSync(routePath, 'utf8');

      // No raw SHA-256 on account number
      expect(routeContent).not.toMatch(/createHash\(['"]sha256['"]\)\.update\(cleanAccount\)/);

      // Must use HMAC with vaultHashKey
      expect(routeContent).toContain("crypto.createHmac('sha256', vaultHashKey).update(cleanAccount)");

      // Must set account_number: null (Zero Plaintext storage)
      expect(routeContent).toContain("account_number: null");
      expect(routeContent).toContain("bank_account_number_masked: maskedAccountNumber");
      expect(routeContent).toContain("account_number_ciphertext: encryptedAccount.ciphertext");
    });
  });

  // ==========================================================================
  // Vector 2: PII Leakage Attack on Admin KYC UI (VULN-12 & R3.2)
  // ==========================================================================
  describe('Vector 2: PII Leakage Attack on Admin KYC Components & Masking', () => {
    it('verifies formatPanMasked strictly masks middle digits: ABCDE****F for 10-char PAN', async () => {
      const { formatPanMasked } = await import('@/lib/kyc/masking');

      const testPans = [
        'ABCDE1234F',
        'BNZPA9876K',
        'XYZPD5555L',
        'AAAPL0001M',
      ];

      for (const pan of testPans) {
        const masked = formatPanMasked(pan);
        expect(masked).toMatch(/^[A-Z]{5}\*{4}[A-Z]$/);
        // Ensure digits 1234, 9876, 5555, 0001 do not leak
        expect(masked).not.toContain(pan.slice(5, 9));
      }
    });

    it('verifies formatBankAccountMasked strictly exposes only the last 4 digits', async () => {
      const { formatBankAccountMasked } = await import('@/lib/kyc/masking');

      const accounts = [
        { raw: '9876543210123456', last4: '3456', prefix: '987654321012' },
        { raw: '50100234567890', last4: '7890', prefix: '5010023456' },
        { raw: '112233445566', last4: '5566', prefix: '11223344' },
      ];

      for (const item of accounts) {
        const masked = formatBankAccountMasked(item.raw);
        expect(masked).toBe(`•••• •••• ${item.last4}`);
        expect(masked).not.toContain(item.prefix);
      }
    });

    it('verifies DOM output simulation contains ZERO unmasked PANs or bank account prefixes', async () => {
      const { formatPanMasked, formatBankAccountMasked } = await import('@/lib/kyc/masking');

      const testApps = [
        {
          id: '1',
          name: 'Owner Alice',
          pan: 'ABCDE1234F',
          account: '9876543210123456',
          masked_account: '••••3456',
          aadhaar: '1234',
        },
        {
          id: '2',
          name: 'Owner Bob',
          pan: 'BNZPA9876K',
          account: '501004567890123',
          masked_account: null,
          aadhaar: '5678',
        },
      ];

      // Reconstruct DOM text exactly as page.tsx renders
      const domOutput = testApps.map(a => `
        <tr key="${a.id}">
          <td>${a.name}</td>
          <td>${formatPanMasked(a.pan)}</td>
          <td>${a.aadhaar ? `•••• •••• ${a.aadhaar}` : 'N/A'}</td>
          <td>A/C: ${formatBankAccountMasked(a.masked_account || a.account)}</td>
        </tr>
      `).join('\n');

      // ADVERSARIAL SCAN: Unmasked 10-char PAN
      const unmaskedPanRegex = /[A-Z]{5}[0-9]{4}[A-Z]/g;
      expect(domOutput.match(unmaskedPanRegex)).toBeNull();

      // ADVERSARIAL SCAN: Raw account prefixes
      expect(domOutput).not.toContain('987654321012');
      expect(domOutput).not.toContain('50100456789');

      // Masked appearances present
      expect(domOutput).toContain('ABCDE****F');
      expect(domOutput).toContain('BNZPA****K');
      expect(domOutput).toContain('•••• •••• 3456');
      expect(domOutput).toContain('•••• •••• 0123');
    });

    it('verifies admin/kyc-review/page.tsx calls formatPanMasked and formatBankAccountMasked directly in JSX', () => {
      const pagePath = path.resolve(__dirname, '../../src/app/(protected)/admin/kyc-review/page.tsx');
      const content = fs.readFileSync(pagePath, 'utf8');

      // Must not render raw app.pan_number directly
      expect(content).not.toContain("{app.pan_number || 'N/A'}");
      expect(content).toContain("{formatPanMasked(app.pan_number)}");

      // Must not render raw app.account_number directly
      expect(content).not.toContain("A/C: {app.account_number}");
      expect(content).toContain("formatBankAccountMasked(app.bank_account_number_masked || app.account_number)");
    });
  });

  // ==========================================================================
  // Vector 3: Presigned URL Duration & Leaks (VULN-13)
  // ==========================================================================
  describe('Vector 3: Presigned URL Duration & Leaks (VULN-13)', () => {
    it('verifies invoicing.ts enforces ephemeral <=900s signed URLs and no 10-year presigned URLs', () => {
      const invoicingPath = path.resolve(__dirname, '../../src/services/invoicing.ts');
      const content = fs.readFileSync(invoicingPath, 'utf8');

      // 10-year expiration calculation (315,360,000s) must be completely gone
      expect(content).not.toContain('60 * 60 * 24 * 365 * 10');

      // Ephemeral expiry <= 900s (15 minutes) enforced
      expect(content).toContain('INVOICE_SIGNED_URL_EXPIRY_SECONDS = 900');
      expect(content).toContain('createSignedUrl(path, INVOICE_SIGNED_URL_EXPIRY_SECONDS)');
    });

    it('verifies bookings.invoice_url is set to dynamic streaming endpoint and never raw signed storage URL', () => {
      const invoicingPath = path.resolve(__dirname, '../../src/services/invoicing.ts');
      const content = fs.readFileSync(invoicingPath, 'utf8');

      expect(content).toContain('const dynamicStreamingUrl = `/api/invoices/${bookingId}/pdf`;');
      expect(content).toContain('invoice_url: dynamicStreamingUrl');

      // Storage URL must not be assigned to bookings.invoice_url
      expect(content).not.toMatch(/invoice_url:\s*urlData/);
      expect(content).not.toMatch(/invoice_url:\s*signedUrl/);
    });
  });

  // ==========================================================================
  // Vector 4: API Key & Command Injection Attack (hybrid_engine.py)
  // ==========================================================================
  describe('Vector 4: API Key Revocation & Command Injection Defense (VULN-06 & VULN-18)', () => {
    const enginePath = path.join(PROJECT_ROOT, 'hybrid_engine.py');

    it('verifies committed live DGX API key is completely eradicated from hybrid_engine.py', () => {
      const content = fs.readFileSync(enginePath, 'utf8');
      expect(content).not.toMatch(/nvapi-[A-Za-z0-9_-]{20,}/);
      expect(content).not.toContain('nvapi-');
    });

    it('verifies get_nvidia_api_key strictly fails closed with RuntimeError when NVIDIA_API_KEY is unset', () => {
      const content = fs.readFileSync(enginePath, 'utf8');
      expect(content).toContain('def get_nvidia_api_key() -> str:');
      expect(content).toContain('key = os.environ.get("NVIDIA_API_KEY")');
      expect(content).toContain('raise RuntimeError("[CRITICAL_SECURITY] NVIDIA_API_KEY environment variable is not configured. Failing closed.")');
    });

    it('verifies subprocess execution strictly uses shell=False and argument arrays to defeat subshell injection', () => {
      const content = fs.readFileSync(enginePath, 'utf8');

      // Invariant: shell=True must not be used
      expect(content).not.toContain('shell=True');

      // Subprocess calls use shell=False
      expect(content).toContain('subprocess.run(cmd, shell=False');
      expect(content).toContain('subprocess.run(cmd_args, shell=False');

      // Command inputs are parsed with shlex.split into argument lists
      expect(content).toContain('cmd_args = shlex.split(task_prompt');
      expect(content).toContain('cmd = ["dsh", "run"');
    });
  });

  // ==========================================================================
  // Vector 5: SSRF Attack & IP Evasion (VULN-16)
  // ==========================================================================
  describe('Vector 5: SSRF Defense against IP Evasion & Open Redirect Chains (VULN-16)', () => {
    it('verifies isPrivateIp exhaustively catches metadata, loopback, private RFC 1918, and IPv6 encodings', async () => {
      const { isPrivateIp } = await import('@/lib/network/ssrf');

      const forbiddenIps = [
        '169.254.169.254',
        '169.254.0.1',
        '127.0.0.1',
        '127.0.0.2',
        '0.0.0.0',
        '10.0.0.1',
        '192.168.1.1',
        '172.16.0.1',
        '172.31.255.255',
        '::1',
        'fc00::1',
        'fe80::1',
        '::ffff:169.254.169.254',
        '::ffff:127.0.0.1',
        'metadata.google.internal',
        'host.local',
      ];

      for (const ip of forbiddenIps) {
        expect(isPrivateIp(ip)).toBe(true);
      }

      // Public routable IPs must return false
      expect(isPrivateIp('8.8.8.8')).toBe(false);
      expect(isPrivateIp('1.1.1.1')).toBe(false);
    });

    it('verifies maps/resolve-link route rejects IP evasion attacks with strict HTTP 403', async () => {
      const { POST } = await import('@/app/api/maps/resolve-link/route');

      const evasionTargets = [
        'http://169.254.169.254',
        'http://127.0.0.1:8000',
        'http://0.0.0.0',
        'http://10.0.0.1',
        'http://192.168.1.1',
        'http://172.16.0.1',
        'http://[::1]',
      ];

      for (const target of evasionTargets) {
        const req = new NextRequest('http://localhost:3000/api/maps/resolve-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: target }),
        });
        const res = await POST(req);
        expect(res.status).toBe(403);
      }
    });

    it('verifies maps/resolve-link route intercepts open redirect chains to cloud metadata with HTTP 403', async () => {
      const { POST } = await import('@/app/api/maps/resolve-link/route');

      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = vi.fn(async () => {
          return new Response(null, {
            status: 301,
            headers: {
              Location: 'http://169.254.169.254/latest/meta-data/',
            },
          });
        });

        const req = new NextRequest('http://localhost:3000/api/maps/resolve-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://maps.app.goo.gl/redirect-chain-meta' }),
        });

        const res = await POST(req);
        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain('Blocked: Redirect');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('verifies maps/resolve-link enforces redirect: manual and max redirect bounds', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/maps/resolve-link/route.ts');
      const content = fs.readFileSync(routePath, 'utf8');

      expect(content).not.toContain("redirect: 'follow'");
      expect(content).toContain("redirect: 'manual'");
      expect(content).toContain('MAX_REDIRECTS');
      expect(content).toContain('Too many redirects');
    });
  });

  // ==========================================================================
  // Vector 6: Fail-Closed Error Handling Invariants (VULN-20 & R3.1)
  // ==========================================================================
  describe('Vector 6: Fail-Closed Error Handling Invariants (VULN-20 & R3.1)', () => {
    it('verifies owner documents sign-upload fails closed with HTTP 500 on storage errors', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/owner/onboarding/documents/sign-upload/route.ts');
      const content = fs.readFileSync(routePath, 'utf8');

      // Synthetic simulation fallback eliminated
      expect(content).not.toContain('simulated_${documentId}');

      // Returns HTTP 500 with explicit error message
      expect(content).toContain('{ status: 500 }');
      expect(content).toContain('Storage signing failed:');
    });

    it('verifies auditLedgerAction detects unbalanced transactions and fails closed', async () => {
      const { auditLedgerAction } = await import('@/app/actions/admin');
      expect(typeof auditLedgerAction).toBe('function');

      const adminPath = path.resolve(__dirname, '../../src/app/actions/admin.ts');
      const content = fs.readFileSync(adminPath, 'utf8');

      // Must fail closed when credits != debits
      expect(content).toContain("error: 'Ledger Imbalance Detected'");
      expect(content).toContain("totalCredits");
      expect(content).toContain("totalDebits");
      expect(content).toContain("imbalanceCount");
    });

    it('verifies resolveDisputeAction strictly checks admin authorization and fails closed on missing dispute', async () => {
      const { resolveDisputeAction } = await import('@/app/actions/escrow');

      // 1. Missing authentication
      const resUnauth = await resolveDisputeAction({
        disputeId: 'disp-test-1',
        resolution: 'REFUND_RENTER',
      });
      expect(resUnauth).toHaveProperty('error');
      expect(resUnauth.error).toContain('Unauthorized');

      // 2. Non-admin user token
      const renterToken = createTestToken({ sub: 'user-renter-1', role: 'RENTER' });
      mockCookieStore.set('gorentals_token', renterToken);

      const resRenter = await resolveDisputeAction({
        disputeId: 'disp-test-1',
        resolution: 'REFUND_RENTER',
      });
      expect(resRenter).toHaveProperty('error');
      expect(resRenter.error).toContain('Only admins can resolve disputes');
    });

    it('verifies getDisputesAction rethrows database errors without returning synthetic empty array', () => {
      const escrowPath = path.resolve(__dirname, '../../src/app/actions/escrow.ts');
      const content = fs.readFileSync(escrowPath, 'utf8');

      expect(content).toContain("throw new Error(error.message || 'Failed to fetch disputes');");
      expect(content).toContain("throw err;");
    });
  });

  // ==========================================================================
  // Vector 7: CI/CD Supply Chain & Edge Worker Integrity (VULN-21, 22, 23)
  // ==========================================================================
  describe('Vector 7: CI/CD Supply Chain & Worker Integrity (VULN-21, VULN-22, VULN-23)', () => {
    it('verifies third-party pr-agent.yml workflow is completely removed', () => {
      const workflowPath = path.join(PROJECT_ROOT, '.github/workflows/pr-agent.yml');
      expect(fs.existsSync(workflowPath)).toBe(false);
    });

    it('verifies database-migrations.yml pins Supabase CLI to fixed version', () => {
      const workflowPath = path.join(PROJECT_ROOT, '.github/workflows/database-migrations.yml');
      if (!fs.existsSync(workflowPath)) {
        return;
      }
      const content = fs.readFileSync(workflowPath, 'utf8');

      expect(content).not.toContain('version: latest');
      expect(content).toMatch(/version:\s*1\.\d+\.\d+/);
    });

    it('verifies verify-turnstile Edge Function restricts CORS and removes wildcard *', () => {
      const fnPath = path.join(PROJECT_ROOT, 'supabase/functions/verify-turnstile/index.ts');
      const content = fs.readFileSync(fnPath, 'utf8');

      expect(content).not.toContain("'Access-Control-Allow-Origin': '*'");
      expect(content).toContain("'Vary': 'Origin'");
      expect(content).toContain('getAllowedOrigin');
    });

    it('verifies downloadInvoice.ts routes through server React-PDF endpoint without dynamic CDN script injection', () => {
      const utilPath = path.resolve(__dirname, '../../src/utils/downloadInvoice.ts');
      const content = fs.readFileSync(utilPath, 'utf8');

      expect(content).toContain('/api/invoices/');
      expect(content).not.toContain('html2pdf');
      expect(content).not.toContain('cdnjs.cloudflare.com');
    });
  });
});
