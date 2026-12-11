import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing } from '../fixtures/test-data.factory';

const PUBLIC_RESPONSIVE_ROUTES = ['/', '/search', '/pricing', '/login', '/about', '/contact'] as const;
const MOBILE_VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
] as const;

test.describe('Responsive Mobile Layout & Error Resilience', () => {
  test.describe.configure({ mode: 'serial' });
  let listingId: string;
  const listingTitle = '[e2e_responsive] Toyota Innova Crysta';

  test.beforeAll(async ({ testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: listingTitle,
      category: 'cars',
      city: 'Hyderabad',
      pricePerDay: 3800,
      unitCount: 1,
    });
    listingId = seeded.id;
  });

  test.afterAll(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  for (const vp of MOBILE_VIEWPORTS) {
    test(`TC-UX-01 (${vp.width}x${vp.height}): Zero horizontal overflow across public & auth routes`, async ({ page }) => {
      await page.setViewportSize(vp);
      for (const route of PUBLIC_RESPONSIVE_ROUTES) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(
          overflow.scrollWidth <= overflow.innerWidth + 1,
          `Horizontal overflow on ${route} at ${vp.width}x${vp.height}: scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth}`
        ).toBe(true);
      }
    });
  }

  test('TC-UX-03 (390x844): Search touch target >=44px, listing detail BottomNav suppression & z>=300 booking drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/search?city=Hyderabad', { waitUntil: 'domcontentloaded' });

    const keywordInput = page.getByTestId('search-keyword-input');
    await expect(keywordInput).toBeVisible();
    const inputBox = await keywordInput.boundingBox();
    expect(inputBox, 'search-keyword-input should have a bounding box').not.toBeNull();
    expect(inputBox!.height).toBeGreaterThanOrEqual(44);

    const resultsGrid = page.getByTestId('search-results-grid');
    await expect(resultsGrid).toBeVisible({ timeout: 25_000 });
    const targetCard = resultsGrid.locator(`a[href^="/listings/${listingId}"]`).first();
    await expect(targetCard).toBeVisible();
    await targetCard.click();

    await expect(page).toHaveURL(new RegExp(`/listings/${listingId}`));

    const detailOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(
      detailOverflow.scrollWidth <= detailOverflow.innerWidth + 1,
      `Horizontal overflow on /listings/${listingId}: scrollWidth=${detailOverflow.scrollWidth}, innerWidth=${detailOverflow.innerWidth}`
    ).toBe(true);

    // BottomNav must be suppressed on listing detail pages so it never collides with mobile-booking-bar
    await expect(page.getByTestId('mobile-bottom-nav')).not.toBeVisible();

    const bookingBar = page.getByTestId('mobile-booking-bar');
    await expect(bookingBar).toBeVisible();
    await bookingBar.getByRole('button', { name: /Check Dates & Reserve/i }).click();

    const drawer = page.getByTestId('mobile-booking-drawer');
    await expect(drawer).toBeVisible();

    const drawerZIndex = await drawer.evaluate((el) => Number(window.getComputedStyle(el).zIndex));
    expect(drawerZIndex).toBeGreaterThanOrEqual(300);

    const drawerOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(
      drawerOverflow.scrollWidth <= drawerOverflow.innerWidth + 1,
      `Horizontal overflow with mobile-booking-drawer open: scrollWidth=${drawerOverflow.scrollWidth}, innerWidth=${drawerOverflow.innerWidth}`
    ).toBe(true);

    await expect(drawer.getByTestId('booking-widget')).toBeVisible();
    await expect(drawer.getByTestId('booking-submit-cta')).toBeVisible();
  });

  test('TC-UX-02: Graceful error UI when /api/listings returns 500', async ({ page }) => {
    await page.route('**/api/listings**', (route) => route.fulfill({ status: 500, body: 'Internal Error' }));
    await page.route('**/rest/v1/listings**', (route) => route.fulfill({ status: 500, body: 'Internal Error' }));
    await page.goto('/search');
    await expect(page.getByText(/Failed to load listings|try again/i)).toBeVisible();
  });
});
