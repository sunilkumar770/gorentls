import { test, expect, chromium } from '@playwright/test';

test.describe('GoRentls Live Production Audit', () => {
  const targetUrl = 'https://www.gorentls.com';

  test('Audit Homepage - Console, Hydration, Networks, Layout', async ({ page }) => {
    const consoleLogs: string[] = [];
    const pageErrors: Error[] = [];
    const failedRequests: { url: string; status: number; type: string }[] = [];
    const image404s: string[] = [];

    // Capture console messages
    page.on('console', msg => {
      const text = msg.text();
      const type = msg.type();
      consoleLogs.push(`[${type}] ${text}`);
    });

    // Capture page errors
    page.on('pageerror', err => {
      pageErrors.push(err);
    });

    // Capture network failures
    page.on('response', response => {
      const status = response.status();
      const url = response.url();
      const type = response.request().resourceType();
      if (status >= 400) {
        failedRequests.push({ url, status, type });
        if (type === 'image') {
          image404s.push(url);
        }
      }
    });

    // Set viewport to mobile (iPhone SE - 375px)
    await page.setViewportSize({ width: 375, height: 667 });

    // Navigate to homepage
    await page.goto(targetUrl, { waitUntil: 'load' });
    await page.waitForTimeout(2000); // Wait for animations/dynamic code

    // Print logs
    console.log('--- CONSOLE LOGS ---');
    consoleLogs.forEach(log => console.log(log));
    
    console.log('--- PAGE ERRORS ---');
    pageErrors.forEach(err => console.error(err));

    console.log('--- FAILED REQUESTS ---');
    failedRequests.forEach(req => console.log(`${req.status} | ${req.type} | ${req.url}`));

    // Check 1: Horizontal scroll overflow
    const overflow = await page.evaluate(() => {
      const docWidth = document.documentElement.scrollWidth;
      const viewWidth = window.innerWidth;
      return { docWidth, viewWidth, hasOverflow: docWidth > viewWidth };
    });
    console.log(`--- VIEWPORT CHECK: Width=${overflow.viewWidth}, ScrollWidth=${overflow.docWidth}, HasOverflow=${overflow.hasOverflow} ---`);

    // Check 2: Tap-accessible targets above fold (height > 667 is below fold)
    const smallCTAs = await page.evaluate(() => {
      const elements = Array.from(document.querySelectorAll('button, a'));
      const smalls: { text: string; tag: string; w: number; h: number; top: number }[] = [];
      elements.forEach((el: any) => {
        const rect = el.getBoundingClientRect();
        if (rect.top >= 0 && rect.top <= 667 && rect.width > 0 && rect.height > 0) {
          if (rect.width < 44 || rect.height < 44) {
            smalls.push({
              text: el.innerText || el.getAttribute('aria-label') || 'unlabeled',
              tag: el.tagName,
              w: rect.width,
              h: rect.height,
              top: rect.top
            });
          }
        }
      });
      return smalls;
    });
    console.log('--- CTAS ABOVE THE FOLD SIZE CHECK (< 44x44px) ---');
    smallCTAs.forEach(cta => console.log(`Target: ${cta.tag} (${cta.text}) size: ${cta.w}x${cta.h} at top: ${cta.top}px`));

    // Save outputs as window state variables to assert on
    expect(pageErrors.length).toBe(0);
  });
});
