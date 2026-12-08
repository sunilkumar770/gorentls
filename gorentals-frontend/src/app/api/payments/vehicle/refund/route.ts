import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';
import { evaluateCancellationRefund, buildCancellationLedgerPostings } from '@/lib/payments/cancellation';
import { razorpayRouteClient } from '@/lib/payments/razorpayClient';
import { resolveCheckoutState } from '@/lib/checkoutGuard';

export async function POST(req: Request) {
  try {
    if (
      process.env.ENABLE_VEHICLE_V2_PAYMENTS === 'false' ||
      (process.env.NODE_ENV !== 'test' && process.env.ENABLE_VEHICLE_V2_PAYMENTS !== 'true')
    ) {
      return NextResponse.json(
        { error: 'Vehicle V2 payments engine is retired/disabled', code: 'VEHICLE_V2_DISABLED' },
        { status: 410 }
      );
    }

    // 1. Authenticate user via hybrid auth
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    // 2. Parse request payload
    const body = await req.json();
    const { bookingId, reason } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Bad Request', message: 'bookingId is required' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();

    // 3. Fetch booking
    const { data: booking, error: bookingErr } = await supabase
      .from('vehicle_bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();

    if (bookingErr || !booking) {
      return NextResponse.json({ error: 'Not Found', message: 'Booking reservation not found' }, { status: 404 });
    }

    // Verify caller authorization
    const isRenter = booking.renter_id === auth.user.id;
    const isOwner = booking.store_id === auth.user.id;
    const isAdmin = auth.role === 'ADMIN' || auth.role === 'SUPER_ADMIN';

    if (!isRenter && !isOwner && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden', message: 'Not authorized to cancel this booking' }, { status: 403 });
    }

    if (booking.booking_status === 'CANCELLED') {
      return NextResponse.json(
        { error: 'Conflict', message: 'Booking is already cancelled' },
        { status: 409 }
      );
    }

    if (booking.booking_status === 'HANDED_OVER' || booking.booking_status === 'COMPLETED') {
      return NextResponse.json(
        { error: 'Conflict', message: 'Cannot cancel an in-progress or completed rental. Use vehicle return.' },
        { status: 409 }
      );
    }

    // If still awaiting payment, simple cancellation with 0 refund
    if (booking.booking_status === 'AWAITING_PAYMENT') {
      await supabase
        .from('vehicle_bookings')
        .update({
          booking_status: 'CANCELLED',
          cancellation_reason: reason || 'Cancelled before payment capture',
          cancelled_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', booking.id);

      const checkoutState = resolveCheckoutState({ ...booking, booking_status: 'CANCELLED' });

      return NextResponse.json({
        success: true,
        bookingId: booking.id,
        bookingStatus: 'CANCELLED',
        tierApplied: 'TIER_AWAITING_PAYMENT_CANCELLED',
        totalRefundPaise: 0,
        rentRefundPaise: 0,
        depositRefundPaise: 0,
        storeCancellationPayoutPaise: 0,
        checkoutState,
      });
    }

    // 4. Calculate statutory pre-pickup cancellation tiers (Asia/Kolkata)
    // Extract pickup timestamp from rental_period e.g. "[2026-11-05T10:00:00Z, 2026-11-07T10:00:00Z]"
    let pickupTimestampUtc: string = booking.created_at || new Date().toISOString();
    if (booking.rental_period) {
      const match = String(booking.rental_period).match(/[\[\(]([^,]+)/);
      if (match && match[1]) {
        pickupTimestampUtc = match[1].trim().replace(/['"]/g, '');
      }
    }

    const nowUtc = new Date().toISOString();
    const refundResult = evaluateCancellationRefund(
      booking.id,
      booking.base_rental_paise,
      booking.total_rental_gst_paise,
      booking.security_deposit_paise,
      pickupTimestampUtc,
      nowUtc
    );

    // 5. Post cancellation ledger postings if journal exists
    let journalId: string | null = null;
    try {
      const { data: journal } = await supabase
        .from('ledger_journals')
        .insert({
          booking_id: booking.id,
          journal_type: 'CANCELLATION_REFUND',
          description: `Pre-pickup cancellation: tier=${refundResult.tierApplied}, refundPaise=${refundResult.totalRefundPaise}`,
        })
        .select('id')
        .single();

      if (journal && booking.tax_computation_snapshot) {
        journalId = journal.id;
        const postings = buildCancellationLedgerPostings(
          journal.id,
          booking.tax_computation_snapshot,
          refundResult
        );

        const postingRows = postings.map((p) => ({
          journal_id: journal.id,
          account_code: p.accountCode,
          direction: p.direction,
          amount_paise: p.amountPaise,
        }));

        await supabase.from('ledger_postings').insert(postingRows);
      }
    } catch (err: any) {
      console.warn('[vehicle-refund-api] Ledger posting warning:', err.message);
    }

    // 6. Initiate gateway refund if payment was captured and refund amount > 0
    let gatewayRefundId: string | null = null;
    if (refundResult.totalRefundPaise > 0 && booking.payment_id) {
      try {
        const refundResponse = await razorpayRouteClient.initiateRefund({
          paymentId: booking.payment_id,
          amountPaise: refundResult.totalRefundPaise,
          notes: {
            bookingId: booking.id,
            reason: reason || 'Customer requested pre-pickup cancellation',
          },
        });
        gatewayRefundId = refundResponse.refundId;
      } catch (err: any) {
        console.error('[vehicle-refund-api] Gateway refund warning:', err);
      }
    }

    // 7. Update booking status
    await supabase
      .from('vehicle_bookings')
      .update({
        booking_status: 'CANCELLED',
        cancellation_reason: reason || 'Pre-pickup cancellation',
        cancelled_at: nowUtc,
        refund_amount_paise: refundResult.totalRefundPaise,
        updated_at: nowUtc,
      })
      .eq('id', booking.id);

    const checkoutState = resolveCheckoutState({ ...booking, booking_status: 'CANCELLED' });

    return NextResponse.json({
      success: true,
      bookingId: booking.id,
      bookingStatus: 'CANCELLED',
      tierApplied: refundResult.tierApplied,
      totalRefundPaise: refundResult.totalRefundPaise,
      rentRefundPaise: refundResult.rentRefundPaise,
      depositRefundPaise: refundResult.depositRefundPaise,
      storeCancellationPayoutPaise: refundResult.storeCancellationPayoutPaise,
      gatewayRefundId,
      journalId,
      checkoutState,
    });
  } catch (err: any) {
    console.error('[vehicle-refund-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Refund processing failed' }, { status: 500 });
  }
}
