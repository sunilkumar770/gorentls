import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing } from '../fixtures/test-data.factory';
import { AvailabilityPage } from '../pages/Availability.pom';

test.describe('Sprint 5 Multi-Unit Fleet Calendar', () => {
  let listingId: string;

  test.beforeEach(async ({ testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: '[e2e_fleet] 12-Seater Tempo Traveller',
      category: 'tempo_travellers',
      unitCount: 2,
    });
    listingId = seeded.id;
  });

  test.afterEach(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  test('TC-CAL-03: Owner adds a fleet unit plate via FleetUnitsDrawer', async ({ ownerPage }) => {
    const uniquePlate = `TS07EA${Math.floor(1000 + Math.random() * 9000)}`;
    await ownerPage.goto(`/owner/listings/${listingId}/edit`);
    const avail = new AvailabilityPage(ownerPage);
    await avail.manageFleetBtn.waitFor({ state: 'visible', timeout: 20_000 });
    await avail.addFleetUnit('Tempo #3', uniquePlate);
    await expect(ownerPage.getByText(uniquePlate)).toBeVisible({ timeout: 25_000 });
  });
});
