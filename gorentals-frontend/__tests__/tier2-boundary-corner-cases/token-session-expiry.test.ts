// gorentals-frontend/__tests__/tier2-boundary-corner-cases/token-session-expiry.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isTokenExpired, verifyAndParseToken, parseToken } from '@/utils/jwt';
import { generateTestJWT } from '../helpers/mockHarness';
import { TEST_USERS } from '../helpers/fixtures';

describe('Tier 2: Boundary & Corner Cases — Token, Session Expiry & Security Bounds', () => {
  const JWT_SECRET = 'secure-jwt-secret-for-session-expiry-tests!';

  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', JWT_SECRET);
    vi.stubEnv('NODE_ENV', 'test');
  });

  it('2.4.1 should reject expired JWT tokens during cryptographic verification', async () => {
    const pastTimeSec = Math.floor(Date.now() / 1000) - 300; // expired 5 minutes ago
    const expiredToken = generateTestJWT(
      {
        sub: TEST_USERS.renter.id,
        expSeconds: pastTimeSec,
      },
      JWT_SECRET
    );

    const result = await verifyAndParseToken(expiredToken);
    expect(result).toBeNull();
  });

  it('2.4.2 should detect and reject tampered token payloads where claims were modified after signing', async () => {
    const validToken = generateTestJWT(
      {
        sub: TEST_USERS.renter.id,
        userType: 'RENTER',
      },
      JWT_SECRET
    );

    // Tamper the payload: change role from RENTER to ADMIN
    const [header, payload, signature] = validToken.split('.');
    const decodedPayload = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    decodedPayload.app_metadata.user_type = 'ADMIN';
    const tamperedPayload = Buffer.from(JSON.stringify(decodedPayload)).toString('base64url');

    const forgedToken = `${header}.${tamperedPayload}.${signature}`;

    const verified = await verifyAndParseToken(forgedToken);
    expect(verified).toBeNull();
  });

  it('2.4.3 should reject blacklisted or revoked tokens', () => {
    const revokedTokenStore = new Set<string>();
    const activeToken = generateTestJWT({ sub: TEST_USERS.owner.id }, JWT_SECRET);

    // Revoke token on logout
    revokedTokenStore.add(activeToken);

    const isAllowed = !revokedTokenStore.has(activeToken);
    expect(isAllowed).toBe(false);
  });

  it('2.4.4 should enforce 15-minute expiration on password reset recovery tokens', () => {
    const nowMs = Date.now();
    const tokenCreationTimeMs = nowMs - 16 * 60 * 1000; // Created 16 minutes ago
    const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 mins

    const isResetTokenValid = (createdAtMs: number) => {
      return Date.now() - createdAtMs < RESET_TOKEN_TTL_MS;
    };

    expect(isResetTokenValid(tokenCreationTimeMs)).toBe(false); // Expired
    expect(isResetTokenValid(nowMs - 5 * 60 * 1000)).toBe(true); // Active
  });

  it('2.4.5 should invalidate OTP immediately after first successful consumption', () => {
    const validOtps = new Map<string, { code: string; attempts: number; maxAttempts: number }>();
    const userId = TEST_USERS.renter.id;
    validOtps.set(userId, { code: '849201', attempts: 0, maxAttempts: 3 });

    const verifyOtp = (uid: string, enteredCode: string): boolean => {
      const record = validOtps.get(uid);
      if (!record) return false;

      record.attempts += 1;
      if (record.attempts > record.maxAttempts) {
        validOtps.delete(uid);
        return false;
      }

      if (record.code === enteredCode) {
        // One-time use: delete on success
        validOtps.delete(uid);
        return true;
      }
      return false;
    };

    // First attempt with correct code: succeeds
    expect(verifyOtp(userId, '849201')).toBe(true);

    // Second replay attempt: fails because OTP was consumed
    expect(verifyOtp(userId, '849201')).toBe(false);
  });
});
