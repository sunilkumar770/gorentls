// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { verifyAndParseToken } from './jwt';
import * as jose from 'jose';

// Helper mock tokens
// Header: {"alg": "RS256", "typ": "JWT"} -> eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9
// Payload: {"sub": "user_123", "role": "admin", "exp": 9999999999} -> eyJzdWIiOiJ1c2VyXzEyMyIsInJvbGUiOiJhZG1pbiIsImV4cCI6OTk5OTk5OTk5OX0
const rs256Token = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEyMyIsInJvbGUiOiJhZG1pbiIsImV4cCI6OTk5OTk5OTk5OX0.sig';

// Header: {"alg": "HS256", "typ": "JWT"} -> eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9
const hs256Token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEyMyIsInJvbGUiOiJhZG1pbiIsImV4cCI6OTk5OTk5OTk5OX0.sig';

describe('verifyAndParseToken Security Hardening Tests', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('In Production Mode (non-development)', () => {
    beforeEach(() => {
      (process.env as any).NODE_ENV = 'production';
    });

    it('should throw an error if SUPABASE_JWT_SECRET is missing', async () => {
      delete process.env.SUPABASE_JWT_SECRET;
      await expect(verifyAndParseToken(hs256Token)).rejects.toThrow(
        'SUPABASE_JWT_SECRET is not configured. Token verification is required.'
      );
    });

    it('should throw an error for non-HS256/ES256 algorithms (e.g. RS256)', async () => {
      vi.stubEnv('SUPABASE_JWT_SECRET', 'test_secret_key_1234567890_test_secret_key_1234567890');
      await expect(verifyAndParseToken(rs256Token)).rejects.toThrow(
        'Unsupported JWT algorithm: RS256. Only HS256 and ES256 are accepted.'
      );
    });

    it('should successfully verify a token with valid secret', async () => {
      const secretKey = new TextEncoder().encode('test_secret_key_1234567890_test_secret_key_1234567890');
      vi.stubEnv('SUPABASE_JWT_SECRET', 'test_secret_key_1234567890_test_secret_key_1234567890');
      
      const token = await new jose.SignJWT({ sub: 'user_456', role: 'owner', user_metadata: { full_name: 'Test Owner' } })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('2h')
        .sign(secretKey);
        
      const result = await verifyAndParseToken(token);
      expect(result).not.toBeNull();
      expect(result?.sub).toBe('user_456');
      expect(result?.role).toBe('OWNER');
      expect(result?.fullName).toBe('Test Owner');
    });
    it('should prevent privilege escalation by ignoring user_metadata user_type', async () => {
      const secretKey = new TextEncoder().encode('test_secret_key_1234567890_test_secret_key_1234567890');
      vi.stubEnv('SUPABASE_JWT_SECRET', 'test_secret_key_1234567890_test_secret_key_1234567890');

      // Attacker injects user_metadata: { user_type: 'ADMIN' }
      const forgedToken = await new jose.SignJWT({
        sub: 'user_attacker_123',
        role: 'authenticated',
        user_metadata: { user_type: 'ADMIN', role: 'ADMIN', full_name: 'Attacker' }
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('2h')
        .sign(secretKey);

      const result = await verifyAndParseToken(forgedToken);
      expect(result).not.toBeNull();
      expect(result?.role).toBe('RENTER'); // Defaults to RENTER, NOT ADMIN
      expect(result?.fullName).toBe('Attacker');
    });

    it('should respect server-set app_metadata for admin role resolution', async () => {
      const secretKey = new TextEncoder().encode('test_secret_key_1234567890_test_secret_key_1234567890');
      vi.stubEnv('SUPABASE_JWT_SECRET', 'test_secret_key_1234567890_test_secret_key_1234567890');

      const legitimateAdminToken = await new jose.SignJWT({
        sub: 'admin_user_123',
        role: 'authenticated',
        app_metadata: { user_type: 'ADMIN' },
        user_metadata: { full_name: 'System Admin' }
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('2h')
        .sign(secretKey);

      const result = await verifyAndParseToken(legitimateAdminToken);
      expect(result).not.toBeNull();
      expect(result?.role).toBe('ADMIN');
      expect(result?.fullName).toBe('System Admin');
    });
  });

  describe('In Development Mode', () => {
    beforeEach(() => {
      (process.env as any).NODE_ENV = 'development';
    });

    it('should throw an error if SUPABASE_JWT_SECRET is missing', async () => {
      delete process.env.SUPABASE_JWT_SECRET;
      await expect(verifyAndParseToken(hs256Token)).rejects.toThrow(
        'SUPABASE_JWT_SECRET is not configured. Token verification is required.'
      );
    });

    it('should throw an error for non-HS256 algorithms', async () => {
      vi.stubEnv('SUPABASE_JWT_SECRET', 'test_secret_key_1234567890_test_secret_key_1234567890');
      await expect(verifyAndParseToken(rs256Token)).rejects.toThrow(
        'Unsupported JWT algorithm: RS256. Only HS256 and ES256 are accepted.'
      );
    });
  });
});
