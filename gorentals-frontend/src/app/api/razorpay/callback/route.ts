// src/app/api/razorpay/callback/route.ts
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { getRazorpayKeys } from '@/lib/razorpay';
import Razorpay from 'razorpay';

export async function POST(req: NextRequest) {
  try {
    const body = await req.formData();
    const razorpay_order_id = body.get('razorpay_order_id') as string;
    const razorpay_payment_id = body.get('razorpay_payment_id') as string;
    const razorpay_signature = body.get('razorpay_signature') as string;

    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.gorentls.com';

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      console.warn('[razorpay-callback] Missing fields in callback body');
      return NextResponse.redirect(`${baseUrl}/payment/failed?reason=missing_parameters`, 303);
    }

    const { keyId, keySecret } = getRazorpayKeys();

    // 1. Verify HMAC Signature
    const generated_signature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const sigBuffer = Buffer.from(razorpay_signature, 'hex');
    const expectedBuffer = Buffer.from(generated_signature, 'hex');

    if (sigBuffer.length !== expectedBuffer.length || 
        !crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
      console.error('[razorpay-callback] Signature verification failed');
      return NextResponse.redirect(`${baseUrl}/payment/failed?reason=signature_mismatch`, 303);
    }

    const supabase = getSupabaseAdminClient();

    // 2. Fetch the Booking matching the order ID
    const { data: booking, error: bookingErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(*)')
      .eq('razorpay_order_id', razorpay_order_id)
      .maybeSingle();

    if (bookingErr || !booking) {
      console.error('[razorpay-callback] Booking not found for order:', razorpay_order_id);
      return NextResponse.redirect(`${baseUrl}/payment/failed?reason=booking_not_found`, 303);
    }

    // If the booking is already transitioned past PENDING_PAYMENT, route strictly by terminal/confirmed state
    if (booking.status !== 'PENDING_PAYMENT') {
      console.info(`[razorpay-callback] Booking ${booking.id} already in status ${booking.status}, redirecting.`);
      if (['CONFIRMED', 'IN_USE', 'COMPLETED', 'PENDING', 'PENDING_OWNER_REVIEW'].includes(booking.status)) {
        return NextResponse.redirect(`${baseUrl}/payment/success?bookingId=${booking.id}`, 303);
      }
      const failReason = booking.status === 'CANCELLED' ? 'booking_cancelled' : 'payment_failed';
      return NextResponse.redirect(`${baseUrl}/payment/failed?bookingId=${booking.id}&reason=${failReason}`, 303);
    }

    // Atomic deduplication via processed_events table keyed on razorpay_payment_id (BUG-05)
    const { error: processedEventErr } = await supabase
      .from('processed_events')
      .insert({
        razorpay_payment_id: razorpay_payment_id,
        booking_id: booking.id,
        source: 'callback'
      });

    if (processedEventErr) {
      if (processedEventErr.code === '23505') {
        console.info(`[razorpay-callback] Payment ${razorpay_payment_id} already processed (deduped via processed_events), redirecting.`);
        return NextResponse.redirect(`${baseUrl}/payment/success?bookingId=${booking.id}`, 303);
      }
      console.warn('[razorpay-callback] processed_events insert warning:', processedEventErr.message);
    }

    // Check if this specific payment ID has already been recorded to prevent duplicate processing
    const { data: existingPayment } = await supabase
      .from('payments')
      .select('id')
      .eq('razorpay_payment_id', razorpay_payment_id)
      .maybeSingle();

    if (existingPayment) {
      console.info(`[razorpay-callback] Payment ${razorpay_payment_id} already recorded, skipping duplicate confirm.`);
      return NextResponse.redirect(`${baseUrl}/payment/success?bookingId=${booking.id}`, 303);
    }

    // 3. Fetch payment from Razorpay to verify captured status and authoritative amount
    const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const rzpPayment = await rzp.payments.fetch(razorpay_payment_id);
    const paidPaise = Number(rzpPayment.amount);
    const expectedAmountPaise = Number(
      booking.advance_amount_paise ??
        Math.round(Number(booking.advance_amount || booking.total_amount || 0) * 100)
    );

    if (rzpPayment.status !== 'captured') {
      console.warn(`[razorpay-callback] Payment ${razorpay_payment_id} not captured (status=${rzpPayment.status})`);
      await supabase.from('processed_events').delete().eq('razorpay_payment_id', razorpay_payment_id);
      return NextResponse.redirect(`${baseUrl}/payment/failed?bookingId=${booking.id}&reason=payment_not_captured`, 303);
    }

    if (expectedAmountPaise > 0 && (!Number.isFinite(paidPaise) || paidPaise < expectedAmountPaise)) {
      console.error(`[razorpay-callback] Underpayment detected for ${booking.id}: paid=${paidPaise}, expected=${expectedAmountPaise}`);
      await supabase.from('processed_events').delete().eq('razorpay_payment_id', razorpay_payment_id);
      return NextResponse.redirect(`${baseUrl}/payment/failed?bookingId=${booking.id}&reason=amount_mismatch`, 303);
    }

    const paymentAmount = paidPaise / 100; // convert paise to INR

    // Determine splits and target statuses
    let bookingStatus = 'PENDING';
    let paymentStatus = 'PARTIALLY_PAID';
    let escrowStatus = 'ADVANCE_HELD';

    const listingRecord = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    const ownerId = listingRecord?.owner_id;

    let autoApprove = false;
    if (ownerId) {
      const { data: ownerSettings } = await supabase
        .from('user_settings')
        .select('auto_approve_bookings')
        .eq('user_id', ownerId)
        .maybeSingle();
      autoApprove = ownerSettings ? ownerSettings.auto_approve_bookings : false;
    }

    const remainingAmount = Number(booking.remaining_amount || 0);
    if (remainingAmount <= 0) {
      bookingStatus = autoApprove ? 'CONFIRMED' : 'PENDING';
      paymentStatus = 'PAID';
      escrowStatus = 'FULL_HELD';
    } else {
      bookingStatus = autoApprove ? 'CONFIRMED' : 'PENDING';
      paymentStatus = 'PARTIALLY_PAID';
      escrowStatus = 'ADVANCE_HELD';
    }

    // Call stored procedure to confirm payment and booking
    const { data: rpcResult, error: rpcError } = await supabase.rpc('confirm_payment_and_booking', {
      p_booking_id: booking.id,
      p_payment_id: razorpay_payment_id,
      p_razorpay_order_id: razorpay_order_id,
      p_amount: paymentAmount,
      p_payment_kind: 'ADVANCE',
      p_escrow_status: escrowStatus,
      p_payment_status: paymentStatus,
      p_status: bookingStatus,
      p_booking_status: bookingStatus
    });

    if (rpcError || (rpcResult && !rpcResult.success)) {
      console.error('[razorpay-callback] confirm_payment_and_booking RPC failed:', rpcError || rpcResult);
      await supabase.from('processed_events').delete().eq('razorpay_payment_id', razorpay_payment_id);
      return NextResponse.redirect(
        `${baseUrl}/payment/failed?bookingId=${encodeURIComponent(booking.id)}&reason=db_error`,
        303
      );
    }

    console.info(`[razorpay-callback] Booking ${booking.id} processed successfully via 3DS callback`);

    // Insert authoritative notifications for owner and renter
    try {
      const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
      const listingTitle = listingObj?.title || 'Rental Vehicle';
      const ownerId = listingObj?.owner_id;
      const formattedAmount = Number(paymentAmount).toLocaleString('en-IN');

      const notifs: any[] = [];
      if (ownerId) {
        const ownerMsg = bookingStatus === 'PENDING'
          ? `Advance payment of ₹${formattedAmount} received for "${listingTitle}". Action required: Please accept or decline within 24 hours.`
          : `Booking confirmed for "${listingTitle}". Prepare item for handover.`;
        notifs.push({
          user_id: ownerId,
          title: bookingStatus === 'PENDING' ? 'GoRentls: Booking Request Received — Action Required' : 'GoRentls: Booking Confirmed',
          message: ownerMsg,
          type: 'BOOKING',
          is_read: false,
          created_at: new Date().toISOString()
        });
      }

      if (booking.renter_id) {
        const renterMsg = bookingStatus === 'PENDING'
          ? `Your advance payment of ₹${formattedAmount} for "${listingTitle}" has been received. Awaiting owner review.`
          : `Your booking for "${listingTitle}" is confirmed!`;
        notifs.push({
          user_id: booking.renter_id,
          title: bookingStatus === 'PENDING' ? 'GoRentls: Booking Request Sent' : 'GoRentls: Booking Confirmed',
          message: renterMsg,
          type: 'BOOKING',
          is_read: false,
          created_at: new Date().toISOString()
        });
      }

      if (notifs.length > 0) {
        await supabase.from('notifications').insert(notifs);
      }
    } catch (notifErr: any) {
      console.warn('[razorpay-callback] Failed to insert booking notifications:', notifErr?.message || notifErr);
    }

    return NextResponse.redirect(`${baseUrl}/payment/success?bookingId=${booking.id}`, 303);

  } catch (err) {
    console.error('[razorpay-callback] Unexpected callback error:', err);
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.gorentls.com';
    return NextResponse.redirect(`${baseUrl}/payment/failed?reason=server_error`, 303);
  }
}
