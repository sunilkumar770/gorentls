'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import { supabase } from '@/lib/supabase';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

function getApiUrl(): string {
  let url = process.env.API_URL || 
            process.env.NEXT_PUBLIC_API_URL || 
            (process.env.NODE_ENV === 'production' 
              ? 'https://gorentals-backend.onrender.com/api' 
              : 'http://localhost:8080/api');
  
  if (!url.endsWith('/api') && !url.endsWith('/api/')) {
    url = url.endsWith('/') ? `${url}api` : `${url}/api`;
  }

  if (process.env.NODE_ENV === 'production' && url.includes('localhost')) {
    throw new Error('FATAL: Production cannot route to localhost');
  }
  return url;
}

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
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
      return { error: 'Unauthorized' };
    }

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;
    if (!token) {
      return { error: 'No authentication token found' };
    }

    const API_URL = getApiUrl();

    // Fetch booking details to get listingId and dates
    const { data: booking, error: bookingErr } = await supabase
      .from('bookings')
      .select('id, renter_id, listing_id, start_date, end_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status')
      .eq('id', data.bookingId)
      .single();

    if (bookingErr || !booking) {
      return { error: 'Booking not found' };
    }

    // P0 Fix: Final overlap check at payment initiation
    const { data: conflicts, error: conflictsError } = await supabase
      .from('bookings')
      .select('id')
      .eq('listing_id', booking.listing_id)
      .neq('id', data.bookingId)
      .in('status', ['PENDING', 'CONFIRMED', 'IN_USE', 'ACTIVE'])
      .lt('start_date', booking.end_date)
      .gt('end_date', booking.start_date);

    if (conflictsError) {
      console.error('[payments] Overlap check failed:', conflictsError);
    } else if (conflicts && conflicts.length > 0) {
      return { error: 'These dates are no longer available. Someone else has completed a booking for this item.' };
    }

    let orderData;
    let fallbackToDirect = false;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000); // 3 seconds timeout

    try {
      const res = await fetch(`${API_URL}/payments/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId: data.bookingId,
          paymentKind: data.paymentKind,
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        const errText = await res.text();
        console.error('Spring Boot payments order creation failed:', errText);
        console.warn('[payments] Backend payments order creation returned non-ok status:', res.status, '. Activating direct Razorpay fallback.');
        fallbackToDirect = true;
      } else {
        orderData = await res.json();
      }
    } catch (fetchErr: any) {
      clearTimeout(timeoutId);
      console.error('[payments] Network error or timeout reaching backend payment server:', fetchErr);
      console.warn('[payments] Activating direct Razorpay fallback.');
      fallbackToDirect = true;
    }

    if (fallbackToDirect) {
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

      // Convert to paise
      const amountInPaise = Math.round(amountVal * 100);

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
          receipt: booking.id,
          notes: {
            booking_id: booking.id,
            payment_kind: data.paymentKind,
            direct_fallback: 'true'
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

      orderData = {
        id: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        receipt: rzpOrder.receipt,
        notes: rzpOrder.notes
      };
    }

    return {
      id: orderData.id,
      amount: orderData.amount,
      currency: orderData.currency,
      receipt: orderData.receipt,
      notes: orderData.notes,
    };
  } catch (err: any) {
    return { error: err.message || 'Payment order creation failed' };
  }
}

export async function confirmPaymentAction(data: ConfirmPaymentInput) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { error: 'Unauthorized' };
    }

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;
    if (!token) {
      return { error: 'No authentication token found' };
    }

    const API_URL = getApiUrl();
    let result;
    let fallbackToDirect = false;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000); // 3 seconds timeout

    try {
      const res = await fetch(`${API_URL}/payments/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId: data.bookingId,
          razorpayOrderId: data.razorpayOrderId,
          razorpayPaymentId: data.razorpayPaymentId,
          razorpaySignature: data.razorpaySignature,
          paymentKind: data.paymentKind,
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        const errText = await res.text();
        console.error('Spring Boot payments confirmation failed:', errText);
        console.warn('[payments] Backend payment confirmation returned non-ok status:', res.status, '. Activating direct payment confirmation.');
        fallbackToDirect = true;
      } else {
        result = await res.json();
      }
    } catch (fetchErr: any) {
      clearTimeout(timeoutId);
      console.error('[payments] Network error or timeout reaching backend confirmation server:', fetchErr);
      console.warn('[payments] Activating direct payment confirmation.');
      fallbackToDirect = true;
    }

    if (fallbackToDirect) {
      // 1. Verify signature
      const text = `${data.razorpayOrderId}|${data.razorpayPaymentId}`;
      const { keySecret } = getRazorpayKeys();
      const generatedSignature = crypto
        .createHmac('sha256', keySecret)
        .update(text)
        .digest('hex');

      if (generatedSignature !== data.razorpaySignature) {
        console.error('[payments] Signature verification failed. Generated:', generatedSignature, 'Expected:', data.razorpaySignature);
        return { error: 'Payment signature verification failed. Do not retry — contact support.' };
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
        revalidatePath(`/my-bookings`);
        revalidatePath(`/checkout/${data.bookingId}`);
        return { success: true, data: { status: 'ALREADY_APPLIED', bookingId: data.bookingId } };
      }

      // 3. Fetch booking
      const { data: booking, error: bookingErr } = await supabaseAdmin
        .from('bookings')
        .select('id, renter_id, listing_id, start_date, end_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status')
        .eq('id', data.bookingId)
        .single();

      if (bookingErr || !booking) {
        return { error: 'Booking not found' };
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
        payment_method: 'razorpay',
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

      // 6. Update booking state in Database
      const targetStatus = (booking.status === 'PENDING_PAYMENT') ? 'PENDING' : booking.status;
      const targetEscrow = (data.paymentKind === 'ADVANCE') ? 'ADVANCE_HELD' : 'FULL_HELD';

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

      result = {
        status: 'APPLIED',
        bookingId: data.bookingId,
        paymentKind: data.paymentKind,
        escrowStatus: targetEscrow
      };
    }

    revalidatePath(`/my-bookings`);
    revalidatePath(`/checkout/${data.bookingId}`);

    return { success: true, data: result };
  } catch (err: any) {
    return { error: err.message || 'Payment confirmation failed' };
  }
}
