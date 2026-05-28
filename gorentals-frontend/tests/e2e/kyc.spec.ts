import { test, expect } from '@playwright/test';

test.describe('Store KYC Flow - Owner & Admin E2E', () => {
  const ownerEmail = 'owner_perf_sre@example.com';
  const ownerPassword = 'Admin@GoRentals2025!';

  test.describe('As Owner', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/login');
      await page.fill('input#email', ownerEmail);
      await page.fill('input#password', ownerPassword);
      await page.click('button[type="submit"]');
      await page.waitForURL(/\/owner|dashboard/);
    });

    test('should allow owner to complete Store KYC form and show submitted status', async ({ page }) => {
      // 1. Visit Owner Dashboard
      await page.goto('/owner');

      // 2. Expect identity verification banner to be visible and click the link
      const kycLink = page.locator('text=Verify Store (KYC)');
      await expect(kycLink).toBeVisible();
      await kycLink.click();

      // 3. We are now on /owner/kyc
      await expect(page).toHaveURL(/\/owner\/kyc/);

      // 4. Fill Store Details Form
      await page.fill('input[placeholder="e.g. Hyderabad Premium Wheels"]', 'Hyderabad Premium Wheels');
      await page.fill('input[placeholder="e.g. +91 98765 43210"]', '+91 98765 43210');
      await page.fill('input[placeholder="e.g. sales@yourstore.com"]', 'sales@wheels.com');
      await page.selectOption('select', 'CAR_BIKE_STORE');

      // 5. Fill Physical Address details
      await page.fill('input[placeholder="Building No, Street Name"]', 'Kavuri Hills Phase 2');
      await page.fill('input[placeholder="Locality, Landmark"]', 'Near D-Mart');
      await page.fill('input[placeholder="Hyderabad"]', 'Hyderabad');
      await page.fill('input[placeholder="Telangana"]', 'Telangana');
      await page.fill('input[placeholder="500081"]', '500081');

      // 6. Products description & inventory summary
      await page.fill('textarea[placeholder="Briefly describe the categories and specifications of your catalog..."]', 'Premium sports bikes and luxury SUVs for rent.');
      await page.fill('input[placeholder="e.g. Cars: 5, Bikes: 10 or Total Units: 25"]', 'Cars: 3, Bikes: 12');

      // 7. Security Passkey (exactly 6 digits numeric)
      await page.fill('input[placeholder="••••••"]', '882200');

      // 8. Upload dummy Aadhaar front/back files
      const fileInputs = page.locator('input[type="file"]');
      await fileInputs.nth(0).setInputFiles({
        name: 'aadhaar_front.png',
        mimeType: 'image/png',
        buffer: Buffer.from('dummy-aadhaar-front')
      });
      await fileInputs.nth(1).setInputFiles({
        name: 'aadhaar_back.png',
        mimeType: 'image/png',
        buffer: Buffer.from('dummy-aadhaar-back')
      });

      // 9. Submit KYC Form
      const submitBtn = page.locator('button:has-text("Submit KYC Application")');
      await expect(submitBtn).toBeVisible();
      await submitBtn.click();
      
      // Wait for success status
      await expect(page.locator('text=Store KYC Submitted successfully!')).toBeVisible();
    });

    test('should display KYCStatusBadge appropriately in listing wizard', async ({ page }) => {
      // 1. Visit create listing gate directly
      await page.goto('/create-listing');

      // 2. Expect page to show Store KYC pending blocker if kycStatus != APPROVED
      await expect(page.locator('text=KYC pending — listing will be saved as a draft')).toBeVisible();
      await expect(page.locator('text=Complete KYC →')).toBeVisible();
    });
  });

  test.describe('As Admin', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/login');
      await page.fill('input#email', 'admin@gorentals.com');
      await page.fill('input#password', 'Admin@GoRentals2025!');
      await page.click('button[type="submit"]');
      await page.waitForURL(/\/dashboard/);
    });

    test('should allow trust & safety admins to review KYC applications', async ({ page }) => {
      // 1. Visit Admin KYC Stores center
      await page.goto('/admin/kyc-stores');

      // 2. Expect header title and Copy button to be present
      await expect(page.locator('text=Store KYC Center')).toBeVisible();
      const copyBtn = page.locator('button:has-text("Copy page")');
      await expect(copyBtn).toBeVisible();

      // 3. Expect applications list or empty state to render
      const tableHeader = page.locator('th:has-text("Store Name")');
      await expect(tableHeader).toBeVisible();
    });
  });
});
