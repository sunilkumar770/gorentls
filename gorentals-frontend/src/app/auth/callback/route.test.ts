import { describe, it, expect } from 'vitest';
import { getSafeRedirectPath } from '@/lib/safeRedirect';

describe('OAuth Callback Redirect Safety Tests', () => {
  it('should redirect to /dashboard for empty or null next parameter', () => {
    expect(getSafeRedirectPath(null)).toBe('/dashboard');
    expect(getSafeRedirectPath('')).toBe('/dashboard');
  });

  it('should allow valid relative paths', () => {
    expect(getSafeRedirectPath('/my-rentals')).toBe('/my-rentals');
    expect(getSafeRedirectPath('/checkout/123')).toBe('/checkout/123');
    expect(getSafeRedirectPath('/owner/listings?page=2')).toBe('/owner/listings?page=2');
  });

  it('should block protocol-relative URLs (e.g. starting with //)', () => {
    expect(getSafeRedirectPath('//evil.com')).toBe('/dashboard');
    expect(getSafeRedirectPath('//evil-site.com/some/path')).toBe('/dashboard');
  });

  it('should block absolute URLs (e.g. containing protocol like http:// or https://)', () => {
    expect(getSafeRedirectPath('http://evil.com')).toBe('/dashboard');
    expect(getSafeRedirectPath('https://evil.com/dashboard')).toBe('/dashboard');
    expect(getSafeRedirectPath('javascript:alert(1)')).toBe('/dashboard');
  });
});
