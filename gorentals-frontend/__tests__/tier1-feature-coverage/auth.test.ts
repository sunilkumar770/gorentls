// @vitest-environment node
// gorentals-frontend/__tests__/tier1-feature-coverage/auth.test.ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { parseToken, verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import * as jose from 'jose';
import { TEST_USERS } from '../helpers/fixtures';

describe('Tier 1: Feature Coverage — Auth & RBAC', () => {
  const JWT_SECRET = 'test-secret-at-least-32-chars-long-supabase-jwt!';

  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', JWT_SECRET);
    vi.stubEnv('NODE_ENV', 'production');
  });

  it('1.1.1 should correctly parse valid JWT token and extract user claims', async () => {
    const secretKey = new TextEncoder().encode(JWT_SECRET);
    const token = await new jose.SignJWT({
      sub: TEST_USERS.renter.id,
      email: TEST_USERS.renter.email,
      app_metadata: { user_type: 'RENTER' },
      user_metadata: { full_name: TEST_USERS.renter.fullName },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('2h')
      .sign(secretKey);

    const parsed = parseToken(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.sub).toBe(TEST_USERS.renter.id);
    expect(parsed?.email).toBe(TEST_USERS.renter.email);
    expect(parsed?.fullName).toBe(TEST_USERS.renter.fullName);
    expect(parsed?.role).toBe('RENTER');
  });

  it('1.1.2 should resolve OWNER and ADMIN roles from app_metadata and standardize them', async () => {
    const secretKey = new TextEncoder().encode(JWT_SECRET);
    const ownerToken = await new jose.SignJWT({
      sub: TEST_USERS.owner.id,
      email: TEST_USERS.owner.email,
      app_metadata: { user_type: 'OWNER' },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('2h')
      .sign(secretKey);

    const adminToken = await new jose.SignJWT({
      sub: TEST_USERS.admin.id,
      email: TEST_USERS.admin.email,
      app_metadata: { user_type: 'ADMIN' },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('2h')
      .sign(secretKey);

    const ownerClaims = parseToken(ownerToken);
    const adminClaims = parseToken(adminToken);

    expect(ownerClaims?.role).toBe('OWNER');
    expect(adminClaims?.role).toBe('ADMIN');
  });

  it('1.1.3 should cryptographically verify valid HS256 JWT tokens using verifyAndParseToken', async () => {
    const secretKey = new TextEncoder().encode(JWT_SECRET);
    const validToken = await new jose.SignJWT({
      sub: TEST_USERS.renter.id,
      email: TEST_USERS.renter.email,
      app_metadata: { user_type: 'RENTER' },
      user_metadata: { full_name: TEST_USERS.renter.fullName },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('2h')
      .sign(secretKey);

    const verified = await verifyAndParseToken(validToken);
    expect(verified).not.toBeNull();
    expect(verified?.sub).toBe(TEST_USERS.renter.id);
    expect(verified?.role).toBe('RENTER');
  });

  it('1.1.4 should reject tokens signed with an incorrect secret key', async () => {
    const wrongSecret = new TextEncoder().encode('wrong-unauthorized-secret-key-1234567890');
    const forgedToken = await new jose.SignJWT({
      sub: TEST_USERS.admin.id,
      email: 'attacker@evil.com',
      app_metadata: { user_type: 'ADMIN' },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('2h')
      .sign(wrongSecret);

    const result = await verifyAndParseToken(forgedToken);
    expect(result).toBeNull();
  });

  it('1.1.5 should identify expired tokens via isTokenExpired with buffer', () => {
    const nowSec = Math.floor(Date.now() / 1000);

    const expiredClaims = {
      sub: TEST_USERS.renter.id,
      role: 'RENTER',
      exp: nowSec - 60,
      iat: nowSec - 3600,
    };

    const activeClaims = {
      sub: TEST_USERS.renter.id,
      role: 'RENTER',
      exp: nowSec + 3600,
      iat: nowSec,
    };

    expect(isTokenExpired(expiredClaims)).toBe(true);
    expect(isTokenExpired(activeClaims)).toBe(false);
  });

  it('1.1.6 should default fallback to RENTER role when no role or userType metadata is present', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      sub: 'anonymous-user-id',
      email: 'anon@example.com',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })).toString('base64url');
    const rawToken = `${header}.${payload}.mock-sig`;

    const claims = parseToken(rawToken);
    expect(claims?.role).toBe('RENTER');
  });
});
