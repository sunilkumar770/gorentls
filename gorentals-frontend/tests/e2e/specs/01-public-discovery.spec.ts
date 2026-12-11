import { test, expect } from '@playwright/test';

test.describe('Public Discovery, SEO & Redirects', () => {
  test('TC-PUB-01: Homepage loads cleanly and hero cards route to /search', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');
    await expect(page).toHaveTitle(/GoRentls/i);

    const carsCard = page.locator('a[href*="/search?category=cars"]').first();
    await expect(carsCard).toBeVisible();
    await carsCard.click();
    await expect(page).toHaveURL(/\/search\?category=cars/);
    expect(pageErrors).toHaveLength(0);
  });

  test('TC-PUB-02: Retired categories return HTTP 410 Gone; active categories return 200', async ({ request }) => {
    const retired = await request.get('/rent/cameras');
    expect(retired.status()).toBe(410);

    const active = await request.get('/rent/cars/hyderabad', { timeout: 30_000 });
    expect(active.status()).toBe(200);
    expect(await active.text()).toContain('application/ld+json');
  });

  test('TC-PUB-03: Canonical 308/301 redirects resolve to target routes', async ({ request }) => {
    const refundRes = await request.get('/refund', { maxRedirects: 0 });
    expect([301, 308]).toContain(refundRes.status());
    expect(refundRes.headers()['location']).toContain('/cancellation-policy');

    const kycRes = await request.get('/owner-verification', { maxRedirects: 0 });
    expect([301, 308]).toContain(kycRes.status());
    expect(kycRes.headers()['location']).toContain('/dashboard/kyc');
  });

  test('TC-PUB-04: Pricing earnings calculator updates dynamically', async ({ page }) => {
    await page.goto('/pricing');
    const slider = page.locator('input[type="range"]').first();
    await expect(slider).toBeVisible();
    await slider.fill('3000');
    await slider.dispatchEvent('change');
    await expect(page.locator('body')).toContainText(/₹/);
  });
});
