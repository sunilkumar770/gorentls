import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken } from '@/utils/jwt';
import { PAYMENTS_CONFIG } from '@/config/payments';
import { razorpayRouteClient } from '@/lib/payments/razorpayClient';

export async function POST(req: Request) {
  try {
    // 1. Emergency Kill Switch Check
    if (PAYMENTS_CONFIG.PAYMENTS_KILL_SWITCH) {
      return NextResponse.json(
        {
          error: 'ServiceUnavailable',
          message: 'Payment processing is temporarily paused for scheduled maintenance.',
          code: 'PAYMENTS_TEMPORARILY_OFFLINE',
        },
        { status: 503 }
      );
    }

    // 2. Authenticate renter
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.split(' ')[1];
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const userClaims = await verifyAndParseToken(token);
    if (!userClaims) {
      return NextResponse.json({ error: 'Unauthorized', message: 'Invalid or expired token' }, { status: 401 });
    }

    // 3. Parse checkout payload
    const body = await req.json();
    const {
      vehicleId,
      startDateUtc,
      endDateUtc,
      baseRentalPaise,
      totalRentalGstPaise,
      refundableDepositPaise,
      grossCustomerPaymentPaise,
      taxComputationSnapshot,
      customerDocumentType,
    } = body;

    if (!vehicleId || !startDateUtc || !endDateUtc || !grossCustomerPaymentPaise) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Missing required checkout parameters' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();

    // 4. Fetch listing to resolve store owner ID
    const { data: listing, error: listingErr } = await supabase
      .from('listings')
      .select('*')
      .eq('id', vehicleId)
      .maybeSingle();

    if (listingErr || !listing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    const storeId = listing.owner_id;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const rentalPeriodRange = `[${startDateUtc}, ${endDateUtc}]`;

    // 5. Insert into vehicle_bookings (PostgreSQL GiST exclusion constraint blocks overlaps)
    const { data: booking, error: bookingErr } = await supabase
      .from('vehicle_bookings')
      .insert({
        vehicle_id: vehicleId,
        renter_id: userClaims.sub,
        store_id: storeId,
        rental_period: rentalPeriodRange,
        booking_status: 'AWAITING_PAYMENT',
        gross_payment_paise: grossCustomerPaymentPaise,
        base_rental_paise: baseRentalPaise || grossCustomerPaymentPaise,
        total_rental_gst_paise: totalRentalGstPaise || 0,
        security_deposit_paise: refundableDepositPaise || 0,
        income_tax_tds_paise: taxComputationSnapshot?.incomeTaxTdsPaise || 0,
        total_gst_tcs_paise: taxComputationSnapshot?.totalGstTcsPaise || 0,
        net_store_settlement_paise: taxComputationSnapshot?.netStoreSettlementPaise || baseRentalPaise,
        tax_computation_snapshot: taxComputationSnapshot || {},
        customer_document_type: customerDocumentType || 'GST_TAX_INVOICE_RULE_46',
        expires_at: expiresAt,
      })
      .select('id')
      .single();

    if (bookingErr) {
      // PostgreSQL GiST exclusion conflict error code: 23P01
      if (bookingErr.code === '23P01' || bookingErr.message.includes('no_overlapping_vehicle_bookings')) {
        return NextResponse.json(
          {
            error: 'Conflict',
            message: 'Selected dates overlap with an active vehicle booking reservation.',
            code: 'OVERLAPPING_BOOKING_EXCLUSION',
          },
          { status: 409 }
        );
      }

      console.error('[vehicle-checkout-api] Booking insert failed:', bookingErr);
      return NextResponse.json({ error: 'Database Error', message: bookingErr.message }, { status: 500 });
    }

    // 6. Invoke Payment Aggregator to create order with Route on_hold = true
    const storeSubMerchantId = listing.specifications?.sub_merchant_account_id;
    const order = await razorpayRouteClient.createOrder({
      amountPaise: grossCustomerPaymentPaise,
      currency: 'INR',
      receipt: booking.id,
      transferSubMerchantId: storeSubMerchantId,
      onHold: true,
      notes: {
        bookingId: booking.id,
        vehicleId,
        renterId: userClaims.sub,
      },
    });

    // 7. Attach order ID to vehicle booking
    await supabase
      .from('vehicle_bookings')
      .update({
        payment_order_id: order.orderId,
      })
      .eq('id', booking.id);

    return NextResponse.json(
      {
        bookingId: booking.id,
        bookingStatus: 'AWAITING_PAYMENT',
        expiresAtUtc: expiresAt,
        paymentOrderId: order.orderId,
        amountPaise: order.amountPaise,
        currency: order.currency,
        routeTransferOnHold: true,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[vehicle-checkout-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}
