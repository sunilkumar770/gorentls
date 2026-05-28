# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: kyc.spec.ts >> Store KYC Flow - Owner & Admin E2E >> As Owner >> should allow owner to complete Store KYC form and show submitted status
- Location: tests\e2e\kyc.spec.ts:16:9

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: page.fill: Test timeout of 30000ms exceeded.
Call log:
  - waiting for locator('input[placeholder="e.g. Hyderabad Premium Wheels"]')

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e6] [cursor=pointer]:
    - button "Open Next.js Dev Tools" [ref=e7]:
      - img [ref=e8]
    - generic [ref=e11]:
      - button "Open issues overlay" [ref=e12]:
        - generic [ref=e13]:
          - generic [ref=e14]: "1"
          - generic [ref=e15]: "2"
        - generic [ref=e16]:
          - text: Issue
          - generic [ref=e17]: s
      - button "Collapse issues badge" [ref=e18]:
        - img [ref=e19]
  - generic [ref=e21]:
    - navigation [ref=e23]:
      - generic [ref=e25]:
        - link "GoRentals" [ref=e26] [cursor=pointer]:
          - /url: /
          - img [ref=e28]
          - generic [ref=e30]: GoRentals
        - generic [ref=e31]:
          - link "Overview" [ref=e32] [cursor=pointer]:
            - /url: /owner
            - generic [ref=e33]: 🏠
            - text: Overview
          - link "Listings" [ref=e34] [cursor=pointer]:
            - /url: /owner/listings
            - generic [ref=e35]: 🏷️
            - text: Listings
          - link "Bookings" [ref=e36] [cursor=pointer]:
            - /url: /owner/bookings
            - generic [ref=e37]: 📋
            - text: Bookings
          - link "Messages" [ref=e38] [cursor=pointer]:
            - /url: /dashboard/messages
            - generic [ref=e39]: 💬
            - text: Messages
          - link "Profile" [ref=e40] [cursor=pointer]:
            - /url: /dashboard/profile
            - generic [ref=e41]: 👤
            - text: Profile
          - link "Go Premium" [ref=e42] [cursor=pointer]:
            - /url: /subscribe
            - generic [ref=e43]: 💎
            - text: Go Premium
        - generic [ref=e44]:
          - generic [ref=e46]:
            - button "Light mode" [ref=e47]:
              - img [ref=e48]
            - button "System mode" [ref=e55]:
              - img [ref=e56]
            - button "Dark mode" [ref=e58]:
              - img [ref=e59]
          - generic [ref=e61]:
            - generic "GoRentals User" [ref=e63]:
              - generic [ref=e64]: GU
            - generic [ref=e65]:
              - paragraph [ref=e67]: GoRentals
              - paragraph [ref=e68]: owner
          - button "Sign out" [ref=e69]
    - main [ref=e70]:
      - generic [ref=e72]:
        - generic [ref=e73]:
          - generic [ref=e74]:
            - button [ref=e75]:
              - img [ref=e76]
            - generic [ref=e78]:
              - heading "Store Verification KYC" [level=1] [ref=e79]
              - paragraph [ref=e80]: Complete store verification to unlock verified listings and secure rental payouts.
          - img [ref=e81]
        - generic [ref=e85]:
          - img [ref=e86]
          - generic [ref=e89]:
            - heading "Store KYC Submitted successfully!" [level=3] [ref=e90]
            - paragraph [ref=e91]: Within **48 hours**, we will contact you on your registered details to conduct a brief video call verification. Please keep your products visible and be present inside the store during the verification call.
          - generic [ref=e92]:
            - heading "Required Document Checklist:" [level=4] [ref=e93]
            - list [ref=e94]:
              - listitem [ref=e95]: Aadhaar Card (Mandatory document)
              - listitem [ref=e96]: Electricity/Store utility bill (Optional, but accelerates verification)
              - listitem [ref=e97]: 6-digit verification passkey chosen below
          - link "Go to Dashboard" [ref=e98] [cursor=pointer]:
            - /url: /owner
  - alert [ref=e99]
```

# Test source

```ts
  1   | import { test, expect } from '@playwright/test';
  2   | 
  3   | test.describe('Store KYC Flow - Owner & Admin E2E', () => {
  4   |   const ownerEmail = 'owner_perf_sre@example.com';
  5   |   const ownerPassword = 'Admin@GoRentals2025!';
  6   | 
  7   |   test.describe('As Owner', () => {
  8   |     test.beforeEach(async ({ page }) => {
  9   |       await page.goto('/login');
  10  |       await page.fill('input#email', ownerEmail);
  11  |       await page.fill('input#password', ownerPassword);
  12  |       await page.click('button[type="submit"]');
  13  |       await page.waitForURL(/\/owner|dashboard/);
  14  |     });
  15  | 
  16  |     test('should allow owner to complete Store KYC form and show submitted status', async ({ page }) => {
  17  |       // 1. Visit Owner Dashboard
  18  |       await page.goto('/owner');
  19  | 
  20  |       // 2. Expect identity verification banner to be visible and click the link
  21  |       const kycLink = page.locator('text=Verify Store (KYC)');
  22  |       await expect(kycLink).toBeVisible();
  23  |       await kycLink.click();
  24  | 
  25  |       // 3. We are now on /owner/kyc
  26  |       await expect(page).toHaveURL(/\/owner\/kyc/);
  27  | 
  28  |       // 4. Fill Store Details Form
> 29  |       await page.fill('input[placeholder="e.g. Hyderabad Premium Wheels"]', 'Hyderabad Premium Wheels');
      |                  ^ Error: page.fill: Test timeout of 30000ms exceeded.
  30  |       await page.fill('input[placeholder="e.g. +91 98765 43210"]', '+91 98765 43210');
  31  |       await page.fill('input[placeholder="e.g. sales@yourstore.com"]', 'sales@wheels.com');
  32  |       await page.selectOption('select', 'CAR_BIKE_STORE');
  33  | 
  34  |       // 5. Fill Physical Address details
  35  |       await page.fill('input[placeholder="Building No, Street Name"]', 'Kavuri Hills Phase 2');
  36  |       await page.fill('input[placeholder="Locality, Landmark"]', 'Near D-Mart');
  37  |       await page.fill('input[placeholder="Hyderabad"]', 'Hyderabad');
  38  |       await page.fill('input[placeholder="Telangana"]', 'Telangana');
  39  |       await page.fill('input[placeholder="500081"]', '500081');
  40  | 
  41  |       // 6. Products description & inventory summary
  42  |       await page.fill('textarea[placeholder="Briefly describe the categories and specifications of your catalog..."]', 'Premium sports bikes and luxury SUVs for rent.');
  43  |       await page.fill('input[placeholder="e.g. Cars: 5, Bikes: 10 or Total Units: 25"]', 'Cars: 3, Bikes: 12');
  44  | 
  45  |       // 7. Security Passkey (exactly 6 digits numeric)
  46  |       await page.fill('input[placeholder="••••••"]', '882200');
  47  | 
  48  |       // 8. Upload dummy Aadhaar front/back files
  49  |       const fileInputs = page.locator('input[type="file"]');
  50  |       await fileInputs.nth(0).setInputFiles({
  51  |         name: 'aadhaar_front.png',
  52  |         mimeType: 'image/png',
  53  |         buffer: Buffer.from('dummy-aadhaar-front')
  54  |       });
  55  |       await fileInputs.nth(1).setInputFiles({
  56  |         name: 'aadhaar_back.png',
  57  |         mimeType: 'image/png',
  58  |         buffer: Buffer.from('dummy-aadhaar-back')
  59  |       });
  60  | 
  61  |       // 9. Submit KYC Form
  62  |       const submitBtn = page.locator('button:has-text("Submit KYC Application")');
  63  |       await expect(submitBtn).toBeVisible();
  64  |       await submitBtn.click();
  65  |       
  66  |       // Wait for success status
  67  |       await expect(page.locator('text=Store KYC Submitted successfully!')).toBeVisible();
  68  |     });
  69  | 
  70  |     test('should display KYCStatusBadge appropriately in listing wizard', async ({ page }) => {
  71  |       // 1. Visit create listing gate directly
  72  |       await page.goto('/create-listing');
  73  | 
  74  |       // 2. Expect page to show Store KYC pending blocker if kycStatus != APPROVED
  75  |       await expect(page.locator('text=KYC pending — listing will be saved as a draft')).toBeVisible();
  76  |       await expect(page.locator('text=Complete KYC →')).toBeVisible();
  77  |     });
  78  |   });
  79  | 
  80  |   test.describe('As Admin', () => {
  81  |     test.beforeEach(async ({ page }) => {
  82  |       await page.goto('/login');
  83  |       await page.fill('input#email', 'admin@gorentals.com');
  84  |       await page.fill('input#password', 'Admin@GoRentals2025!');
  85  |       await page.click('button[type="submit"]');
  86  |       await page.waitForURL(/\/dashboard/);
  87  |     });
  88  | 
  89  |     test('should allow trust & safety admins to review KYC applications', async ({ page }) => {
  90  |       // 1. Visit Admin KYC Stores center
  91  |       await page.goto('/admin/kyc-stores');
  92  | 
  93  |       // 2. Expect header title and Copy button to be present
  94  |       await expect(page.locator('text=Store KYC Center')).toBeVisible();
  95  |       const copyBtn = page.locator('button:has-text("Copy page")');
  96  |       await expect(copyBtn).toBeVisible();
  97  | 
  98  |       // 3. Expect applications list or empty state to render
  99  |       const tableHeader = page.locator('th:has-text("Store Name")');
  100 |       await expect(tableHeader).toBeVisible();
  101 |     });
  102 |   });
  103 | });
  104 | 
```