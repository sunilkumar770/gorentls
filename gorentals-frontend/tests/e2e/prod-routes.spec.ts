import { test, expect } from '@playwright/test';

const urls = [
  'https://www.gorentls.com/',
  'https://www.gorentls.com/about',
  'https://www.gorentls.com/contact',
  'https://www.gorentls.com/rent/cars/hyderabad',
  'https://www.gorentls.com/rent/bikes/hyderabad',
  'https://www.gorentls.com/terms',
  'https://www.gorentls.com/privacy',
  'https://www.gorentls.com/owner',
];

test.describe('@smoke Verify Route Integrity & Sitemap URLs', () => {
  for (const url of urls) {
    test(`Route ${url} should return 200 and load without page errors`, async ({ page }) => {
      const pageErrors: Error[] = [];
      page.on('pageerror', err => pageErrors.push(err));

      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
      expect(response).not.toBeNull();
      expect(response!.status()).toBe(200);
      expect(pageErrors.length).toBe(0);
    });
  }

  test('Route /owner should return 200 and render public landing page for guest sessions', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', err => pageErrors.push(err));

    const response = await page.goto('https://www.gorentls.com/owner', { waitUntil: 'domcontentloaded' });
    expect(response).not.toBeNull();
    expect(response!.status()).toBe(200);
    expect(pageErrors.length).toBe(0);
  });
});
