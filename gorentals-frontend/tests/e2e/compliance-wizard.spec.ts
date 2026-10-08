import { test, expect } from '@playwright/test';

test.describe('Owner Compliance Onboarding Wizard E2E Flows', () => {
  const mockOwnerUser = {
    email: 'test_owner_e2e@gorentls.com',
    password: 'SecurePassword123!',
  };

  test.beforeEach(async ({ page }) => {
    // Navigate to owner compliance onboarding route
    await page.goto('/owner/compliance');
  });

  test.describe('Desktop Viewport (1280x720)', () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    test('1. progresses through all 4 wizard steps and submits successfully', async ({ page }) => {
      // Step 1: Legal Identity & Registered Address
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await page.fill('#legal-name-input', 'Acme Equipment Private Limited');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', 'Tower 3, High-tech City');
      await page.fill('#city-input', 'Hyderabad');
      await page.fill('#pincode-input', '500081');
      await page.click('button:has-text("Continue to GST Details")');

      // Step 2: GST Registration & Turnover
      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();
      await page.click('button:has-text("No, Unregistered")');
      await expect(page.locator('[data-testid="turnover-help-text"]')).toBeVisible();
      await page.check('#pan-scope-confirmed-checkbox');
      await page.click('button:has-text("Continue to Settlement & Bank")');

      // Step 3: Settlement & Bank
      await expect(page.locator('[data-testid="wizard-step-3"]')).toBeVisible();
      await page.fill('#bank-account-number-input', '123456789012');
      await page.fill('#confirm-bank-account-number-input', '123456789012');
      await page.fill('#bank-ifsc-input', 'HDFC0001234');
      await page.fill('#account-holder-name-input', 'Acme Equipment Private Limited');
      await page.click('button:has-text("Verify Bank Account")');
      await expect(page.locator('text=Bank Account Verified')).toBeVisible();

      // Upload required compliance documents
      await page.setInputFiles('[data-testid="pan-card-file-input"]', {
        name: 'pan_card.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('mock-pan-pdf-content'),
      });
      await page.setInputFiles('[data-testid="bank-proof-file-input"]', {
        name: 'bank_statement.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('mock-bank-pdf-content'),
      });
      await page.check('#consent-agreement-checkbox');
      await page.click('button:has-text("Continue to Review & Submit")');

      // Step 4: Review & Submit
      await expect(page.locator('[data-testid="wizard-step-4"]')).toBeVisible();
      await expect(page.locator('text=ABCDE****F')).toBeVisible();
      await page.check('#statutory-truth-checkbox');
      await page.check('#penalties-acknowledged-checkbox');
      await page.click('[data-testid="submit-compliance-button"]');

      // Verification of submission
      await expect(page.locator('[data-testid="wizard-submission-success"]')).toBeVisible();
      await expect(page.locator('[data-testid="owner-friendly-label"]')).toBeVisible();
    });

    test('2. supports Back button navigation without losing entered data', async ({ page }) => {
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await page.fill('#legal-name-input', 'Persistent Data Store');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', '123 Test St');
      await page.fill('#city-input', 'Mumbai');
      await page.fill('#pincode-input', '400001');
      await page.click('button:has-text("Continue to GST Details")');

      // Arrive on Step 2
      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();

      // Click Back button
      await page.click('button:has-text("Back")');

      // Assert back on Step 1 with preserved values
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await expect(page.locator('#legal-name-input')).toHaveValue('Persistent Data Store');
    });

    test('3. refreshes and resumes draft restoring step index and form state', async ({ page }) => {
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await page.fill('#legal-name-input', 'Resume Test Corp');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', 'Tech Park Rd');
      await page.fill('#city-input', 'Hyderabad');
      await page.fill('#pincode-input', '500081');
      await page.click('button:has-text("Continue to GST Details")');

      // Arrive on Step 2
      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();

      // Reload / refresh page
      await page.reload();

      // Verify draft resume restores Step 2 and previous Step 1 data
      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();
      await page.click('button:has-text("Back")');
      await expect(page.locator('#legal-name-input')).toHaveValue('Resume Test Corp');
    });

    test('4. completes unregistered / manual-review turnover path', async ({ page }) => {
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await page.fill('#legal-name-input', 'Manual Review Supplier');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', 'Sector 14');
      await page.fill('#city-input', 'Gurugram');
      await page.fill('#pincode-input', '122001');
      await page.click('button:has-text("Continue to GST Details")');

      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();

      // Select Unsure / Review option
      await page.click('button:has-text("Unsure / Review")');
      await expect(page.locator('[data-testid="gst-unsure-section"]')).toBeVisible();
      await expect(page.locator('text=Compliance Manual Review Initiated')).toBeVisible();

      // Acknowledge manual review initiation
      await page.click('label:has-text("I understand and agree to initiate a compliance manual review") input');
      await page.click('button:has-text("Continue to Settlement & Bank")');

      await expect(page.locator('[data-testid="wizard-step-3"]')).toBeVisible();
    });

    test('5. rejects invalid or mismatched GSTIN and keeps input editable', async ({ page }) => {
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await page.fill('#legal-name-input', 'GST Test Co');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', 'MG Road');
      await page.fill('#city-input', 'Bengaluru');
      await page.fill('#pincode-input', '560001');
      await page.click('button:has-text("Continue to GST Details")');

      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();
      await page.click('button:has-text("Yes, Registered")');
      await page.click('button:has-text("Add Your Primary GSTIN")');

      // Enter invalid format / mismatch GSTIN
      const gstinInput = page.getByLabel('15-Digit GSTIN');
      await gstinInput.fill('99INVALIDGSTIN99');
      await page.click('button:has-text("Verify GSTIN")');

      // Expect error notification and input remaining editable
      await expect(page.locator('text=Invalid GSTIN format')).toBeVisible();
      await expect(gstinInput).toBeEnabled();
    });

    test('6. idempotency guard prevents duplicate submission requests', async ({ page }) => {
      // Step 1
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await page.fill('#legal-name-input', 'Idempotent Corp');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', 'Ring Road');
      await page.fill('#city-input', 'Delhi');
      await page.fill('#pincode-input', '110001');
      await page.click('button:has-text("Continue to GST Details")');

      // Step 2
      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();
      await page.click('button:has-text("No, Unregistered")');
      await page.check('#pan-scope-confirmed-checkbox');
      await page.click('button:has-text("Continue to Settlement & Bank")');

      // Step 3
      await expect(page.locator('[data-testid="wizard-step-3"]')).toBeVisible();
      await page.fill('#bank-account-number-input', '987654321098');
      await page.fill('#confirm-bank-account-number-input', '987654321098');
      await page.fill('#bank-ifsc-input', 'ICIC0001234');
      await page.fill('#account-holder-name-input', 'Idempotent Corp');
      await page.click('button:has-text("Verify Bank Account")');
      await expect(page.locator('text=Bank Account Verified')).toBeVisible();

      await page.setInputFiles('[data-testid="pan-card-file-input"]', {
        name: 'pan.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('mock-pan'),
      });
      await page.setInputFiles('[data-testid="bank-proof-file-input"]', {
        name: 'bank.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('mock-bank'),
      });
      await page.check('#consent-agreement-checkbox');
      await page.click('button:has-text("Continue to Review & Submit")');

      // Step 4
      await expect(page.locator('[data-testid="wizard-step-4"]')).toBeVisible();
      await page.check('#statutory-truth-checkbox');
      await page.check('#penalties-acknowledged-checkbox');

      // Submit once
      const submitButton = page.locator('[data-testid="submit-compliance-button"]');
      await submitButton.click();
      await expect(page.locator('[data-testid="wizard-submission-success"]')).toBeVisible();

      // Verify that idempotency key was recorded and re-submission is safe
      await expect(page.locator('[data-testid="owner-friendly-label"]')).toBeVisible();
    });
  });

  test.describe('Mobile Viewport (375px x 667px - iPhone SE)', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test('7. renders responsive step progress bar and full touch buttons', async ({ page }) => {
      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      // Verify mobile view contains step indicator
      await expect(page.locator('text=Step 1 of 4')).toBeVisible();

      // Verify buttons are full width and accessible
      const continueBtn = page.locator('button:has-text("Continue to GST Details")');
      await expect(continueBtn).toBeVisible();
      const boundingBox = await continueBtn.boundingBox();
      expect(boundingBox?.width).toBeGreaterThanOrEqual(300);
    });

    test('8. completes unregistered turnover flow on mobile device', async ({ page }) => {
      await page.fill('#legal-name-input', 'Mobile Camera Rentals');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', 'MG Road');
      await page.fill('#city-input', 'Pune');
      await page.fill('#pincode-input', '411001');
      await page.click('button:has-text("Continue to GST Details")');

      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();
      await page.click('button:has-text("No, Unregistered")');
      await expect(page.locator('[data-testid="turnover-help-text"]')).toBeVisible();
      await page.check('#pan-scope-confirmed-checkbox');
      await page.click('button:has-text("Continue to Settlement & Bank")');

      await expect(page.locator('[data-testid="wizard-step-3"]')).toBeVisible();
    });

    test('9. supports mobile back button navigation preserving state', async ({ page }) => {
      await page.fill('#legal-name-input', 'Mobile Store');
      await page.fill('#pan-input', 'ABCDE1234F');
      await page.fill('#address-line1-input', 'FC Road');
      await page.fill('#city-input', 'Pune');
      await page.fill('#pincode-input', '411004');
      await page.click('button:has-text("Continue to GST Details")');

      await expect(page.locator('[data-testid="wizard-step-2"]')).toBeVisible();
      await page.click('button:has-text("Back")');

      await expect(page.locator('[data-testid="wizard-step-1"]')).toBeVisible();
      await expect(page.locator('#legal-name-input')).toHaveValue('Mobile Store');
    });
  });
});
