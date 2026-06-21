import { test, expect } from '@playwright/test';

test.describe('Booking Flow Walkthrough', () => {
  const listingId = '94476989-248b-4f84-8f5c-a00fad94215c';
  const targetUrl = `https://www.gorentls.com/listings/${listingId}`;

  test('Logged-in browse, login, and booking initiation', async ({ page }) => {
    const consoleLogs: string[] = [];
    const pageErrors: Error[] = [];

    page.on('console', msg => consoleLogs.push(`[${msg.type()}] ${msg.text()}`));
    page.on('pageerror', err => pageErrors.push(err));

    // 1. Logged-out browse
    console.log(`Navigating to listing: ${targetUrl}`);
    await page.goto(targetUrl);
    await page.waitForTimeout(3000);

    console.log('Listing title:', await page.title());
    const mainHeading = await page.locator('h1').first().innerText();
    console.log('Listing Main Heading:', mainHeading);
    expect(pageErrors.length).toBe(0);

    // 2. Sign in as renter user
    console.log('Navigating to login page...');
    await page.goto('https://www.gorentls.com/login');
    await page.waitForTimeout(2000);

    // Clear logs for login step
    consoleLogs.length = 0;
    pageErrors.length = 0;

    await page.fill('input#email', 'jai220507@gmail.com');
    await page.fill('input#password', 'Hanuman@@221');
    
    console.log('Submitting login form...');
    await page.click('button[type="submit"]');
    
    // Wait for redirect
    await page.waitForTimeout(5000);
    console.log('Post-login URL:', page.url());

    const loginErrorLogs = consoleLogs.filter(log => log.startsWith('[error]'));
    console.log(`Login console errors: ${loginErrorLogs.length}`);
    expect(pageErrors.length).toBe(0);

    // 3. Direct booking initiation
    const startStr = '2026-07-15';
    const endStr = '2026-07-17';
    const checkoutDirectUrl = `https://www.gorentls.com/checkout?item=${listingId}&start=${startStr}&end=${endStr}`;
    console.log(`Directly navigating to checkout URL: ${checkoutDirectUrl}`);
    
    consoleLogs.length = 0;
    pageErrors.length = 0;
    
    await page.goto(checkoutDirectUrl);
    await page.waitForTimeout(5000);
    console.log('Checkout Page URL:', page.url());
    
    await page.screenshot({ path: 'checkout-page.png' });
    console.log('Screenshot of checkout page saved.');

    const checkoutPageText = await page.locator('body').innerText();
    
    // Check if the page loaded successfully
    expect(checkoutPageText).toContain('Review & Reserve');

    // 4. Check if payment gateway locked/sandboxed
    const isSandboxSimulation = checkoutPageText.includes('Sandbox') || checkoutPageText.includes('simulation') || checkoutPageText.includes('Locked');
    console.log('Payment Mode Sandbox/Locked indicator present:', isSandboxSimulation);
    expect(isSandboxSimulation).toBe(true);

    const payBtn = page.locator('button:has-text("Pay"), button:has-text("Proceed"), button:has-text("Book")');
    const payBtnCount = await payBtn.count();
    console.log(`Found ${payBtnCount} active payment buttons on locked checkout page.`);
    for (let i = 0; i < payBtnCount; i++) {
      const text = await payBtn.nth(i).innerText();
      const enabled = await payBtn.nth(i).isEnabled();
      console.log(`Button ${i}: "${text}" (enabled=${enabled})`);
    }
  });
});
