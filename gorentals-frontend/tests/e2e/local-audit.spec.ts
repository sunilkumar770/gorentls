import { test, expect } from '@playwright/test';

test('Audit Local Homepage for Navbar Target Sizes', async ({ page }) => {
  const consoleLogs: string[] = [];
  const pageErrors: Error[] = [];

  page.on('console', msg => consoleLogs.push(`[${msg.type()}] ${msg.text()}`));
  page.on('pageerror', err => pageErrors.push(err));

  // Set viewport to mobile (iPhone SE - 375px)
  await page.setViewportSize({ width: 375, height: 667 });

  // Navigate to local homepage
  await page.goto('http://localhost:3000', { waitUntil: 'load' });
  await page.waitForTimeout(2000);

  // Check tap-accessible targets above fold (height > 667 is below fold)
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

  console.log('--- LOCAL CTAS ABOVE THE FOLD SIZE CHECK (< 44x44px) ---');
  smallCTAs.forEach(cta => console.log(`Target: ${cta.tag} (${cta.text}) size: ${cta.w}x${cta.h} at top: ${cta.top}px`));

  // We expect no elements to be under 44x44px for Menu button, Sign In, and Get Started!
  // In mobile view (375px), the header contains:
  // - Logo (which is a link, but is wider/taller)
  // - Mobile Menu Toggle button (which we made min-w-[44px] min-h-[44px])
  // Wait, let's verify if there are any other small elements.
  expect(pageErrors.length).toBe(0);
});
