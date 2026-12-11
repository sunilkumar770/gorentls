import { test, expect } from '@playwright/test';

const PUBLIC_ROUTES = ['/', '/search', '/stores', '/about', '/trust', '/pricing', '/how-it-works', '/login'];

test.describe('GoRentls Live Production Read-Only Smoke', () => {
  test('TC-PROD-01: All core public pages return 200 with zero pageerrors & broken images', async ({ page }) => {
    for (const route of PUBLIC_ROUTES) {
      const pageErrors: Error[] = [];
      page.removeAllListeners('pageerror');
      page.on('pageerror', (err) => pageErrors.push(err));

      const res = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(res?.status(), `Unexpected HTTP status on ${route}`).toBe(200);
      expect(pageErrors, `Uncaught JS error on ${route}`).toHaveLength(0);

      const brokenImgs = await page.evaluate(() =>
        Array.from(document.images)
          .filter((img) => img.complete && img.naturalWidth === 0)
          .map((img) => img.src)
      );
      expect(brokenImgs, `Broken images on ${route}`).toEqual([]);
    }
  });

  test('TC-PROD-02: Retired /rent/cameras is 410 Gone, /api/health returns 200/401, /dashboard redirects', async ({ request }) => {
    expect((await request.get('/rent/cameras')).status()).toBe(410);
    expect([200, 401]).toContain((await request.get('/api/health')).status());
    const dash = await request.get('/dashboard', { maxRedirects: 0 });
    expect([302, 307]).toContain(dash.status());
    expect(dash.headers()['location']).toContain('/login');
  });
});
