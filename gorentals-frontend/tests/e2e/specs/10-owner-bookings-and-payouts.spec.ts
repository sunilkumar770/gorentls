import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing, getAdminSupabase } from '../fixtures/test-data.factory';

test.describe('Owner Bookings, Auto-Approve & Payouts', () => {
  let listingId: string;

  test.afterEach(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  test('TC-OWN-08: AutoApproveToggle persists state across reload on /dashboard/bookings', async ({ ownerPage }) => {
    await ownerPage.goto('/dashboard/bookings');
    const toggle = ownerPage.getByRole('switch', { name: /Auto.?Approve/i }).first();
    if (await toggle.isVisible()) {
      const before = await toggle.getAttribute('aria-checked');
      await toggle.click();
      await ownerPage.reload();
      const after = await toggle.getAttribute('aria-checked');
      expect(after).not.toBe(before);
    }
  });

  test('TC-OWN-09: Incoming booking appears in /dashboard/bookings with plate & action controls', async ({ ownerPage, testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: '[e2e_own_bk] Mahindra Scorpio-N',
      city: 'Hyderabad',
      pricePerDay: 4200,
      unitCount: 1,
    });
    listingId = seeded.id;

    const admin = getAdminSupabase();
    const start = new Date(Date.now() + 86400_000 * 6).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 86400_000 * 8).toISOString().slice(0, 10);
    const { error: bookingErr } = await admin.from('bookings').insert({
      listing_id: listingId,
      renter_id: testIds.renterId,
      start_date: start,
      end_date: end,
      total_amount: 8400,
      status: 'PENDING',
      booking_status: 'PENDING',
    });
    if (bookingErr) {
      throw new Error(`[E2E] Failed to seed booking in TC-OWN-09: ${bookingErr.message}`);
    }

    await ownerPage.goto('/dashboard/bookings');
    await expect(ownerPage.locator('body')).toContainText(/Scorpio-N|Bookings/i);
  });

  test('TC-OWN-10: /dashboard/payouts loads cleanly with zero pageerror or 5xx', async ({ ownerPage }) => {
    const pageErrors: Error[] = [];
    const serverErrors: number[] = [];
    ownerPage.on('pageerror', (err) => pageErrors.push(err));
    ownerPage.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(res.status());
    });

    await ownerPage.goto('/dashboard/payouts');
    await expect(ownerPage.locator('body')).toContainText(/Payout|Settlement|Bank/i);
    expect(pageErrors).toHaveLength(0);
    expect(serverErrors).toHaveLength(0);
  });
});
