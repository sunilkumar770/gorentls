import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing } from '../fixtures/test-data.factory';
import { mockGoogleMapsVerification } from '../fixtures/network-mocks';

test.describe('Owner Listing CRUD & Activation Gates', () => {
  test('TC-OWN-04: Unverified owner is blocked from publishing listing', async ({ pendingOwnerPage, testIds }) => {
    const draft = await createSeededVehicleListing({ ownerId: testIds.pendingOwnerId, title: '[e2e_gate] Draft Bus' });
    try {
      const res = await pendingOwnerPage.request.patch(`/api/owner/listings/${draft.id}/publish`);
      expect([400, 403, 422]).toContain(res.status());
    } finally {
      await cleanupListing(draft.id);
    }
  });

  test('TC-OWN-07: Approved owner archives and restores a listing', async ({ ownerPage, testIds }) => {
    await mockGoogleMapsVerification(ownerPage);
    const seeded = await createSeededVehicleListing({ ownerId: testIds.ownerId, title: '[e2e_crud] Kia Carens' });
    try {
      const archiveRes = await ownerPage.request.patch(`/api/owner/listings/${seeded.id}/archive`);
      expect(archiveRes.status()).toBe(200);

      const restoreRes = await ownerPage.request.patch(`/api/owner/listings/${seeded.id}/restore`);
      expect(restoreRes.status()).toBe(200);
    } finally {
      await cleanupListing(seeded.id);
    }
  });
});
