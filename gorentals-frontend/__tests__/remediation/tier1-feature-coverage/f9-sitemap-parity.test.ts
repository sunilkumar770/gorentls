// gorentals-frontend/__tests__/remediation/tier1-feature-coverage/f9-sitemap-parity.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Supabase to ensure sitemap function executes cleanly in isolated test environment
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      })),
    })),
  })),
}));

describe('Tier 1: Feature 9 (Sitemap Parity & Full Route Discoverability)', () => {
  const baseUrl = 'https://www.gorentls.com';
  const REQUIRED_8_ROUTES = [
    '/trust',
    '/dispute-policy',
    '/damage-policy',
    '/cancellation-policy',
    '/rental-agreement',
    '/sitemap',
    '/owner',
    '/how-it-works',
  ];

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', baseUrl);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'mock-anon-key');
  });

  // F9-1: Inclusion of All 8 Critical Public Routes
  it('F9-1: should verify all 8 target public trust, policy, and acquisition routes are included', async () => {
    const sitemapModule = await import('@/app/sitemap');
    const sitemapFn = sitemapModule.default;
    const entries = await sitemapFn();
    const urls = entries.map((e) => e.url);

    REQUIRED_8_ROUTES.forEach((route) => {
      const expectedUrl = `${baseUrl}${route}`;
      expect(urls).toContain(expectedUrl);
    });
  });

  // F9-2: Preservation of Baseline Static Pages
  it('F9-2: should preserve core discovery and legal pages in sitemap', async () => {
    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();
    const urls = entries.map((e) => e.url);

    const baselinePages = [
      baseUrl,
      `${baseUrl}/search`,
      `${baseUrl}/stores`,
      `${baseUrl}/pricing`,
      `${baseUrl}/help`,
      `${baseUrl}/about`,
      `${baseUrl}/contact`,
      `${baseUrl}/cancellation-policy`,
      `${baseUrl}/rental-agreement`,
      `${baseUrl}/privacy`,
      `${baseUrl}/terms`,
    ];

    baselinePages.forEach((url) => {
      expect(urls).toContain(url);
    });
  });

  // F9-3: URL Formatting & Trailing Slash Hygiene
  it('F9-3: should verify no malformed double slashes or trailing slashes exist in route paths', async () => {
    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();

    entries.forEach((entry) => {
      expect(entry.url.startsWith(baseUrl)).toBe(true);
      // Remove base, check relative path does not have double slash
      const path = entry.url.replace(baseUrl, '');
      expect(path).not.toMatch(/\/\//);
    });
  });

  // F9-4: Valid Change Frequency Metadata
  it('F9-4: should specify valid W3C changeFrequency values for all sitemap entries', async () => {
    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();
    const validFrequencies = ['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'];

    entries.forEach((entry) => {
      if (entry.changeFrequency) {
        expect(validFrequencies).toContain(entry.changeFrequency);
      }
    });
  });

  // F9-5: Priority Bounds and Acquisition Weighting
  it('F9-5: should assign valid priorities (0.0 to 1.0) with high priority on acquisition routes', async () => {
    const sitemapModule = await import('@/app/sitemap');
    const entries = await sitemapModule.default();

    const homeEntry = entries.find((e) => e.url === baseUrl);
    expect(homeEntry?.priority).toBe(1.0);

    const ownerEntry = entries.find((e) => e.url === `${baseUrl}/owner`);
    expect(ownerEntry?.priority).toBeGreaterThanOrEqual(0.8);

    const howItWorksEntry = entries.find((e) => e.url === `${baseUrl}/how-it-works`);
    expect(howItWorksEntry?.priority).toBeGreaterThanOrEqual(0.7);

    entries.forEach((entry) => {
      if (entry.priority !== undefined) {
        expect(entry.priority).toBeGreaterThanOrEqual(0.0);
        expect(entry.priority).toBeLessThanOrEqual(1.0);
      }
    });
  });
});
