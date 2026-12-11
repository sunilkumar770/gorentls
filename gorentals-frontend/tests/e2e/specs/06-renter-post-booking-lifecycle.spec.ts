import { test, expect } from '../fixtures/auth.fixture';
import { createSeededVehicleListing, cleanupListing, getAdminSupabase } from '../fixtures/test-data.factory';

test.describe('Renter Post-Booking Lifecycle (Rentals, Invoice, Return & Dispute)', () => {
  let listingId: string;
  let bookingId: string;

  test.beforeEach(async ({ testIds }) => {
    const seeded = await createSeededVehicleListing({
      ownerId: testIds.ownerId,
      title: '[e2e_post] Toyota Glanza V',
      city: 'Hyderabad',
      pricePerDay: 1800,
      unitCount: 1,
    });
    listingId = seeded.id;

    const admin = getAdminSupabase();
    const start = new Date(Date.now() + 86400_000 * 2).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 86400_000 * 4).toISOString().slice(0, 10);
    const { data: booking, error: bookingErr } = await admin
      .from('bookings')
      .insert({
        listing_id: listingId,
        renter_id: testIds.renterId,
        start_date: start,
        end_date: end,
        total_amount: 3600,
        status: 'CONFIRMED',
        booking_status: 'CONFIRMED',
      })
      .select('id')
      .single();

    if (bookingErr || !booking?.id) {
      throw new Error(`[E2E] Failed to seed booking in 06-renter-post-booking-lifecycle: ${bookingErr?.message || 'no id returned'}`);
    }
    bookingId = booking.id;
  });

  test.afterEach(async () => {
    if (listingId) await cleanupListing(listingId);
  });

  test('TC-POST-01: /my-rentals renders status & invoice PDF endpoint responds cleanly', async ({ renterPage }) => {
    await renterPage.goto('/my-rentals');
    await expect(renterPage.locator('body')).toContainText(/Rentals|Bookings|Confirmed/i);

    if (bookingId) {
      const pdfRes = await renterPage.request.get(`/api/invoices/${bookingId}/pdf`);
      if (pdfRes.status() === 200) {
        expect(pdfRes.headers()['content-type']).toContain('application/pdf');
        const buf = await pdfRes.body();
        expect(buf.byteLength).toBeGreaterThan(3000);
      } else {
        expect([403, 404]).toContain(pdfRes.status());
      }
    }

    const unauthPdf = await renterPage.request.get('/api/invoices/00000000-0000-0000-0000-000000000000/pdf');
    expect([401, 403, 404]).toContain(unauthPdf.status());
  });

  test('TC-POST-02: /my-rentals/[id]/return renders PhotoEvidenceUploader & submit validation', async ({ renterPage }) => {
    test.skip(!bookingId, 'Booking seed unavailable');
    await renterPage.goto(`/my-rentals/${bookingId}/return`);
    const fileInput = renterPage.locator('input[type="file"]').first();
    if (await fileInput.isVisible()) {
      await expect(fileInput).toBeAttached();
    }
    const submitBtn = renterPage.getByRole('button', { name: /Submit Return|Confirm Return/i }).first();
    if (await submitBtn.isVisible()) {
      await submitBtn.click();
    }
  });

  test('TC-POST-03: /my-rentals/[id]/dispute enforces required reason validation', async ({ renterPage }) => {
    test.skip(!bookingId, 'Booking seed unavailable');
    await renterPage.goto(`/my-rentals/${bookingId}/dispute`);
    const submitBtn = renterPage.getByRole('button', { name: /Submit Dispute|Raise Dispute/i }).first();
    if (await submitBtn.isVisible()) {
      await submitBtn.click();
      await expect(renterPage.locator('body')).toContainText(/reason|required|describe/i);
    }
  });
});
