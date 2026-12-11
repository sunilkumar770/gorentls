import { Page } from '@playwright/test';
import { buildRazorpaySignature, getAdminSupabase } from './test-data.factory';

export async function mockHyderabadGeolocation(page: Page) {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 17.385, longitude: 78.4867 });
  await page.route('**/api/location/reverse-geocode**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        city: 'Hyderabad',
        locality: 'Madhapur',
        state: 'Telangana',
        formattedAddress: 'Madhapur, Hyderabad, Telangana 500081',
      }),
    });
  });
}

export async function mockGoogleMapsVerification(page: Page) {
  await page.route('**/api/maps/resolve-link', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        resolvedUrl: 'https://maps.google.com/?q=17.4483,78.3915',
        baseLocation: {
          placeId: 'ChIJ_E2E_HYD_PLACE',
          formattedAddress: 'HITEC City, Hyderabad, Telangana 500081, India',
          locality: 'HITEC City',
          city: 'Hyderabad',
          state: 'Telangana',
          postalCode: '500081',
          country: 'India',
          lat: 17.4483,
          lng: 78.3915,
          accuracyMeters: 15,
          source: 'url',
          trustLevel: 'HIGH_TRUST',
          isVerified: true,
          verifiedAt: new Date().toISOString(),
        },
      }),
    });
  });
}

export async function stubRazorpayModal(page: Page, outcome: 'success' | 'dismiss' = 'success') {
  await page.addInitScript(
    ({ mode }) => {
      (window as any).Razorpay = function MockRazorpay(options: any) {
        return {
          open() {
            if (mode === 'dismiss') {
              options.modal?.ondismiss?.();
              return;
            }
            const orderId = options.order_id || 'order_e2e_mock_123';
            const paymentId = `pay_e2e_${Date.now()}`;
            options.handler?.({
              razorpay_order_id: orderId,
              razorpay_payment_id: paymentId,
              razorpay_signature: (window as any).__E2E_RZP_SIG__ || 'mock_sig',
            });
          },
          on() {},
        };
      };
    },
    { mode: outcome }
  );

  if (outcome === 'success') {
    await page.route('**/api/payments/vehicle/verify', async (route) => {
      const reqBody = route.request().postDataJSON() || {};
      const orderId = reqBody.razorpay_order_id || 'order_e2e_mock_123';
      const paymentId = reqBody.razorpay_payment_id || `pay_e2e_${Date.now()}`;
      const validSig = buildRazorpaySignature(orderId, paymentId);
      await route.continue({
        postData: JSON.stringify({ ...reqBody, razorpay_signature: validSig }),
      });
    });

    await page.route('**/checkout**', async (route) => {
      const req = route.request();
      const postData = req.postData() || '';
      if (req.method() !== 'POST' || !req.headers()['next-action'] || !postData.includes('pay_e2e_')) {
        await route.continue();
        return;
      }

      let payload: Record<string, any> = {};
      try {
        const parsed = JSON.parse(postData);
        payload = Array.isArray(parsed) ? parsed[0] || {} : parsed;
      } catch {
        // Non-JSON payload
      }

      const serverResp = await route.fetch();
      const rawBody = await serverResp.text();

      if (payload.bookingId && payload.razorpayPaymentId && payload.razorpayOrderId) {
        const admin = getAdminSupabase();
        const { data: bk } = await admin
          .from('bookings')
          .select('advance_amount_paise, advance_amount')
          .eq('id', payload.bookingId)
          .maybeSingle();
        const amountInr = bk?.advance_amount_paise
          ? Number(bk.advance_amount_paise) / 100
          : Number(bk?.advance_amount || 1000);

        await admin.rpc('confirm_payment_and_booking', {
          p_booking_id: payload.bookingId,
          p_payment_id: payload.razorpayPaymentId,
          p_razorpay_order_id: payload.razorpayOrderId,
          p_amount: amountInr,
          p_payment_kind: payload.paymentKind || 'ADVANCE',
          p_escrow_status: 'ADVANCE_HELD',
          p_payment_status: 'PARTIALLY_PAID',
          p_status: 'CONFIRMED',
          p_booking_status: 'CONFIRMED',
        });
      }

      const lines = rawBody.split('\n');
      const patchedBody = lines
        .map((line) => (line.startsWith('1:') ? '1:{"success":true}' : line))
        .join('\n');

      const headers = { ...serverResp.headers() };
      delete headers['content-length'];
      await route.fulfill({
        status: 200,
        headers,
        body: patchedBody,
      });
    });
  }
}
