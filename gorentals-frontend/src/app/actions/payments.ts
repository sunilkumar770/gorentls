'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import { getSupabaseAdminClient } from '@/lib/supabase';
import crypto from 'crypto';
import { ComplianceGateService } from '@/services/compliance';
import Razorpay from 'razorpay';
import { cancelBookingAction } from './bookings';

import { getRazorpayKeys } from '@/lib/razorpay';

export interface CreateOrderInput {
  bookingId: string;
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT';
  advancePct?: number;
}

export interface ConfirmPaymentInput {
  bookingId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT';
}

export async function createOrderAction(data: CreateOrderInput) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      const cookieStore = await cookies();
      const token = cookieStore.get('gorentals_token')?.value;
      if (token) {
        return { error: 'SESSION_EXPIRED', status: 401 };
      }
      return { error: 'UNAUTHORIZED', status: 401 };
    }

    // ── GATING RULE ──
    const mode = await ComplianceGateService.getActiveMode();
    if (mode === 'production_locked') {
      return { 
        error: 'COMPLIANCE_GATE_LOCKED', 
        message: 'Production checkout is blocked. Compliance registration, settlement approval, or KYC gates are pending.' 
      };
    }

    const supabase = getSupabaseAdminClient();
    const { data: booking, error: bookingError } = await supabase
      .from('bookings')
      .select('*, listing:listings(*)')
      .eq('id', data.bookingId)
      .maybeSingle();

    if (bookingError || !booking) {
      return { error: 'Booking not found' };
    }

    // IDOR Protection: Only the booking's renter or an administrator can initiate payment orders
    if (booking.renter_id !== user.id && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to create a payment order for this booking.' };
    }

    // Reservation Hold Validation
    if (booking.status !== 'PENDING_PAYMENT') {
      return {
        error: 'INVALID_STATUS',
        code: 'INVALID_STATUS',
        message: `Cannot initiate payment for booking with status ${booking.status}`
      };
    }

    if (booking.lock_expires_at && new Date(booking.lock_expires_at).getTime() <= Date.now()) {
      return {
        error: 'HOLD_EXPIRED',
        code: 'HOLD_EXPIRED',
        message: 'The reservation hold for this vehicle has expired. Please select dates again to re-lock inventory.'
      };
    }

    // Resolve amount to charge in paise with dual paise/rupee support
    let amountPaise = 0;
    if (data.paymentKind === 'ADVANCE') {
      if (data.advancePct && data.advancePct >= 0.99) {
        // Full 100% payment selected: charge full trip total + deposit
        const tripPaise = Number(booking.total_trip_paise ?? 0);
        const depPaise = Number(booking.deposit_paise ?? 0);
        if (tripPaise > 0) {
          amountPaise = tripPaise + depPaise;
        } else {
          amountPaise = Math.round(Number(booking.total_amount || 0) * 100);
        }
      } else if (booking.advance_amount_paise != null) {
        amountPaise = Number(booking.advance_amount_paise);
      } else {
        amountPaise = Math.round(Number(booking.advance_amount || 0) * 100);
      }
    } else if (data.paymentKind === 'FINAL') {
      if (booking.balance_handover_paise != null) {
        amountPaise = Number(booking.balance_handover_paise);
      } else {
        amountPaise = Math.round(Number(booking.remaining_amount || 0) * 100);
      }
    } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
      if (booking.deposit_paise != null) {
        amountPaise = Number(booking.deposit_paise);
      } else {
        amountPaise = Math.round(Number(booking.security_deposit || 0) * 100);
      }
    }

    if (amountPaise <= 0) {
      return { error: `Invalid payment amount of ₹${amountPaise / 100} for kind ${data.paymentKind}` };
    }

    // Create Razorpay Order
    const { keyId, keySecret } = getRazorpayKeys();
    const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });
    
    const order = (await rzp.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: data.bookingId,
      payment_capture: true,
      notes: {
        booking_id: data.bookingId,
        payment_kind: data.paymentKind
      }
    } as any)) as any;

    // Save order ID to booking
    const { error: updateError } = await supabase
      .from('bookings')
      .update({ razorpay_order_id: order.id })
      .eq('id', data.bookingId);

    if (updateError) {
      console.error('[createOrderAction] Failed to update razorpay_order_id:', updateError);
      return { error: 'Failed to record payment order ID' };
    }

    return {
      id: order.id,
      amount: order.amount,
      currency: order.currency,
      receipt: order.receipt,
      notes: order.notes
    };
  } catch (err) {
    console.error('[createOrderAction] Unexpected error:', err);
    const errMsg = err instanceof Error ? err.message : 'Payment order creation failed';
    return { error: 'ERROR', message: errMsg };
  }
}

export async function confirmPaymentAction(data: ConfirmPaymentInput) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      const cookieStore = await cookies();
      const token = cookieStore.get('gorentals_token')?.value;
      if (token) {
        console.warn('[confirmPaymentAction] Expired session JWT detected in cookie.');
        return { error: 'SESSION_EXPIRED', status: 401 };
      }
      return { error: 'UNAUTHORIZED', status: 401 };
    }

    const mode = await ComplianceGateService.getActiveMode();
    if (mode === 'production_locked') {
      return { error: 'COMPLIANCE_GATE_LOCKED', message: 'Payments are currently locked.' };
    }

    // A. Verify cryptographic signature
    const { keyId, keySecret } = getRazorpayKeys();
    const generated_signature = crypto
      .createHmac('sha256', keySecret)
      .update(data.razorpayOrderId + "|" + data.razorpayPaymentId)
      .digest('hex');

    const expectedBuf = Buffer.from(generated_signature, 'utf8');
    const actualBuf = Buffer.from(data.razorpaySignature || '', 'utf8');

    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      return { error: 'Payment signature verification failed. Tampering suspected.' };
    }

    // B. Fetch captured payment from Razorpay API to ensure amount is correct
    const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const rzpPayment = await rzp.payments.fetch(data.razorpayPaymentId);
    
    if (rzpPayment.status !== 'captured' && rzpPayment.status !== 'authorized') {
      return { error: `Razorpay payment status is ${rzpPayment.status}. It must be captured.` };
    }

    const paymentAmount = Number(rzpPayment.amount) / 100; // convert paise to INR

    const supabase = getSupabaseAdminClient();
    const { data: booking, error: bookingError } = await supabase
      .from('bookings')
      .select('*, listing:listings(*)')
      .eq('id', data.bookingId)
      .maybeSingle();

    if (bookingError || !booking) {
      return { error: 'Booking not found' };
    }

    // ── Gating Check: Ensure authenticated user matches the booking's renter ──
    if (booking.renter_id !== user.id) {
      console.warn(`[confirmPaymentAction] Security violation: User ${user.id} attempted to confirm booking ${booking.id} belonging to renter ${booking.renter_id}`);
      return { error: 'Forbidden: You are not the renter for this booking.' };
    }

    // ── Gating Check: Verify Razorpay order ID matches the booking's payment order (VULN-08) ──
    if (!booking.razorpay_order_id || booking.razorpay_order_id !== data.razorpayOrderId) {
      console.error(`[confirmPaymentAction] Payment order substitution detected: booking order ${booking.razorpay_order_id} !== provided ${data.razorpayOrderId}`);
      throw new Error(`Payment order substitution detected: order ID ${data.razorpayOrderId} does not match booking payment order ${booking.razorpay_order_id}`);
    }

    // ── Atomic Deduplication: Record idempotency into processed_events table (VULN-08 & BUG-05) ──
    const { error: processedEventErr } = await supabase
      .from('processed_events')
      .insert({
        razorpay_payment_id: data.razorpayPaymentId,
        booking_id: data.bookingId,
        source: 'callback',
      });

    if (processedEventErr) {
      if (processedEventErr.code === '23505') {
        console.info(`[confirmPaymentAction] Payment ${data.razorpayPaymentId} already processed (deduped via processed_events).`);
        return { success: true, message: 'Payment already processed' };
      }
      console.warn('[confirmPaymentAction] processed_events insert warning:', processedEventErr.message);
    }

    // C. Determine booking status transitions based on payment kind
    let bookingStatus = 'PENDING';
    let paymentStatus = 'PARTIALLY_PAID';
    let escrowStatus = 'ADVANCE_HELD';

    // Check owner settings for auto_approve_bookings
    const { data: ownerSettings } = await supabase
      .from('user_settings')
      .select('auto_approve_bookings')
      .eq('user_id', booking.listing.owner_id)
      .maybeSingle();

    const autoApprove = ownerSettings ? ownerSettings.auto_approve_bookings : false;

    if (data.paymentKind === 'ADVANCE') {
      // If remaining amount is 0 or payment covers the full invoice amount, then booking is paid in full
      const remainingAmount = booking.balance_handover_paise != null
        ? Number(booking.balance_handover_paise) / 100
        : Number(booking.remaining_amount || 0);
      const totalInvoicePaise = Number(booking.total_trip_paise ?? 0) > 0
        ? Number(booking.total_trip_paise) + Number(booking.deposit_paise ?? 0)
        : Math.round(Number(booking.total_amount || 0) * 100);
      const isPaidInFull = remainingAmount <= 0 || (totalInvoicePaise > 0 && (paymentAmount * 100) >= (totalInvoicePaise - 100));

      bookingStatus = autoApprove ? 'CONFIRMED' : 'PENDING';
      if (isPaidInFull) {
        paymentStatus = 'PAID';
        escrowStatus = 'FULL_HELD';
      } else {
        paymentStatus = 'PARTIALLY_PAID';
        escrowStatus = 'ADVANCE_HELD';
      }
    } else if (data.paymentKind === 'FINAL' || data.paymentKind === 'SECURITY_DEPOSIT') {
      bookingStatus = 'IN_USE';
      paymentStatus = 'PAID';
      escrowStatus = 'FULL_HELD';
    }

    // D. Call atomic stored procedure
    const { data: rpcResult, error: rpcError } = await supabase.rpc('confirm_payment_and_booking', {
      p_booking_id: data.bookingId,
      p_payment_id: data.razorpayPaymentId,
      p_razorpay_order_id: data.razorpayOrderId,
      p_amount: paymentAmount,
      p_payment_kind: data.paymentKind,
      p_escrow_status: escrowStatus,
      p_payment_status: paymentStatus,
      p_status: bookingStatus,
      p_booking_status: bookingStatus
    });

    if (rpcError || (rpcResult && !rpcResult.success)) {
      console.error('[confirmPaymentAction] RPC execution failed:', rpcError || rpcResult);
      return { error: rpcError?.message || rpcResult?.error || 'Failed to apply payment confirmation' };
    }

    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${data.bookingId}`);

    // Notify both renter and owner on payment confirmation
    try {
      const notifClient = getSupabaseAdminClient();
      const kindLabel = data.paymentKind === 'FINAL' 
        ? 'final' 
        : data.paymentKind === 'SECURITY_DEPOSIT' 
          ? 'security deposit' 
          : 'advance';

      const listingTitle = booking.listing?.title || 'rental vehicle';
      const formattedAmount = paymentAmount.toLocaleString('en-IN');
      const bookingShortId = data.bookingId.slice(0, 8);

      const renterMsg = data.paymentKind === 'ADVANCE'
        ? (autoApprove
            ? `Your advance payment of ₹${formattedAmount} for booking #${bookingShortId} was received and your booking is confirmed.`
            : `Your advance payment of ₹${formattedAmount} for booking #${bookingShortId} was received. Awaiting owner approval.`)
        : `Your ${kindLabel} payment of ₹${formattedAmount} for booking #${bookingShortId} was received.`;

      const ownerMsg = data.paymentKind === 'ADVANCE'
        ? (autoApprove
            ? `Advance payment of ₹${formattedAmount} received for "${listingTitle}". Booking was auto-confirmed.`
            : `Advance payment of ₹${formattedAmount} received for "${listingTitle}". Please accept or decline within 24 hours.`)
        : `${kindLabel.charAt(0).toUpperCase() + kindLabel.slice(1)} payment of ₹${formattedAmount} received for "${listingTitle}".`;

      await notifClient.from('notifications').insert([
        {
          user_id: user.id,
          title: 'Payment Confirmed',
          message: renterMsg,
          type: 'PAYMENT',
          is_read: false,
        },
        {
          user_id: booking.listing.owner_id,
          title: autoApprove ? 'Booking Auto-Confirmed' : 'Payment Received — Action Required',
          message: ownerMsg,
          type: 'BOOKING',
          is_read: false,
        },
      ]);
    } catch (notifErr) {
      // Non-blocking: payment was confirmed successfully, notification is best-effort
      console.warn('[confirmPaymentAction] Notification insert failed:', notifErr);
    }

    return { success: true, data: rpcResult };
  } catch (err) {
    if (err instanceof Error && err.message.includes('Payment order substitution detected')) {
      throw err;
    }
    console.error('[confirmPaymentAction] Unexpected error:', err);
    const errMsg = err instanceof Error ? err.message : 'Payment confirmation failed';
    return { error: errMsg };
  }
}

export async function initiateRefundAction(bookingId: string, cancelledBy: 'OWNER' | 'CUSTOMER' | 'SYSTEM') {
  // cancellation and refund calculations are handled by the transition_booking_status SP
  return cancelBookingAction(bookingId);
}
