import { test, expect } from '@playwright/test';

test('Search page audit', async ({ page }) => {
  await page.goto('https://www.gorentls.com/search');
  await page.waitForTimeout(3000);
  
  const listingCards = page.locator('a[href^="/listings/"], div[class*="listing-card"], a[href*="/listings/"]');
  const count = await listingCards.count();
  console.log(`Found ${count} listing cards on search page.`);
  
  // List first 5 card text/hrefs
  for (let i = 0; i < Math.min(count, 5); i++) {
    const card = listingCards.nth(i);
    const href = await card.getAttribute('href');
    const text = await card.innerText();
    console.log(`Card ${i}: href=${href}, text=${text.replace(/\n/g, ' ')}`);
  }
});
