import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing } from '../fixtures/test-data.factory';

test.describe('Cross-Role Owner <-> Renter Concurrency & Lifecycle', () => {
  let listingId: string;

  test.beforeEach(async ({ testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: '[e2e_multi] 2-Unit Mahindra Thar Fleet',
      unitCount: 2,
    });
    listingId = seeded.id;
  });

  test.afterEach(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  test('TC-INT-02: 2-unit fleet allows 2 overlapping locks and rejects the 3rd with 409', async ({ renterPage }) => {
    const d = (days: number) => new Date(Date.now() + 86400_000 * days).toISOString().slice(0, 10);

    const lock1 = await renterPage.request.post('/api/bookings/lock', {
      data: { listingId, rentalMode: 'SELF_DRIVE', startDate: d(20), endDate: d(23) },
    });
    expect([200, 201]).toContain(lock1.status());

    const lock2 = await renterPage.request.post('/api/bookings/lock', {
      data: { listingId, rentalMode: 'SELF_DRIVE', startDate: d(21), endDate: d(24) },
    });
    expect([200, 201]).toContain(lock2.status());

    const lock3 = await renterPage.request.post('/api/bookings/lock', {
      data: { listingId, rentalMode: 'SELF_DRIVE', startDate: d(20), endDate: d(22) },
    });
    expect([409, 422]).toContain(lock3.status());
  });
});
