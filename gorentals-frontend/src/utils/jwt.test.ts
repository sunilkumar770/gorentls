import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { verifyAndParseToken } from './jwt';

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
        'SUPABASE_JWT_SECRET is not configured. Token verification is required in non-development environments.'
      );
    });

    it('should throw an error for non-HS256 algorithms (e.g. RS256)', async () => {
      process.env.SUPABASE_JWT_SECRET = 'test_secret_key_1234567890_test_secret_key_1234567890';
      await expect(verifyAndParseToken(rs256Token)).rejects.toThrow(
        'Unsupported JWT algorithm: RS256. Only HS256 is accepted.'
      );
    });
  });

  describe('In Development Mode', () => {
    beforeEach(() => {
      (process.env as any).NODE_ENV = 'development';
    });

    it('should not throw and fallback to unverified decoding if SUPABASE_JWT_SECRET is missing', async () => {
      delete process.env.SUPABASE_JWT_SECRET;
      
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const result = await verifyAndParseToken(hs256Token);
      
      expect(result).not.toBeNull();
      expect(result?.sub).toBe('user_123');
      expect(result?.role).toBe('ADMIN');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[DEV ONLY] SUPABASE_JWT_SECRET not set. Unverified decode for local testing.')
      );
      warnSpy.mockRestore();
    });

    it('should not throw and fallback to unverified decoding for non-HS256 algorithms', async () => {
      process.env.SUPABASE_JWT_SECRET = 'test_secret_key_1234567890_test_secret_key_1234567890';
      
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const result = await verifyAndParseToken(rs256Token);
      
      expect(result).not.toBeNull();
      expect(result?.sub).toBe('user_123');
      expect(result?.role).toBe('ADMIN');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[DEV ONLY] Unsupported JWT algorithm: RS256. Falling back to unverified decode for local testing.')
      );
      warnSpy.mockRestore();
    });
  });
});
