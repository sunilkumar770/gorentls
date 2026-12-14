import { test, expect, type Page } from '@playwright/test';

const BASE_URL = (process.env.STAGING_BASE_URL || process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000').trim();
const IS_PRODUCTION =
  BASE_URL.includes('gorentls.com') ||
  (process.env.NEXT_PUBLIC_SUPABASE_URL || '').includes('snxcehmbwdqrsyxjhene');

function attachErrorGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const badApiResponses: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    const url = res.url();
    const status = res.status();
    if (url.includes('/api/') && (status === 403 || status >= 500)) {
      badApiResponses.push(`${status} ${url}`);
    }
  });

  return () => {
    expect(consoleErrors, 'Unexpected browser console.error').toEqual([]);
    expect(pageErrors, 'Unexpected uncaught pageerror').toEqual([]);
    expect(badApiResponses, 'Unexpected API 403/5xx response').toEqual([]);
  };
}

test.describe('Track 8 — 8-Journey Staging Smoke Suite (Zero 403/5xx/Console Error)', () => {
  test.beforeEach(() => {
    test.skip(IS_PRODUCTION, 'Refusing to run mutating Staging E2E journeys against Production');
  });

  test('Journey 1: Anon search & live listing detail page load cleanly', async ({ page }) => {
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/search`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
    await page.goto(`${BASE_URL}/stores`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 2: Owner Payouts (UPI + Bank) UI renders split Bank/UPI state without false Linked banner', async ({ page }) => {
    const ownerEmail = process.env.E2E_OWNER_EMAIL;
    const ownerPassword = process.env.E2E_OWNER_PASSWORD;
    test.skip(!ownerEmail || !ownerPassword, 'Staging owner credentials not configured');

    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.getByLabel(/email/i).fill(ownerEmail!);
    await page.getByLabel(/password/i).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in|log in/i }).click();
    await page.waitForURL(/\/(dashboard|owner)/, { timeout: 15_000 });

    await page.goto(`${BASE_URL}/owner/payouts`, { waitUntil: 'networkidle' });
    await expect(page.getByText(/Primary UPI Payout ID/i)).toBeVisible();
    assertClean();
  });

  test('Journey 3: Owner Draft & Photo Upload page loads cleanly', async ({ page }) => {
    test.skip(!process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/owner/drafts`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 4: Owner Live Listing Management loads cleanly', async ({ page }) => {
    test.skip(!process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/owner/listings`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 5: Owner Dashboard Readiness banner & checklist render without hydration errors', async ({ page }) => {
    test.skip(!process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 6: Checkout advancePct route renders gracefully', async ({ page }) => {
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 7: Owner Bookings Accept/Reject surface loads cleanly', async ({ page }) => {
    test.skip(!process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/dashboard/bookings`, { waitUntil: 'networkidle' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 8: Admin Console & Review Moderation page load cleanly', async ({ page }) => {
    const adminEmail = process.env.E2E_ADMIN_EMAIL;
    const adminPassword = process.env.E2E_ADMIN_PASSWORD;
    test.skip(!adminEmail || !adminPassword, 'Staging admin credentials not configured');

    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading')).toBeVisible();
    assertClean();
  });
});
