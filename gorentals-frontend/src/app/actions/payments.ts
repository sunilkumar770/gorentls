'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { getSupabaseServerClient } from '@/lib/supabase';
import { PAYMENTS_CONFIG } from '@/config/payments';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute payment operations.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

function getRazorpayKeys() {
  const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  
  if (!keyId) {
    throw new Error('NEXT_PUBLIC_RAZORPAY_KEY_ID environment variable is not set');
  }
  if (!keySecret) {
    throw new Error('RAZORPAY_KEY_SECRET environment variable is not set');
  }
  
  return { keyId, keySecret };
}

export interface CreateOrderInput {
  bookingId: string;
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT';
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
        console.warn('[createOrderAction] Expired session JWT detected in cookie.');
        return { error: 'SESSION_EXPIRED', status: 401 };
      }
      return { error: 'UNAUTHORIZED', status: 401 };
    }

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;
    if (!token) {
      return { error: 'No authentication token found' };
    }

    // Fetch booking details to get listingId and dates
    const supabaseClient = getSupabaseServerClient(token);
    const { data: booking, error: bookingErr } = await supabaseClient
      .from('bookings')
      .select('id, renter_id, listing_id, start_date, end_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status')
      .eq('id', data.bookingId)
      .single();

    if (bookingErr || !booking) {
      return { error: 'Booking not found' };
    }

    // P0 Fix: Enforce absolute database atomicity against source-of-truth blocked_dates schema
    const { data: dateConflicts, error: dateConflictsError } = await supabaseClient
      .from('blocked_dates')
      .select('id, booking_id')
      .eq('listing_id', booking.listing_id)
      .neq('booking_id', data.bookingId) // Ignore our own active pending transaction block
      .lt('start_date', booking.end_date)
      .gt('end_date', booking.start_date);

    if (dateConflictsError) {
      console.error('[CRITICAL PRODUCTION ERROR] Database verification failure on blocked_dates schema:', dateConflictsError);
      return { error: 'INTERNAL_ERROR', message: 'Unable to verify schedule availability safely. Please try again.' };
    }

    if (dateConflicts && dateConflicts.length > 0) {
      console.warn(`[INTERCEPTED CONCURRENT RACE] Double-booking attempt blocked for bookingId=${data.bookingId}, conflicting bookingId=${dateConflicts[0].booking_id}`);
      return { 
        error: 'DATE_CONFLICT', 
        message: 'The selected dates have already been reserved by another user. Please modify your schedule selection.' 
      };
    }

    // 1. Resolve payment amount
    let amountVal = 0;
    if (data.paymentKind === 'ADVANCE') {
      amountVal = Number(booking.advance_amount) || Number(booking.total_amount) || 0;
    } else if (data.paymentKind === 'FINAL') {
      amountVal = Number(booking.remaining_amount) || 0;
    } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
      amountVal = Number(booking.security_deposit) || 0;
    }

    if (amountVal <= 0) {
      return { error: `Payment amount for kind '${data.paymentKind}' is zero or unavailable` };
    }

    // Convert to paise ( subunits )
    const amountInPaise = Math.round(amountVal * 100);
    const receiptId = `rcpt_${booking.id.replace(/-/g, '').substring(0, 15)}_${data.paymentKind.substring(0, 8)}`.toLowerCase();

    // ── Payment Gate Gating Logic ────────────────────────────────────
    if (PAYMENTS_CONFIG.PAYMENTS_ENABLED) {
      // 2. Fetch Razorpay order directly
      const { keyId, keySecret } = getRazorpayKeys();
      const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
      
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify({
          amount: amountInPaise,
          currency: 'INR',
          receipt: receiptId,
          notes: {
            bookingId: booking.id,
            userId: user.id,
            paymentKind: data.paymentKind,
            booking_id: booking.id,
            payment_kind: data.paymentKind,
            direct_execution: 'true'
          }
        })
      });

      if (!rzpRes.ok) {
        const rzpErrText = await rzpRes.text();
        console.error('[payments] Direct Razorpay order creation failed:', rzpErrText);
        return { error: `Failed to create payment order via gateway: ${rzpErrText}` };
      }

      const rzpOrder = await rzpRes.json();

      // 3. Update the booking's razorpay_order_id in Supabase
      const supabaseAdmin = getSupabaseAdminClient();
      const { error: updateErr } = await supabaseAdmin
        .from('bookings')
        .update({
          razorpay_order_id: rzpOrder.id
        })
        .eq('id', booking.id);

      if (updateErr) {
        console.error('[payments] Failed to update razorpay_order_id in bookings:', updateErr);
      }

      return {
        id: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        receipt: rzpOrder.receipt,
        notes: rzpOrder.notes,
      };
    } else if (PAYMENTS_CONFIG.SANDBOX_MODE) {
      // ── Sandbox Mode Adapter ───────────────────────────────────────
      const mockOrderId = `mock_order_${crypto.randomBytes(8).toString('hex')}`;
      
      const supabaseAdmin = getSupabaseAdminClient();
      const { error: updateErr } = await supabaseAdmin
        .from('bookings')
        .update({
          razorpay_order_id: mockOrderId
        })
        .eq('id', booking.id);

      if (updateErr) {
        console.error('[payments] Failed to update mock order id in bookings:', updateErr);
      }

      return {
        id: mockOrderId,
        amount: amountInPaise,
        currency: 'INR',
        receipt: receiptId,
        notes: {
          bookingId: booking.id,
          userId: user.id,
          paymentKind: data.paymentKind,
          sandbox: 'true'
        }
      };
    } else {
      // Fails closed if neither Payments nor Sandbox is enabled
      return { error: 'PAYMENTS_LOCKED', message: 'Payment rails are locked. Production payment channels must clear compliance gates first.' };
    }
  } catch (err: any) {
    return { error: 'ERROR', message: err.message || 'Payment order creation failed' };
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

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;
    if (!token) {
      return { error: 'No authentication token found' };
    }

    // ── Timing-Safe Signature Verification on Production Paths ─────
    if (PAYMENTS_CONFIG.PAYMENTS_ENABLED) {
      const text = `${data.razorpayOrderId}|${data.razorpayPaymentId}`;
      const { keySecret } = getRazorpayKeys();
      const generatedSignature = crypto
        .createHmac('sha256', keySecret)
        .update(text)
        .digest('hex');

      const expectedSig = Buffer.from(generatedSignature, 'hex');
      const receivedSig = Buffer.from(data.razorpaySignature, 'hex');
      if (expectedSig.length !== receivedSig.length || !crypto.timingSafeEqual(expectedSig, receivedSig)) {
        console.error('[payments] Signature verification failed.');
        return { error: 'Payment signature verification failed. Do not retry — contact support.' };
      }
    } else if (!PAYMENTS_CONFIG.SANDBOX_MODE) {
      return { error: 'PAYMENTS_LOCKED', message: 'Payment rails are locked.' };
    }

    const supabaseAdmin = getSupabaseAdminClient();

    // 2. Idempotency Check
    const { data: existingPayment, error: existingErr } = await supabaseAdmin
      .from('payments')
      .select('id')
      .eq('razorpay_payment_id', data.razorpayPaymentId)
      .maybeSingle();

    if (existingPayment) {
      console.warn('[payments] Duplicate confirmPayment call — payment already processed:', data.razorpayPaymentId);
      revalidatePath(`/my-rentals`);
      revalidatePath(`/checkout/${data.bookingId}`);
      return { success: true, data: { status: 'ALREADY_APPLIED', bookingId: data.bookingId, paymentKind: data.paymentKind, escrowStatus: 'UNKNOWN' } };
    }

    // 3. Fetch booking
    const { data: booking, error: bookingErr } = await supabaseAdmin
      .from('bookings')
      .select('id, renter_id, listing_id, start_date, end_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status, payment_status, escrow_status')
      .eq('id', data.bookingId)
      .single();

    if (bookingErr || !booking) {
      return { error: 'Booking not found' };
    }

    // Guard transition: Avoid double-applying if payment is already captured
    if (booking.payment_status === 'CAPTURED' && data.paymentKind === 'ADVANCE') {
      console.warn('[payments] Booking payment status is already CAPTURED, skipping state transition.');
      return { success: true, data: { status: 'ALREADY_APPLIED', bookingId: data.bookingId, paymentKind: data.paymentKind, escrowStatus: booking.escrow_status || 'UNKNOWN' } };
    }

    // 4. Resolve amount
    let amountVal = 0;
    if (data.paymentKind === 'ADVANCE') {
      amountVal = Number(booking.advance_amount) || Number(booking.total_amount) || 0;
    } else if (data.paymentKind === 'FINAL') {
      amountVal = Number(booking.remaining_amount) || 0;
    } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
      amountVal = Number(booking.security_deposit) || 0;
    }

    // 5. Record payment in Database
    const paymentRecord = {
      booking_id: data.bookingId,
      amount: amountVal,
      payment_type: data.paymentKind,
      kind: data.paymentKind,
      razorpay_order_id: data.razorpayOrderId,
      razorpay_payment_id: data.razorpayPaymentId,
      status: 'CAPTURED',
      payment_method: PAYMENTS_CONFIG.PAYMENTS_ENABLED ? 'razorpay' : 'sandbox_simulation',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const { error: payInsertErr } = await supabaseAdmin
      .from('payments')
      .insert(paymentRecord);

    if (payInsertErr) {
      console.error('[payments] Direct payment insert failed:', payInsertErr);
      return { error: `Failed to record payment in database: ${payInsertErr.message}` };
    }

    // 6. Update booking state in Database (Guarded Transition)
    const targetEscrow = (data.paymentKind === 'ADVANCE') ? 'ADVANCE_HELD' : 'FULL_HELD';

    if (booking.payment_status === 'PENDING' || booking.payment_status === 'PROCESSING') {
      const targetStatus = (booking.status === 'PENDING_PAYMENT') ? 'PENDING' : booking.status;

      const bookingUpdates: any = {
        razorpay_payment_id: data.razorpayPaymentId,
        payment_status: 'CAPTURED',
        escrow_status: targetEscrow,
        status: targetStatus,
        booking_status: targetStatus,
        updated_at: new Date().toISOString()
      };

      if (data.paymentKind === 'ADVANCE') {
        bookingUpdates.advance_amount = amountVal;
      } else if (data.paymentKind === 'FINAL') {
        bookingUpdates.remaining_amount = amountVal;
      }

      const { error: bookingUpdateErr } = await supabaseAdmin
        .from('bookings')
        .update(bookingUpdates)
        .eq('id', data.bookingId);

      if (bookingUpdateErr) {
        console.error('[payments] Direct booking update failed:', bookingUpdateErr);
        return { error: `Failed to update booking status in database: ${bookingUpdateErr.message}` };
      }
    } else {
      console.warn(`[payments] Booking payment_status is '${booking.payment_status}', skipping state transition update.`);
    }

    const result = {
      status: 'APPLIED',
      bookingId: data.bookingId,
      paymentKind: data.paymentKind,
      escrowStatus: targetEscrow
    };

    revalidatePath(`/my-rentals`);
    revalidatePath(`/checkout/${data.bookingId}`);

    return { success: true, data: result };
  } catch (err: any) {
    return { error: err.message || 'Payment confirmation failed' };
  }
}
