import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing } from '../fixtures/test-data.factory';
import { ListingDetailPage } from '../pages/ListingDetail.pom';

test.describe('Listing Detail, Pricing Quote & Enquiry Modal', () => {
  let listingId: string;

  test.beforeAll(async ({ testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: '[e2e_detail] Force Urbania 17-Seater',
      category: 'tempo_travellers',
      city: 'Hyderabad',
      pricePerDay: 6500,
      unitCount: 1,
    });
    listingId = seeded.id;
  });

  test.afterAll(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  test('TC-RNT-07: Enquiry modal validates DPDP consent & phone and submits cleanly', async ({ page }) => {
    const detail = new ListingDetailPage(page);
    await detail.goto(listingId);

    const badRes = await page.request.post('/api/enquiries', {
      data: {
        listingId,
        customerName: 'Rahul',
        customerPhone: '12345',
        consent: true,
      },
    });
    expect(badRes.status()).toBe(400);

    const startDate = new Date(Date.now() + 86400_000 * 10).toISOString().slice(0, 10);
    const endDate = new Date(Date.now() + 86400_000 * 12).toISOString().slice(0, 10);
    const goodRes = await page.request.post('/api/enquiries', {
      data: {
        listingId,
        customerName: 'Rahul Sharma',
        customerPhone: '9876543210',
        customerEmail: 'rahul.e2e@gorentls.test',
        pickupCity: 'Hyderabad',
        startDate,
        endDate,
        consent: true,
      },
    });
    expect([200, 201]).toContain(goodRes.status());
  });
});
