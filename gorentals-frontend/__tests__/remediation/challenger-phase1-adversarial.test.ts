// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as jose from 'jose';
import { parseToken, verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { validateEnv } from '@/lib/validateEnv';

// Mirror of layout's getSafeActiveComplianceMode to test SSR fallback resilience
async function getSafeActiveComplianceMode(
  fetcher?: () => Promise<string>,
  timeoutMs = 2500
): Promise<string> {
  const envCheck = validateEnv('layout', { throwOnMissing: false });
  if (!envCheck.ok) {
    return 'DISCOVERY_ONLY';
  }
  if (!fetcher) {
    return 'STANDARD';
  }
  try {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<string>((resolve) => {
      timeoutHandle = setTimeout(() => {
        resolve('STANDARD');
      }, timeoutMs);
    });
    const result = await Promise.race([fetcher(), timeoutPromise]);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    return result || 'STANDARD';
  } catch {
    return 'STANDARD';
  }
}

describe('Challenger Phase 1 Adversarial Stress Harness', () => {
  const originalEnv = { ...process.env };
  const TEST_HS256_SECRET = 'a_very_secure_test_secret_for_hs256_verification_1234567890';

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // =========================================================================
  // Section 1: parseToken Adversarial Testing (jose decodeJwt replacement)
  // =========================================================================
  describe('1. parseToken Adversarial Robustness', () => {
    it('1.1 parses valid token with standard claims and default fallback role', async () => {
      const now = Math.floor(Date.now() / 1000);
      const secret = new TextEncoder().encode(TEST_HS256_SECRET);
      const token = await new jose.SignJWT({
        sub: 'usr_normal_123',
        email: 'renter@example.com',
        role: 'authenticated',
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt(now)
        .setExpirationTime(now + 3600)
        .sign(secret);

      const parsed = parseToken(token);
      expect(parsed).not.toBeNull();
      expect(parsed?.sub).toBe('usr_normal_123');
      expect(parsed?.email).toBe('renter@example.com');
      expect(parsed?.role).toBe('RENTER'); // Fallback for 'authenticated'
      expect(parsed?.userType).toBe('RENTER');
      expect(parsed?.exp).toBe(now + 3600);
      expect(parsed?.iat).toBe(now);
      expect(parsed?.fullName).toBe('');
    });

    it('1.2 parses server-controlled app_metadata.user_type and app_metadata.role', async () => {
      const secret = new TextEncoder().encode(TEST_HS256_SECRET);

      // app_metadata.user_type priority
      const token1 = await new jose.SignJWT({
        sub: 'usr_owner_1',
        app_metadata: { user_type: 'OWNER', role: 'RENTER' },
      })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(secret);

      const parsed1 = parseToken(token1);
      expect(parsed1?.role).toBe('OWNER');
      expect(parsed1?.userType).toBe('OWNER');

      // app_metadata.role fallback when user_type is absent
      const token2 = await new jose.SignJWT({
        sub: 'usr_admin_1',
        app_metadata: { role: 'ADMIN' },
      })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(secret);

      const parsed2 = parseToken(token2);
      expect(parsed2?.role).toBe('ADMIN');
    });

    it('1.3 normalizes ROLE_ prefix and casing correctly', async () => {
      const secret = new TextEncoder().encode(TEST_HS256_SECRET);
      const token = await new jose.SignJWT({
        sub: 'usr_vendor_1',
        role: 'ROLE_vendor_partner',
      })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(secret);

      const parsed = parseToken(token);
      expect(parsed?.role).toBe('VENDOR_PARTNER');
      expect(parsed?.userType).toBe('VENDOR_PARTNER');
    });

    it('1.4 resolves fullName from user_metadata.full_name or user_metadata.name', async () => {
      const secret = new TextEncoder().encode(TEST_HS256_SECRET);

      const token1 = await new jose.SignJWT({
        sub: 'usr_1',
        user_metadata: { full_name: 'Rohit Sharma' },
      })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(secret);
      expect(parseToken(token1)?.fullName).toBe('Rohit Sharma');

      const token2 = await new jose.SignJWT({
        sub: 'usr_2',
        user_metadata: { name: 'Virat Kohli' },
      })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(secret);
      expect(parseToken(token2)?.fullName).toBe('Virat Kohli');
    });

    it('1.5 PREVENTS PRIVILEGE ESCALATION: Ignores user_metadata.role and user_metadata.user_type', async () => {
      const secret = new TextEncoder().encode(TEST_HS256_SECRET);
      const maliciousToken = await new jose.SignJWT({
        sub: 'attacker_007',
        role: 'authenticated',
        user_metadata: {
          role: 'ADMIN',
          user_type: 'ADMIN',
          is_admin: true,
          full_name: 'Malicious Actor',
        },
      })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(secret);

      const parsed = parseToken(maliciousToken);
      expect(parsed?.role).toBe('RENTER'); // MUST NOT elevate to ADMIN
      expect(parsed?.userType).toBe('RENTER');
      expect(parsed?.fullName).toBe('Malicious Actor');
    });

    it('1.6 handles malformed tokens safely without throwing unhandled exceptions', () => {
      const malformedInputs = [
        '',
        '   ',
        '.',
        '..',
        'a.b',
        'a.b.c.d',
        'invalid.base64.signature',
        'eyJhbGciOiJIUzI1NiJ9.INVALID_JSON_BODY.sig',
        'not_even_jwt',
        'Bearer token_without_proper_jwt_format',
        '@@@.###.$$$',
      ];

      for (const input of malformedInputs) {
        expect(() => {
          const res = parseToken(input);
          expect(res).toBeNull();
        }).not.toThrow();
      }
    });

    it('1.7 safely handles non-string edge case inputs without throwing unhandled exceptions', () => {
      const weirdInputs: any[] = [null, undefined, 12345, true, {}, [], () => {}];

      for (const input of weirdInputs) {
        expect(() => {
          const res = parseToken(input);
          expect(res).toBeNull();
        }).not.toThrow();
      }
    });
  });

  // =========================================================================
  // Section 2: verifyAndParseToken Adversarial Testing (decodeProtectedHeader)
  // =========================================================================
  describe('2. verifyAndParseToken Adversarial Stress Testing', () => {
    it('2.1 throws if SUPABASE_JWT_SECRET is missing', async () => {
      delete process.env.SUPABASE_JWT_SECRET;
      await expect(verifyAndParseToken('any.valid.looking.jwt')).rejects.toThrow(
        'SUPABASE_JWT_SECRET is not configured. Token verification is required.'
      );
    });

    it('2.2 returns null immediately for empty token string', async () => {
      vi.stubEnv('SUPABASE_JWT_SECRET', TEST_HS256_SECRET);
      const res = await verifyAndParseToken('');
      expect(res).toBeNull();
    });

    it('2.3 strictly rejects unsupported algorithms (none, RS256, HS384, HS512)', async () => {
      vi.stubEnv('SUPABASE_JWT_SECRET', TEST_HS256_SECRET);

      // none algorithm attack
      const noneToken = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxMjMifQ.';
      await expect(verifyAndParseToken(noneToken)).rejects.toThrow(
        'Unsupported JWT algorithm: none. Only HS256 and ES256 are accepted.'
      );

      // RS256 algorithm
      const rs256Token = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.c2ln';
      await expect(verifyAndParseToken(rs256Token)).rejects.toThrow(
        'Unsupported JWT algorithm: RS256. Only HS256 and ES256 are accepted.'
      );

      // HS512 algorithm
      const hs512Token = 'eyJhbGciOiJIUzUxMiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.c2ln';
      await expect(verifyAndParseToken(hs512Token)).rejects.toThrow(
        'Unsupported JWT algorithm: HS512. Only HS256 and ES256 are accepted.'
      );
    });

    it('2.4 handles missing or non-standard headers gracefully', async () => {
      vi.stubEnv('SUPABASE_JWT_SECRET', TEST_HS256_SECRET);

      // Header with empty object {} (no alg, no kid)
      const emptyHeaderB64 = Buffer.from(JSON.stringify({})).toString('base64url');
      const payloadB64 = Buffer.from(JSON.stringify({ sub: 'test' })).toString('base64url');
      const noAlgToken = `${emptyHeaderB64}.${payloadB64}.fakesig`;

      // decodeProtectedHeader parses header, alg defaults to HS256, but signature is invalid -> returns null safely
      const result = await verifyAndParseToken(noAlgToken);
      expect(result).toBeNull();

      // Header that is not valid JSON
      const garbageHeaderB64 = Buffer.from('this is not json').toString('base64url');
      const garbageHeaderToken = `${garbageHeaderB64}.${payloadB64}.fakesig`;
      const garbageResult = await verifyAndParseToken(garbageHeaderToken);
      expect(garbageResult).toBeNull();
    });

    it('2.5 validates genuine HS256 token and fails safely on tampered signature', async () => {
      vi.stubEnv('SUPABASE_JWT_SECRET', TEST_HS256_SECRET);
      const secret = new TextEncoder().encode(TEST_HS256_SECRET);

      const validToken = await new jose.SignJWT({
        sub: 'usr_verified_99',
        app_metadata: { user_type: 'OWNER' },
        email: 'owner@gorentls.com',
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('1h')
        .sign(secret);

      // Valid token succeeds
      const validResult = await verifyAndParseToken(validToken);
      expect(validResult).not.toBeNull();
      expect(validResult?.sub).toBe('usr_verified_99');
      expect(validResult?.role).toBe('OWNER');

      // Tampered signature fails safely returning null
      const parts = validToken.split('.');
      const tamperedSigToken = `${parts[0]}.${parts[1]}.invalidSignatureBase64String`;
      const tamperedResult = await verifyAndParseToken(tamperedSigToken);
      expect(tamperedResult).toBeNull();

      // Tampered payload fails safely returning null
      const tamperedPayloadB64 = Buffer.from(
        JSON.stringify({ sub: 'usr_verified_99', app_metadata: { user_type: 'ADMIN' } })
      ).toString('base64url');
      const tamperedPayloadToken = `${parts[0]}.${tamperedPayloadB64}.${parts[2]}`;
      const tamperedPayloadResult = await verifyAndParseToken(tamperedPayloadToken);
      expect(tamperedPayloadResult).toBeNull();

      // Token signed with wrong secret fails safely returning null
      const wrongSecret = new TextEncoder().encode('entirely_different_secret_key_12345678');
      const wrongSecretToken = await new jose.SignJWT({ sub: 'usr_wrong_secret' })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(wrongSecret);
      const wrongSecretResult = await verifyAndParseToken(wrongSecretToken);
      expect(wrongSecretResult).toBeNull();
    });

    it('2.6 supports ES256 verification and fails closed on invalid ES256 secret formatting or keys', async () => {
      // 1. Secret is not valid JSON string -> fails closed safely returning null
      vi.stubEnv('SUPABASE_JWT_SECRET', 'plain_text_not_jwk_json');
      const es256HeaderB64 = Buffer.from(JSON.stringify({ alg: 'ES256' })).toString('base64url');
      const payloadB64 = Buffer.from(JSON.stringify({ sub: 'test' })).toString('base64url');
      const es256DummyToken = `${es256HeaderB64}.${payloadB64}.fakesig`;

      const invalidSecretResult = await verifyAndParseToken(es256DummyToken);
      expect(invalidSecretResult).toBeNull();

      // 2. Secret is valid JWKS JSON but keys is empty -> fails closed returning null
      vi.stubEnv('SUPABASE_JWT_SECRET', JSON.stringify({ keys: [] }));
      const emptyKeysResult = await verifyAndParseToken(es256DummyToken);
      expect(emptyKeysResult).toBeNull();

      // 3. Genuine ES256 key pair verification
      const { publicKey, privateKey } = await jose.generateKeyPair('ES256');
      const publicJwk = await jose.exportJWK(publicKey);
      publicJwk.kid = 'es256_key_1';
      publicJwk.alg = 'ES256';

      vi.stubEnv('SUPABASE_JWT_SECRET', JSON.stringify({ keys: [publicJwk] }));

      const es256Token = await new jose.SignJWT({
        sub: 'usr_es256_success',
        app_metadata: { user_type: 'ADMIN' },
      })
        .setProtectedHeader({ alg: 'ES256', kid: 'es256_key_1' })
        .setExpirationTime('1h')
        .sign(privateKey);

      const verified = await verifyAndParseToken(es256Token);
      expect(verified).not.toBeNull();
      expect(verified?.sub).toBe('usr_es256_success');
      expect(verified?.role).toBe('ADMIN');

      // 4. Tampered ES256 token fails safely returning null
      const parts = es256Token.split('.');
      const brokenEs256 = `${parts[0]}.${parts[1]}.brokenSig`;
      expect(await verifyAndParseToken(brokenEs256)).toBeNull();
    });
  });

  // =========================================================================
  // Section 3: isTokenExpired Verification
  // =========================================================================
  describe('3. isTokenExpired Validation & 10s Buffer', () => {
    it('3.1 detects expired and valid tokens with 10s buffer', async () => {
      const now = Math.floor(Date.now() / 1000);
      const secret = new TextEncoder().encode(TEST_HS256_SECRET);

      // Token expiring in 1 hour -> not expired
      const validToken = await new jose.SignJWT({ sub: 'valid' })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime(now + 3600)
        .sign(secret);
      expect(isTokenExpired(validToken)).toBe(false);

      // Token that expired 50 seconds ago -> expired
      const expiredToken = await new jose.SignJWT({ sub: 'expired' })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime(now - 50)
        .sign(secret);
      expect(isTokenExpired(expiredToken)).toBe(true);

      // Token expiring within the 10s buffer (e.g. now + 5s) -> treated as expired
      const bufferToken = await new jose.SignJWT({ sub: 'buffer' })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime(now + 5)
        .sign(secret);
      expect(isTokenExpired(bufferToken)).toBe(true);

      // Malformed token string -> returns true
      expect(isTokenExpired('malformed.token')).toBe(true);
    });
  });

  // =========================================================================
  // Section 4: Layout SSR Fallback (getSafeActiveComplianceMode)
  // =========================================================================
  describe('4. Layout SSR Fallback Resilience', () => {
    it('4.1 returns DISCOVERY_ONLY when validateEnv("layout") fails', async () => {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;

      const fetcher = vi.fn(async () => 'restricted_beta');
      const mode = await getSafeActiveComplianceMode(fetcher, 500);

      expect(mode).toBe('DISCOVERY_ONLY');
      expect(fetcher).not.toHaveBeenCalled(); // Fast fail before network/db call
    });

    it('4.2 returns STANDARD when fetcher is undefined', async () => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key-123');

      const mode = await getSafeActiveComplianceMode(undefined);
      expect(mode).toBe('STANDARD');
    });

    it('4.3 falls back to STANDARD when fetcher throws synchronous or asynchronous error', async () => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key-123');

      // Rejection with Error
      const failingFetcher = vi.fn(async () => {
        throw new Error('Database connection pool exhausted');
      });
      const mode1 = await getSafeActiveComplianceMode(failingFetcher, 200);
      expect(mode1).toBe('STANDARD');

      // Rejection with non-Error primitive
      const nonErrorFetcher = vi.fn(async () => {
        throw 'Fatal server error';
      });
      const mode2 = await getSafeActiveComplianceMode(nonErrorFetcher, 200);
      expect(mode2).toBe('STANDARD');
    });

    it('4.4 falls back to STANDARD on fetcher timeout without hanging or crashing', async () => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key-123');

      vi.useFakeTimers();
      try {
        // Hanging fetcher (takes 200ms, timeout is 30ms)
        const hangingFetcher = vi.fn(() => new Promise<string>((resolve) => setTimeout(() => resolve('CUSTOM_MODE'), 200)));

        const modePromise = getSafeActiveComplianceMode(hangingFetcher, 30);
        await vi.advanceTimersByTimeAsync(35);
        const mode = await modePromise;
        expect(mode).toBe('STANDARD');
      } finally {
        vi.useRealTimers();
      }
    });

    it('4.5 returns resolved active mode when fetcher resolves promptly', async () => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key-123');

      const modes = ['STANDARD', 'BETA_SAFE', 'MAINTENANCE', 'sandbox', 'restricted_beta'];

      for (const expectedMode of modes) {
        const fetcher = vi.fn(async () => expectedMode);
        const mode = await getSafeActiveComplianceMode(fetcher, 500);
        expect(mode).toBe(expectedMode);
      }
    });
  });
});
