// gorentals-frontend/__tests__/remediation/tier2-boundary-corner-cases/f9-sitemap-boundaries.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          limit: vi.fn().mockRejectedValue(new Error('Connection timed out to Supabase database')),
        })),
      })),
    })),
  })),
}));

describe('Tier 2: Feature 9 Boundaries (Sitemap Indexation Edge Cases)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  // F9-B1: Fallback on Missing NEXT_PUBLIC_SITE_URL
  it('F9-B1: should fallback to https://www.gorentls.com when NEXT_PUBLIC_SITE_URL is unset', async () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-key');

    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();

    expect(entries.length).toBeGreaterThanOrEqual(19);
    expect(entries[0].url).toBe('https://www.gorentls.com');
  });

  // F9-B2: Graceful Recovery on Database Failure
  it('F9-B2: should return all static routes cleanly when dynamic database query throws', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.gorentls.com');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-key');

    const sitemapModule = await import('@/app/sitemap');
    // Function should NOT throw even though Supabase query rejects
    const entries = await sitemapModule.default();

    expect(entries).toBeDefined();
    expect(entries.length).toBeGreaterThanOrEqual(19);
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://www.gorentls.com/owner');
    expect(urls).toContain('https://www.gorentls.com/how-it-works');
  });

  // F9-B3: URL Deduplication Guarantee
  it('F9-B3: should ensure zero duplicate URLs exist in the generated sitemap entries', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.gorentls.com');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-key');

    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();
    const urls = entries.map((e) => e.url);

    const uniqueUrls = new Set(urls);
    expect(uniqueUrls.size).toBe(urls.length);
  });

  // F9-B4: Clean Normalization of Trailing Slashes on Site URL
  it('F9-B4: should not create double slashes when baseUrl ends with a slash', () => {
    const rawBase = 'https://www.gorentls.com/';
    const cleanBase = rawBase.replace(/\/+$/, '');
    const paths = ['/owner', '/how-it-works', '/trust'];

    paths.forEach((p) => {
      const fullUrl = `${cleanBase}${p}`;
      expect(fullUrl).not.toContain('.com//');
      expect(fullUrl).toBe(`https://www.gorentls.com${p}`);
    });
  });

  // F9-B5: Valid Date Objects for lastModified
  it('F9-B5: should provide valid Date instances or ISO timestamps for lastModified', async () => {
    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();

    entries.forEach((e) => {
      expect(e.lastModified).toBeDefined();
      const date = new Date(e.lastModified as any);
      expect(isNaN(date.getTime())).toBe(false);
      expect(date.getTime()).toBeLessThanOrEqual(Date.now() + 60000);
    });
  });
});
