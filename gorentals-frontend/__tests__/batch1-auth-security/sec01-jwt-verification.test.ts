import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateTestJWT } from '../helpers/mockHarness';
import { verifyAndParseToken, parseToken } from '@/utils/jwt';

describe('Batch 1: SEC-01 Cryptographic JWT Verification in Actions', () => {
  const VALID_SECRET = 'test-jwt-secret-key-at-least-32-chars-long!';

  beforeEach(() => {
    vi.stubEnv('SUPABASE_JWT_SECRET', VALID_SECRET);
  });

  it('should accept and verify a properly signed JWT token', async () => {
    const token = generateTestJWT(
      { sub: 'user-123', userType: 'OWNER', email: 'owner@example.com' },
      VALID_SECRET
    );

    const verified = await verifyAndParseToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.sub).toBe('user-123');
    expect(verified?.role).toBe('OWNER');
    expect(verified?.userType).toBe('OWNER');
  });

  it('should reject an unsigned or tampered JWT token with forged sub claim', async () => {
    // Generate a token signed with an invalid/attacker secret
    const forgedToken = generateTestJWT(
      { sub: 'victim-user-456', userType: 'ADMIN' },
      'attacker-forged-secret-key-32-chars!!'
    );

    const verified = await verifyAndParseToken(forgedToken);
    expect(verified).toBeNull();
  });

  it('should reject a token with corrupted payload structure', async () => {
    const corruptedToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalid-payload.signature';
    const verified = await verifyAndParseToken(corruptedToken);
    expect(verified).toBeNull();
  });

  it('should reject an expired token', async () => {
    const expiredToken = generateTestJWT(
      { sub: 'user-123', expSeconds: Math.floor(Date.now() / 1000) - 300 },
      VALID_SECRET
    );

    const verified = await verifyAndParseToken(expiredToken);
    expect(verified).toBeNull();
  });
});
