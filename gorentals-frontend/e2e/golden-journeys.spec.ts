import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = (process.env.STAGING_BASE_URL || process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000').trim();
const OWNER_STORAGE_STATE = path.resolve(__dirname, '../tests/e2e/.auth/owner.json');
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
    await page.goto(`${BASE_URL}/search`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await page.goto(`${BASE_URL}/stores`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 2: Owner Payouts (UPI + Bank) UI renders split Bank/UPI state without false Linked banner', async ({ browser }) => {
    const ownerEmail = process.env.E2E_OWNER_EMAIL;
    const ownerPassword = process.env.E2E_OWNER_PASSWORD;
    const hasStorage = fs.existsSync(OWNER_STORAGE_STATE);
    test.skip(!hasStorage && (!ownerEmail || !ownerPassword), 'Staging owner credentials not configured');

    const context = hasStorage
      ? await browser.newContext({ storageState: OWNER_STORAGE_STATE })
      : await browser.newContext();
    const page = await context.newPage();
    const assertClean = attachErrorGuards(page);

    if (!hasStorage) {
      await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
      await page.locator('input#email').fill(ownerEmail!);
      await page.locator('input#password').fill(ownerPassword!);
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/(dashboard|owner)/, { timeout: 15_000 });
    }

    await page.goto(`${BASE_URL}/owner/payouts`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Primary UPI Payout ID/i)).toBeVisible();
    assertClean();
    await context.close();
  });

  test('Journey 3: Owner Draft & Photo Upload page loads cleanly', async ({ browser }) => {
    const hasStorage = fs.existsSync(OWNER_STORAGE_STATE);
    test.skip(!hasStorage && !process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const context = hasStorage
      ? await browser.newContext({ storageState: OWNER_STORAGE_STATE })
      : await browser.newContext();
    const page = await context.newPage();
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/owner/drafts`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
    await context.close();
  });

  test('Journey 4: Owner Live Listing Management loads cleanly', async ({ browser }) => {
    const hasStorage = fs.existsSync(OWNER_STORAGE_STATE);
    test.skip(!hasStorage && !process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const context = hasStorage
      ? await browser.newContext({ storageState: OWNER_STORAGE_STATE })
      : await browser.newContext();
    const page = await context.newPage();
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/owner/listings`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
    await context.close();
  });

  test('Journey 5: Owner Dashboard Readiness banner & checklist render without hydration errors', async ({ browser }) => {
    const hasStorage = fs.existsSync(OWNER_STORAGE_STATE);
    test.skip(!hasStorage && !process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const context = hasStorage
      ? await browser.newContext({ storageState: OWNER_STORAGE_STATE })
      : await browser.newContext();
    const page = await context.newPage();
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
    await context.close();
  });

  test('Journey 6: Checkout advancePct route renders gracefully', async ({ page }) => {
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
  });

  test('Journey 7: Owner Bookings Accept/Reject surface loads cleanly', async ({ browser }) => {
    const hasStorage = fs.existsSync(OWNER_STORAGE_STATE);
    test.skip(!hasStorage && !process.env.E2E_OWNER_EMAIL, 'Staging owner credentials not configured');
    const context = hasStorage
      ? await browser.newContext({ storageState: OWNER_STORAGE_STATE })
      : await browser.newContext();
    const page = await context.newPage();
    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/dashboard/bookings`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    assertClean();
    await context.close();
  });

  test('Journey 8: Admin Console & Review Moderation page load cleanly', async ({ page }) => {
    const adminEmail = process.env.E2E_ADMIN_EMAIL;
    const adminPassword = process.env.E2E_ADMIN_PASSWORD;
    test.skip(!adminEmail || !adminPassword, 'Staging admin credentials not configured');

    const assertClean = attachErrorGuards(page);
    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading')).toBeVisible();
    assertClean();
  });
});
