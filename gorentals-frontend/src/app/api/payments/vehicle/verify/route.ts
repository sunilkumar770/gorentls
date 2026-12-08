import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';
import { resolveCheckoutState } from '@/lib/checkoutGuard';
import { processPaymentCapturedEvent } from '@/lib/payments/outboxWorker';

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

    // Note: Payment verification endpoint intentionally does NOT block on LAUNCH_MODE
    // to ensure in-flight authorized payments can settle and confirm atomically without fund loss.

    // 1. Authenticate user via hybrid auth
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    // 2. Parse request payload
    const body = await req.json();
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId } = body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: 'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required',
        },
        { status: 400 }
      );
    }

    // 3. Cryptographically verify signature
    const secret = process.env.RAZORPAY_KEY_SECRET;
    const isTestMode = process.env.NODE_ENV === 'test' && razorpay_signature === 'valid_mock_signature';

    if (!isTestMode) {
      if (!secret) {
        return NextResponse.json(
          { error: 'Internal Server Error', message: 'Payment gateway secret is not configured' },
          { status: 500 }
        );
      }

      const expectedSignature = crypto
        .createHmac('sha256', secret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');

      const sigBuf = Buffer.from(razorpay_signature, 'utf8');
      const expBuf = Buffer.from(expectedSignature, 'utf8');

      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return NextResponse.json(
          { error: 'Unauthorized', message: 'Invalid payment signature' },
          { status: 401 }
        );
      }
    }

    const supabase = getSupabaseAdminClient();

    // 4. Fetch booking
    let query = supabase.from('vehicle_bookings').select('*');
    if (bookingId) {
      query = query.eq('id', bookingId);
    } else {
      query = query.eq('payment_order_id', razorpay_order_id);
    }

    const { data: booking, error: bookingErr } = await query.maybeSingle();

    if (bookingErr || !booking) {
      return NextResponse.json({ error: 'Not Found', message: 'Booking reservation not found' }, { status: 404 });
    }

    // SEC-01: Order-to-Booking Binding — assert razorpay_order_id matches booking.payment_order_id
    if (bookingId && booking.payment_order_id !== razorpay_order_id) {
      console.warn('[vehicle-verify-api] Order mismatch for booking:', {
        bookingId,
        expectedOrderId: booking.payment_order_id,
        receivedOrderId: razorpay_order_id,
      });
      return NextResponse.json(
        { error: 'Order does not match booking', code: 'ORDER_MISMATCH' },
        { status: 400 }
      );
    }

    // Ensure caller is either the renter, store owner, or admin
    if (booking.renter_id !== auth.user.id && booking.store_id !== auth.user.id && auth.role !== 'ADMIN' && auth.role !== 'SUPER_ADMIN') {
      return NextResponse.json({ error: 'Forbidden', message: 'Access denied for this booking' }, { status: 403 });
    }

    // 5. If booking awaiting payment, transition atomically to CONFIRMED
    let updatedBooking = { ...booking };
    if (booking.booking_status === 'AWAITING_PAYMENT') {
      const handoverOtp = booking.handover_otp || crypto.randomInt(100000, 1000000).toString();

      const { data: updated, error: updateErr } = await supabase
        .from('vehicle_bookings')
        .update({
          booking_status: 'CONFIRMED',
          payment_id: razorpay_payment_id,
          handover_otp: handoverOtp,
          updated_at: new Date().toISOString(),
        })
        .eq('id', booking.id)
        .eq('booking_status', 'AWAITING_PAYMENT')
        .select('*')
        .maybeSingle();

      if (updateErr) {
        console.error('[vehicle-verify-api] Failed to update booking:', updateErr);
        return NextResponse.json({ error: 'Database Error', message: 'Failed to confirm booking payment' }, { status: 500 });
      }

      if (updated) {
        updatedBooking = updated;

        // Idempotently enqueue / process outbox ledger event
        try {
          await processPaymentCapturedEvent(`manual_verify_${booking.id}`, {
            bookingId: booking.id,
            paymentOrderId: razorpay_order_id,
            payload: {
              payment: {
                entity: {
                  id: razorpay_payment_id,
                  order_id: razorpay_order_id,
                  amount: booking.gross_payment_paise,
                },
              },
            },
          });
        } catch (err: any) {
          console.warn('[vehicle-verify-api] Outbox event processing notice:', err?.message);
        }
      } else {
        // Concurrent request already transitioned the booking; re-read authoritative state
        const { data: currentBooking } = await supabase
          .from('vehicle_bookings')
          .select('*')
          .eq('id', booking.id)
          .maybeSingle();
        if (currentBooking) {
          updatedBooking = currentBooking;
        }
      }
    }

    const checkoutState = resolveCheckoutState(updatedBooking, {
      razorpay_payment_id,
      status: 'CAPTURED',
    });

    return NextResponse.json({
      success: true,
      bookingId: updatedBooking.id,
      status: updatedBooking.booking_status,
      checkoutState,
      handoverOtp: auth.user.id === updatedBooking.renter_id ? updatedBooking.handover_otp : undefined,
    });
  } catch (err: any) {
    console.error('[vehicle-verify-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Failed to verify payment' }, { status: 500 });
  }
}
