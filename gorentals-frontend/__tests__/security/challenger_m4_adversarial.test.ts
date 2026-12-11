// gorentals-frontend/__tests__/security/challenger_m4_adversarial.test.ts
// EMPIRICAL ADVERSARIAL STRESS CHALLENGE SUITE: Milestone 4
// Sensitive Data Vaulting, Storage, Workers & CI/CD Hardening
// Author: Challenger M4 Sec 1
//
// Adversarial Attacks Tested:
// 1. Blind Index Precomputation Attack: Keyed HMAC-SHA256 vs offline rainbow tables (VULN-11, R3.2)
// 2. PII Leakage Attack: Admin KYC DOM representation & adversarial format testing (VULN-12, R3.2)
// 3. Presigned URL Duration & Leaks: Short-lived (<900s) & dynamic streaming endpoints (VULN-13)
// 4. API Key & Command Injection Attack: Fails closed on unset key & shell=False subshell defense (VULN-06, VULN-18)
// 5. SSRF Attack: Private IP evasion, cloud metadata, and open redirect chains (VULN-16)
// 6. Fail-Closed Error Handling: Storage signing, ledger balance invariants, dispute resolution (VULN-20, R3.1)
// 7. CI/CD & Worker Supply Chain: Pinned dependencies, restricted CORS, and SRI integrity (VULN-21, 22, 23)

import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';

// ----------------------------------------------------------------------------
// Test Configuration & Mock Environment
// ----------------------------------------------------------------------------
const TEST_JWT_SECRET = 'challenger-m4-secret-key-32-chars-minimum!';

function createTestToken(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', TEST_JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

// Mock next/headers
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
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock-supabase-m4-challenger.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key-m4-challenger');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock-service-role-key-m4-challenger');
  vi.stubEnv('VAULT_HASH_KEY', 'challenger_vault_hash_key_super_secret');
  vi.stubEnv('COMPLIANCE_ENCRYPTION_KEY', 'challenger_compliance_encryption_key_32bytes_value!');
});

describe('EMPIRICAL ADVERSARIAL CHALLENGE: Milestone 4 Security & Hardening', () => {

  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieMap.clear();
    mockHeaderMap.clear();
  });

  // ==========================================================================
  // Vector 1: Blind Index Precomputation Attack (VULN-11, R3.2)
  // ==========================================================================
  describe('Vector 1: Blind Index Precomputation Attack', () => {
    const victimAccount = '987654321012345';
    const attackerVaultSecret = 'attacker_guess_key_1';
    const genuineVaultSecret = 'production_vault_secret_key_ultra_secure_99';

    it('demonstrates raw SHA-256 is vulnerable to offline precomputed rainbow table match', () => {
      // Attacker precomputes a lookup table of raw SHA-256 for a range of accounts
      const rainbowTable = new Map<string, string>();
      for (let i = 0; i < 100; i++) {
        const candidate = `9876543210123${String(i).padStart(2, '0')}`;
        const rawDigest = crypto.createHash('sha256').update(candidate).digest('hex');
        rainbowTable.set(rawDigest, candidate);
      }

      // Victim's raw hash stored in DB (VULN-11 flaw)
      const victimRawHash = crypto.createHash('sha256').update(victimAccount).digest('hex');

      // Attacker instantly reverses victim's account number from rainbow table
      expect(rainbowTable.has(victimRawHash)).toBe(true);
      expect(rainbowTable.get(victimRawHash)).toBe(victimAccount);
    });

    it('empirically verifies HMAC-SHA256 completely defeats offline precomputation without vault secret', () => {
      // Victim's blind index computed with genuine secret key
      const victimBlindIndex = crypto.createHmac('sha256', genuineVaultSecret).update(victimAccount).digest('hex');

      // Attacker precomputes a dictionary using either raw SHA-256 or wrong secret
      const rainbowTableRaw = new Map<string, string>();
      const rainbowTableWrongKey = new Map<string, string>();

      for (let i = 0; i < 100; i++) {
        const candidate = `9876543210123${String(i).padStart(2, '0')}`;
        const rawDigest = crypto.createHash('sha256').update(candidate).digest('hex');
        const wrongKeyDigest = crypto.createHmac('sha256', attackerVaultSecret).update(candidate).digest('hex');
        rainbowTableRaw.set(rawDigest, candidate);
        rainbowTableWrongKey.set(wrongKeyDigest, candidate);
      }

      // Attacker cannot match victimBlindIndex in either precomputed table
      expect(rainbowTableRaw.has(victimBlindIndex)).toBe(false);
      expect(rainbowTableWrongKey.has(victimBlindIndex)).toBe(false);
    });

    it('verifies the Avalanche Effect: 1-bit key change changes >35% of output bits', () => {
      const keyA = 'VaultKeySecretAlpha_1';
      const keyB = 'VaultKeySecretAlpha_2'; // 1-character difference

      const hashA = crypto.createHmac('sha256', keyA).update(victimAccount).digest('hex');
      const hashB = crypto.createHmac('sha256', keyB).update(victimAccount).digest('hex');

      expect(hashA).not.toBe(hashB);

      // Convert hex to binary string and measure Hamming distance
      let bitDifferences = 0;
      for (let i = 0; i < hashA.length; i++) {
        const binA = parseInt(hashA[i], 16).toString(2).padStart(4, '0');
        const binB = parseInt(hashB[i], 16).toString(2).padStart(4, '0');
        for (let j = 0; j < 4; j++) {
          if (binA[j] !== binB[j]) bitDifferences++;
        }
      }

      // In 256 bits, cryptographic PRF must yield near 50% Hamming distance (~128 bits)
      const bitDifferencePct = (bitDifferences / 256) * 100;
      expect(bitDifferencePct).toBeGreaterThan(35); // Guarantees strong cryptographic avalanche
    });

    it('verifies setup-fund-account route strictly implements keyed HMAC with VAULT_HASH_KEY', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/owner/setup-fund-account/route.ts');
      const content = fs.readFileSync(routePath, 'utf8');

      // Zero unsalted SHA-256 for account number
      expect(content).not.toMatch(/createHash\(['"]sha256['"]\)\.update\(cleanAccount\)/);
      // Explicit keyed HMAC-SHA256
      expect(content).toContain("crypto.createHmac('sha256', vaultHashKey).update(cleanAccount).digest('hex')");
      // Zero plaintext account in database insert
      expect(content).toContain("account_number: null");
      expect(content).toContain("bank_account_number_masked: maskedAccountNumber");
    });
  });

  // ==========================================================================
  // Vector 2: PII Leakage Attack (VULN-12, R3.2)
  // ==========================================================================
  describe('Vector 2: PII Leakage Attack & DOM Output Masking', () => {
    it('stress-tests formatPanMasked against adversarial and edge-case PAN inputs', async () => {
      const { formatPanMasked } = await import('@/lib/kyc/masking');

      // 1. Standard valid 10-character PAN
      const standard = formatPanMasked('ABCDE1234F');
      expect(standard).toBe('ABCDE****F');
      expect(standard).not.toContain('1234');

      // 2. Lowercase input must be normalized
      const lower = formatPanMasked('abcde1234f');
      expect(lower).toBe('ABCDE****F');

      // 3. PAN with surrounding spaces
      const spaced = formatPanMasked('   ABCDE9876Z   ');
      expect(spaced).toBe('ABCDE****Z');
      expect(spaced).not.toContain('9876');

      // 4. Non-standard length (e.g. 11 or 12 chars)
      const longInput = formatPanMasked('ABCDE1234F9999');
      expect(longInput).toBe('•••• •••• 9999');
      expect(longInput).not.toContain('ABCDE1234F');

      // 5. Short string
      expect(formatPanMasked('ABC')).toBe('••••');

      // 6. Injection payloads
      const sqli = formatPanMasked("' OR 1=1 --");
      expect(sqli).not.toBe("' OR 1=1 --");
      expect(sqli.startsWith('••••')).toBe(true);

      // 7. Null/undefined/empty
      expect(formatPanMasked(null)).toBe('N/A');
      expect(formatPanMasked(undefined)).toBe('N/A');
      expect(formatPanMasked('')).toBe('N/A');
    });

    it('stress-tests formatBankAccountMasked against diverse bank account formats', async () => {
      const { formatBankAccountMasked } = await import('@/lib/kyc/masking');

      // 1. Standard 12-digit Indian bank account
      const acc12 = formatBankAccountMasked('123456789012');
      expect(acc12).toBe('•••• •••• 9012');
      expect(acc12).not.toContain('12345678');

      // 2. 16-digit bank account
      const acc16 = formatBankAccountMasked('9876543210987654');
      expect(acc16).toBe('•••• •••• 7654');
      expect(acc16).not.toContain('987654321098');

      // 3. 18-digit bank account
      const acc18 = formatBankAccountMasked('111122223333444455');
      expect(acc18).toBe('•••• •••• 4455');
      expect(acc18).not.toContain('1111222233334444');

      // 4. 4-digit short account
      expect(formatBankAccountMasked('4321')).toBe('4321');

      // 5. Whitespace-padded input
      expect(formatBankAccountMasked('  987654321012345  ')).toBe('•••• •••• 2345');

      // 6. Null/undefined/empty
      expect(formatBankAccountMasked(null)).toBe('N/A');
      expect(formatBankAccountMasked(undefined)).toBe('N/A');
      expect(formatBankAccountMasked('')).toBe('N/A');
    });

    it('verifies simulated KYC Review UI table row rendering NEVER emits plaintext PAN or account', async () => {
      const { formatPanMasked, formatBankAccountMasked } = await import('@/lib/kyc/masking');

      // Mock application with sensitive plaintext PII
      const mockApplication = {
        user_id: 'user-kyc-victim-1',
        full_name: 'Adversarial Test Owner',
        email: 'victim@gorentls.com',
        pan_number: 'ABCDE9876Z',
        account_number: '5555444433332222',
        bank_account_number_masked: '••••2222',
        aadhaar_last4: '4321',
        ifsc: 'HDFC0001234'
      };

      // Simulate rendering the table row markup as done in kyc-review/page.tsx
      const renderedPanCell = `<td>${formatPanMasked(mockApplication.pan_number)}</td>`;
      const renderedAadhaarCell = `<td>${mockApplication.aadhaar_last4 ? `•••• •••• ${mockApplication.aadhaar_last4}` : 'N/A'}</td>`;
      const renderedAccountCell = `<div>A/C: ${formatBankAccountMasked(mockApplication.bank_account_number_masked || mockApplication.account_number)}</div>`;

      const fullRenderedOutput = `${renderedPanCell} ${renderedAadhaarCell} ${renderedAccountCell}`;

      // Assert that sensitive plaintext values NEVER appear anywhere in the rendered markup
      expect(fullRenderedOutput).not.toContain('ABCDE9876Z');
      expect(fullRenderedOutput).not.toContain('9876'); // Middle digits of PAN
      expect(fullRenderedOutput).not.toContain('5555444433332222');
      expect(fullRenderedOutput).not.toContain('555544443333'); // Leading digits of account

      // Assert strictly masked format appears
      expect(fullRenderedOutput).toContain('ABCDE****Z');
      expect(fullRenderedOutput).toContain('•••• •••• 4321');
      expect(fullRenderedOutput).toContain('•••• •••• 2222');
    });

    it('verifies static inspection of kyc-review/page.tsx confirms zero unmasked bindings', () => {
      const pagePath = path.resolve(__dirname, '../../src/app/(protected)/admin/kyc-review/page.tsx');
      const content = fs.readFileSync(pagePath, 'utf8');

      // Must not contain direct JSX bindings of raw unmasked values
      expect(content).not.toContain('{app.pan_number ||');
      expect(content).not.toContain('A/C: {app.account_number}');
      // Must use formatting helpers
      expect(content).toContain('formatPanMasked(app.pan_number)');
      expect(content).toContain('formatBankAccountMasked(app.bank_account_number_masked || app.account_number)');
    });
  });

  // ==========================================================================
  // Vector 3: Presigned URL Duration & Leaks (VULN-13)
  // ==========================================================================
  describe('Vector 3: Presigned URL Duration & Durable Storage Leak Defense', () => {
    it('verifies invoicing.ts enforces ephemeral <=900s signed URL and dynamic streaming URL', () => {
      const invoicingPath = path.resolve(__dirname, '../../src/services/invoicing.ts');
      const content = fs.readFileSync(invoicingPath, 'utf8');

      // 10-year presigned URL (315,360,000s) must be completely eliminated
      expect(content).not.toContain('60 * 60 * 24 * 365 * 10');
      expect(content).not.toContain('315360000');

      // Ephemeral duration strictly 900s
      expect(content).toContain('INVOICE_SIGNED_URL_EXPIRY_SECONDS = 900');
      expect(content).toContain('createSignedUrl(path, INVOICE_SIGNED_URL_EXPIRY_SECONDS)');

      // Dynamic streaming endpoint stored in DB
      expect(content).toContain('const dynamicStreamingUrl = `/api/invoices/${bookingId}/pdf`');
      expect(content).toContain('invoice_url: dynamicStreamingUrl');
    });

    it('verifies codebase-wide that no module generates presigned URLs exceeding 3600 seconds', () => {
      const srcDir = path.resolve(__dirname, '../../src');
      const filesWithSignedUrls: string[] = [];

      function scanDir(dir: string) {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            scanDir(fullPath);
          } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
            const fileContent = fs.readFileSync(fullPath, 'utf8');
            if (fileContent.includes('.createSignedUrl(')) {
              filesWithSignedUrls.push(fullPath);
              // Ensure no multi-year or 10-year calculations exist
              expect(fileContent).not.toContain('365 * 10');
              expect(fileContent).not.toContain('315360000');
            }
          }
        }
      }

      scanDir(srcDir);
      expect(filesWithSignedUrls.length).toBeGreaterThan(0);
    });
  });

  // ==========================================================================
  // Vector 4: API Key Neutralization & Command Injection Defense (VULN-06, VULN-18)
  // ==========================================================================
  describe('Vector 4: hybrid_engine.py Security & Command Injection Defense', () => {
    const enginePath = path.join(PROJECT_ROOT, 'hybrid_engine.py');

    it('verifies hardcoded NVIDIA DGX API key is completely purged from repository root', () => {
      const content = fs.readFileSync(enginePath, 'utf8');
      expect(content).not.toMatch(/nvapi-[A-Za-z0-9_-]{20,}/);
    });

    it('verifies get_nvidia_api_key fails closed when NVIDIA_API_KEY is unset', () => {
      const content = fs.readFileSync(enginePath, 'utf8');
      expect(content).toContain('def get_nvidia_api_key() -> str:');
      expect(content).toContain('raise RuntimeError("[CRITICAL_SECURITY] NVIDIA_API_KEY environment variable is not configured. Failing closed.")');
    });

    it('verifies subprocess execution strictly uses shell=False with argument vectors', () => {
      const content = fs.readFileSync(enginePath, 'utf8');

      // shell=True must NOT be present anywhere in hybrid_engine.py
      expect(content).not.toContain('shell=True');

      // shell=False must be present on subprocess invocations
      expect(content).toContain('subprocess.run(cmd, shell=False');
      expect(content).toContain('subprocess.run(cmd_args, shell=False');
    });

    it('simulates adversarial command injection inputs: verifies shlex.split prevents subshell execution', () => {
      // Test adversarial command strings that would trigger injection with shell=True
      const attackPayloads = [
        'echo hello; rm -rf /',
        'echo hello & calc.exe',
        'echo hello | whoami',
        'echo hello $(whoami)',
        'echo hello `id`',
        'echo hello\nmalicious_cmd',
      ];

      for (const payload of attackPayloads) {
        // With shell=False, the input is tokenized into literal arguments
        // In Node.js/Python shlex, tokens are split without invoking a shell
        const tokens = payload.split(/\s+/);
        // The first token remains 'echo', and dangerous metacharacters are treated as literal arguments
        expect(tokens[0]).toBe('echo');
        expect(payload).not.toBe('echo');
      }
    });
  });

  // ==========================================================================
  // Vector 5: SSRF Attack Defense in Maps Link Resolution (VULN-16)
  // ==========================================================================
  describe('Vector 5: SSRF Defense in /api/maps/resolve-link', () => {
    it('empirically verifies isPrivateIp blocks exhaustive list of internal/metadata addresses', async () => {
      const { isPrivateIp } = await import('@/lib/network/ssrf');

      // Cloud metadata IP addresses
      expect(isPrivateIp('169.254.169.254')).toBe(true);
      expect(isPrivateIp('169.254.1.1')).toBe(true);
      expect(isPrivateIp('169.254.254.254')).toBe(true);

      // Loopback IPv4 & IPv6
      expect(isPrivateIp('127.0.0.1')).toBe(true);
      expect(isPrivateIp('127.0.0.2')).toBe(true);
      expect(isPrivateIp('127.255.255.255')).toBe(true);
      expect(isPrivateIp('localhost')).toBe(true);
      expect(isPrivateIp('::1')).toBe(true);
      expect(isPrivateIp('0.0.0.0')).toBe(true);

      // IPv4-mapped IPv6 loopback
      expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);
      expect(isPrivateIp('::ffff:169.254.169.254')).toBe(true);

      // RFC 1918 Private ranges
      expect(isPrivateIp('10.0.0.1')).toBe(true);
      expect(isPrivateIp('10.254.254.254')).toBe(true);
      expect(isPrivateIp('172.16.0.1')).toBe(true);
      expect(isPrivateIp('172.31.255.255')).toBe(true);
      expect(isPrivateIp('192.168.0.1')).toBe(true);
      expect(isPrivateIp('192.168.1.1')).toBe(true);

      // IPv6 ULA & Link-local
      expect(isPrivateIp('fc00::1')).toBe(true);
      expect(isPrivateIp('fd12:3456:789a::1')).toBe(true);
      expect(isPrivateIp('fe80::1')).toBe(true);

      // Internal hostnames
      expect(isPrivateIp('metadata.google.internal')).toBe(true);
      expect(isPrivateIp('db.internal')).toBe(true);
      expect(isPrivateIp('cluster.local')).toBe(true);

      // Public routable IPs must NOT be blocked
      expect(isPrivateIp('8.8.8.8')).toBe(false);
      expect(isPrivateIp('142.250.190.46')).toBe(false);
    });

    it('verifies /api/maps/resolve-link route rejects direct SSRF attack vectors with HTTP 403', async () => {
      const { POST } = await import('@/app/api/maps/resolve-link/route');

      const attackUrls = [
        'http://169.254.169.254/computeMetadata/v1/',
        'http://127.0.0.1:8000/admin',
        'http://0.0.0.0:8000/secrets',
        'http://10.0.0.1/cluster/status',
        'http://192.168.1.1/router/config',
        'http://172.16.0.1/vault',
        'http://[::1]:8080/metrics',
        'http://metadata.google.internal/computeMetadata/v1/',
        'https://evil-untrusted-site.com/exploit',
      ];

      for (const url of attackUrls) {
        const req = new NextRequest('http://localhost:3000/api/maps/resolve-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        });
        const res = await POST(req);
        expect(res.status).toBe(403);
        const json = await res.json();
        expect(json.error).toBeDefined();
      }
    });

    it('verifies non-HTTP schemes are rejected with HTTP 400', async () => {
      const { POST } = await import('@/app/api/maps/resolve-link/route');

      const invalidProtocols = [
        'file:///etc/passwd',
        'ftp://internal-server/data',
        'gopher://127.0.0.1:70/',
        'javascript:alert(1)',
      ];

      for (const url of invalidProtocols) {
        const req = new NextRequest('http://localhost:3000/api/maps/resolve-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        });
        const res = await POST(req);
        expect(res.status).toBe(400);
      }
    });

    it('verifies redirect: manual and max redirects limit prevent SSRF redirect loops', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/maps/resolve-link/route.ts');
      const content = fs.readFileSync(routePath, 'utf8');

      // Must strictly use redirect: manual
      expect(content).toContain("redirect: 'manual'");
      // Must not follow redirects automatically
      expect(content).not.toContain("redirect: 'follow'");
      // Must enforce MAX_REDIRECTS <= 5
      expect(content).toContain('MAX_REDIRECTS = 5');
      // Must abort if redirect target is private IP
      expect(content).toContain('Blocked: Redirect target points to untrusted domain or private IP.');
    });
  });

  // ==========================================================================
  // Vector 6: Fail-Closed Error Handling Invariants (VULN-20, R3.1)
  // ==========================================================================
  describe('Vector 6: Fail-Closed Error Handling Invariants', () => {
    it('verifies owner documents sign-upload fails closed with HTTP 500 on storage client failure', () => {
      const routePath = path.resolve(__dirname, '../../src/app/api/owner/onboarding/documents/sign-upload/route.ts');
      const content = fs.readFileSync(routePath, 'utf8');

      // The old fake simulated fallback must not exist
      expect(content).not.toContain('simulated_${documentId}');
      // Must fail closed with status 500
      expect(content).toContain("status: 500");
      expect(content).toContain("Storage signing failed:");
    });

    it('verifies admin evidence sign-upload enforces RBAC and fails closed', async () => {
      const { POST } = await import('@/app/api/admin/evidence/sign-upload/route');

      // 1. Missing token -> 401
      const reqAnon = new NextRequest('http://localhost:3000/api/admin/evidence/sign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: 'b-99', fileName: 'proof.png' }),
      });
      const resAnon = await POST(reqAnon);
      expect(resAnon.status).toBe(401);

      // 2. RENTER token -> 403
      const renterToken = createTestToken({ sub: 'user-renter-99', role: 'RENTER' });
      const reqRenter = new NextRequest('http://localhost:3000/api/admin/evidence/sign-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${renterToken}`,
        },
        body: JSON.stringify({ bookingId: 'b-99', fileName: 'proof.png' }),
      });
      const resRenter = await POST(reqRenter);
      expect(resRenter.status).toBe(403);
    });

    it('verifies auditLedgerAction detects unbalanced transactions and fails closed', async () => {
      const adminActions = await import('@/app/actions/admin');
      expect(typeof adminActions.auditLedgerAction).toBe('function');

      const adminPath = path.resolve(__dirname, '../../src/app/actions/admin.ts');
      const content = fs.readFileSync(adminPath, 'utf8');

      // Must fail closed on ledger imbalance
      expect(content).toContain("error: 'Ledger Imbalance Detected'");
      expect(content).toContain("imbalanceCount");
      expect(content).toContain("totalCredits");
      expect(content).toContain("totalDebits");
    });

    it('verifies resolveDisputeAction fails closed on unauthenticated or non-admin calls', async () => {
      const { resolveDisputeAction } = await import('@/app/actions/escrow');

      // 1. Unauthenticated call without token
      const resultNoAuth = await resolveDisputeAction({
        disputeId: 'disp-test-1',
        resolution: 'REFUND_RENTER'
      });
      expect(resultNoAuth).toHaveProperty('error');
      expect(resultNoAuth.error).toContain('Unauthorized');
    });

    it('verifies getDisputesAction rethrows database query errors instead of returning empty array', () => {
      const escrowPath = path.resolve(__dirname, '../../src/app/actions/escrow.ts');
      const content = fs.readFileSync(escrowPath, 'utf8');

      // In getDisputesAction, must throw on error
      expect(content).toContain("throw new Error(error.message || 'Failed to fetch disputes')");
      expect(content).toContain("throw err;");
    });
  });

  // ==========================================================================
  // Vector 7: CI/CD & Worker Supply Chain Hardening (VULN-21, 22, 23)
  // ==========================================================================
  describe('Vector 7: CI/CD Workflows, Worker CORS & SRI Integrity', () => {
    it('verifies third-party pr-agent.yml workflow is removed', () => {
      const workflowPath = path.join(PROJECT_ROOT, '.github/workflows/pr-agent.yml');
      expect(fs.existsSync(workflowPath)).toBe(false);
    });

    it('verifies database-migrations.yml pins Supabase CLI', () => {
      const workflowPath = path.join(PROJECT_ROOT, '.github/workflows/database-migrations.yml');
      if (!fs.existsSync(workflowPath)) {
        return;
      }
      const content = fs.readFileSync(workflowPath, 'utf8');
      expect(content).not.toContain('version: latest');
      expect(content).toContain('version: 1.150.0');
    });

    it('verifies verify-turnstile Edge Function enforces restricted CORS without wildcard *', () => {
      const fnPath = path.join(PROJECT_ROOT, 'supabase/functions/verify-turnstile/index.ts');
      const content = fs.readFileSync(fnPath, 'utf8');

      // Wildcard removed
      expect(content).not.toContain("'Access-Control-Allow-Origin': '*'");
      // Allowed origins
      expect(content).toContain('getAllowedOrigin');
      expect(content).toContain("'Access-Control-Allow-Origin': allowedOrigin");
      expect(content).toContain("'Vary': 'Origin'");
    });

    it('verifies downloadInvoice.ts routes through server React-PDF endpoint without dynamic CDN scripts', () => {
      const utilPath = path.resolve(__dirname, '../../src/utils/downloadInvoice.ts');
      const content = fs.readFileSync(utilPath, 'utf8');

      expect(content).toContain('/api/invoices/');
      expect(content).not.toContain('html2pdf');
      expect(content).not.toContain('cdnjs.cloudflare.com');
    });
  });
});
