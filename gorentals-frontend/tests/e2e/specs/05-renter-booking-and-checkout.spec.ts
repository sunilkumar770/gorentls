import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing } from '../fixtures/test-data.factory';
import { stubRazorpayModal } from '../fixtures/network-mocks';
import { ListingDetailPage } from '../pages/ListingDetail.pom';

test.describe('Booking Lock & Transactional Checkout', () => {
  let listingId: string;

  test.beforeEach(async ({ testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: '[e2e_checkout] Hyundai Creta AT',
      city: 'Hyderabad',
      pricePerDay: 2800,
      unitCount: 1,
    });
    listingId = seeded.id;
  });

  test.afterEach(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  test('TC-CHK-01 & TC-CHK-03: Lock dates -> Checkout -> Stubbed Razorpay -> Success', async ({ renterPage }) => {
    await stubRazorpayModal(renterPage, 'success');
    const detail = new ListingDetailPage(renterPage);
    await detail.goto(listingId);
    await detail.selectFutureDateRange(10, 12);

    const lockPromise = renterPage.waitForResponse((r) => r.url().includes('/api/bookings/lock'));
    await detail.bookNowBtn.click();
    const lockRes = await lockPromise;
    expect([200, 201]).toContain(lockRes.status());

    await expect(renterPage).toHaveURL(/\/checkout(\/|\?)/);
    const termsCheckbox = renterPage.getByRole('checkbox').first();
    await termsCheckbox.waitFor({ state: 'visible' });
    if ((await termsCheckbox.getAttribute('aria-checked')) !== 'true') {
      await termsCheckbox.click();
    }
    await expect(termsCheckbox).toHaveAttribute('aria-checked', 'true');
    const payBtn = renterPage.getByRole('button', { name: /Pay\s+₹|Confirm & Pay/i }).first();
    await payBtn.click();
    await expect(renterPage).toHaveURL(/\/(checkout|payment)\/success/, { timeout: 25_000 });
  });

  test('TC-CHK-02: Owner cannot self-book own listing', async ({ ownerPage }) => {
    const start = new Date(Date.now() + 86400_000 * 14).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 86400_000 * 16).toISOString().slice(0, 10);
    const res = await ownerPage.request.post('/api/bookings/lock', {
      data: { listingId, rentalMode: 'SELF_DRIVE', startDate: start, endDate: end },
    });
    expect([400, 403]).toContain(res.status());
  });
});
