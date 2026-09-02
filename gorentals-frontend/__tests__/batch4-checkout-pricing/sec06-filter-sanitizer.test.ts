import { describe, it, expect } from 'vitest';
import { sanitizePostgrestFilter } from '@/lib/sanitize';

describe('SEC-06: PostgREST Search Filter Sanitizer', () => {
  it('should strip syntax delimiters from PostgREST filter injection attempt "test,admin()"', () => {
    const sanitized = sanitizePostgrestFilter('test,admin()');
    expect(sanitized).toBe('testadmin');
  });

  it('should strip operator injection tokens like ",role.eq.SUPER_ADMIN"', () => {
    const sanitized = sanitizePostgrestFilter('test,role.eq.SUPER_ADMIN');
    expect(sanitized).toBe('testroleeqSUPER_ADMIN');
    expect(sanitized).not.toContain(',');
    expect(sanitized).not.toContain('.');
  });

  it('should preserve regular alphanumeric search terms with spaces and hyphens', () => {
    expect(sanitizePostgrestFilter('John Doe')).toBe('John Doe');
    expect(sanitizePostgrestFilter('Royal-Enfield 350')).toBe('Royal-Enfield 350');
    expect(sanitizePostgrestFilter('owner@example')).toBe('owner@example');
  });

  it('should trim surrounding whitespace', () => {
    expect(sanitizePostgrestFilter('   hyderabad car   ')).toBe('hyderabad car');
  });

  it('should handle empty or whitespace-only inputs cleanly', () => {
    expect(sanitizePostgrestFilter('')).toBe('');
    expect(sanitizePostgrestFilter('   ')).toBe('');
  });

  it('should strip backslashes, quotes, brackets, and braces', () => {
    const attack = 'test\\"[hack]{payload}:inject';
    const sanitized = sanitizePostgrestFilter(attack);
    expect(sanitized).toBe('testhackpayloadinject');
  });
});
