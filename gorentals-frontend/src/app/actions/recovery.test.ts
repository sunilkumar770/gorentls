import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getSafeOrigin } from '@/utils/origin';

describe('VULN-07: Recovery Link Host Header Injection Protection Tests', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    (process.env as any).NODE_ENV = 'production';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('should default to https://www.gorentls.com when host is null or empty', () => {
    expect(getSafeOrigin(null)).toBe('https://www.gorentls.com');
    expect(getSafeOrigin('')).toBe('https://www.gorentls.com');
  });

  it('should allow official production domains', () => {
    expect(getSafeOrigin('gorentls.com')).toBe('https://www.gorentls.com');
    expect(getSafeOrigin('www.gorentls.com')).toBe('https://www.gorentls.com');
    expect(getSafeOrigin('www.gorentls.com:443')).toBe('https://www.gorentls.com');
  });

  it('should allow valid Vercel preview domains', () => {
    expect(getSafeOrigin('gorentals-frontend-git-main.vercel.app')).toBe('https://gorentals-frontend-git-main.vercel.app');
    expect(getSafeOrigin('gorentals-preview-123.vercel.app:443')).toBe('https://gorentals-preview-123.vercel.app:443');
  });

  it('should block malicious external host header injection attempts and default to production domain', () => {
    expect(getSafeOrigin('evil-attacker.com')).toBe('https://www.gorentls.com');
    expect(getSafeOrigin('gorentls.com.attacker.com')).toBe('https://www.gorentls.com');
    expect(getSafeOrigin('attacker.com/gorentls.com')).toBe('https://www.gorentls.com');
    expect(getSafeOrigin('subdomain.evil.com')).toBe('https://www.gorentls.com');
  });

  it('should allow localhost and 127.0.0.1 in development mode', () => {
    (process.env as any).NODE_ENV = 'development';
    expect(getSafeOrigin('localhost:3000')).toBe('http://localhost:3000');
    expect(getSafeOrigin('127.0.0.1:3000')).toBe('http://127.0.0.1:3000');
  });

  it('should prioritize explicit NEXT_PUBLIC_SITE_URL environment variable if configured', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://custom.gorentls.com');
    expect(getSafeOrigin('anything.com')).toBe('https://custom.gorentls.com');
  });
});
