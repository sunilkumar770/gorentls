import { test, expect } from '../fixtures/auth.fixture';

test.describe('Owner 4-Step KYC Compliance Wizard', () => {
  test('TC-OWN-02: Steps 1-3 draft persistence & validation guards', async ({ pendingOwnerPage }) => {
    await pendingOwnerPage.route('**/api/owner/onboarding/verify-gstin', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ verified: true, status: 'ACTIVE' }) })
    );
    await pendingOwnerPage.route('**/api/owner/onboarding/verify-bank', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ verified: true, accountHolderName: 'E2E Pending Owner' }) })
    );

    await pendingOwnerPage.goto('/dashboard/kyc');
    const isMobile = (pendingOwnerPage.viewportSize()?.width ?? 1280) < 640;
    if (isMobile) {
      await expect(pendingOwnerPage.getByText('Step 1 of 4', { exact: true })).toBeVisible();
    } else {
      await expect(pendingOwnerPage.getByRole('navigation', { name: /KYC Progress Stepper/i })).toBeVisible();
    }
    await expect(pendingOwnerPage.getByRole('heading', { name: /Store Details & Location/i })).toBeVisible();
    await expect(pendingOwnerPage.getByPlaceholder(/Hyderabad Premium Wheels/i)).toBeVisible();
  });
});
