import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing } from '../fixtures/test-data.factory';
import { mockHyderabadGeolocation } from '../fixtures/network-mocks';
import { SearchPage } from '../pages/Search.pom';

test.describe('Renter Search, Geolocation & Filters', () => {
  let listingId: string;

  test.beforeAll(async ({ testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: '[e2e_search] Maruti Ertiga Tourer',
      category: 'cars',
      city: 'Hyderabad',
    });
    listingId = seeded.id;
  });

  test.afterAll(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  test('TC-RNT-01 & TC-RNT-03: City, category, drive-type filters & Reset Filters', async ({ page }) => {
    const search = new SearchPage(page);
    await search.goto('city=Hyderabad');
    await expect(page.getByText('Maruti Ertiga Tourer').first()).toBeVisible();

    await search.selectCategory('Cars & SUVs');
    await expect(page).toHaveURL(/category=cars/);

    await search.selectDriveMode('Self Drive');
    await expect(page).toHaveURL(/rental_mode=SELF_DRIVE/);

    await search.resetFiltersBtn.click();
    await expect(page).not.toHaveURL(/category=cars/);
  });

  test('TC-RNT-02: GPS Geolocation reverse-geocodes to Hyderabad', async ({ page }) => {
    await mockHyderabadGeolocation(page);
    const search = new SearchPage(page);
    await search.goto();
    await search.locationTrigger.click();
    const gpsBtn = page.getByRole('button', { name: /Use My Location|Detect/i });
    if (await gpsBtn.isVisible()) {
      await gpsBtn.click();
      await expect(page.locator('body')).toContainText(/Hyderabad|Madhapur/i);
    }
  });
});
