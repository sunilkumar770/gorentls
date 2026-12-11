import { test, expect } from '../fixtures/auth.fixture';

test.describe('Authentication, RBAC & Strict Owner Isolation', () => {
  test('TC-AUTH-01: Unauthenticated user is redirected to /login with ?redirect preserved', async ({ page }) => {
    await page.goto('/dashboard/listings');
    await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard%2Flistings/);
  });

  test('TC-AUTH-02: Invalid login shows inline error without crashing', async ({ page }) => {
    await page.goto('/login');
    await page
      .getByRole('button', { name: /accept|essential only/i })
      .first()
      .click({ timeout: 5_000 })
      .catch(() => {});
    await page.locator('input#email').fill('nonexistent@gorentls.test');
    await page.locator('input#password').fill('WrongPass123!');
    await page
      .waitForFunction(
        () => {
          const el = document.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]');
          return Boolean(el && el.value && el.value.length > 0);
        },
        { timeout: 10_000 }
      )
      .catch(() => {});
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)').first()).toBeVisible();
  });

  test('TC-AUTH-03: Strict Owner Isolation blocks OWNER from /my-rentals', async ({ ownerPage }) => {
    await ownerPage.goto('/my-rentals');
    await expect(ownerPage).toHaveURL(/\/dashboard\/bookings\?blocked=renter_disabled/);
  });

  test('TC-AUTH-04: RENTER and OWNER are blocked from /admin and /api/admin/*', async ({ renterPage, ownerPage }) => {
    await renterPage.goto('/admin');
    await expect(renterPage).not.toHaveURL(/\/admin$/);

    const apiRes = await ownerPage.request.get('/api/admin/compliance/queue');
    expect([401, 403]).toContain(apiRes.status());
  });
});
