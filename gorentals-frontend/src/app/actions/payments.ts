'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

import { cookies } from 'next/headers';

const RAZORPAY_KEY_ID = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID!;
if (!RAZORPAY_KEY_ID) throw new Error('NEXT_PUBLIC_RAZORPAY_KEY_ID environment variable is not set');

const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET!;
if (!RAZORPAY_KEY_SECRET) throw new Error('RAZORPAY_KEY_SECRET environment variable is not set');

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

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseKey);
}

export async function createOrderAction(data: CreateOrderInput) {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const supabase = getSupabaseAdminClient();

  // Fetch the booking details
  const { data: booking, error: fetchError } = await supabase
    .from('bookings')
    .select('*, listings(*)')
    .eq('id', data.bookingId)
    .single();

  if (fetchError || !booking) {
    throw new Error(fetchError?.message || 'Booking not found');
  }

  // Security check: Only the renter can create orders for their booking
  if (booking.renter_id !== user.id && user.role !== 'ADMIN') {
    throw new Error('Forbidden: You are not the renter for this booking');
  }

  // Resolve amount to charge based on kind
  let amount = 0;
  if (data.paymentKind === 'ADVANCE') {
    amount = Number(booking.advance_amount || 0);
  } else if (data.paymentKind === 'FINAL') {
    amount = Number(booking.remaining_amount || 0);
  } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
    amount = Number(booking.security_deposit || 0);
  } else {
    throw new Error(`Invalid paymentKind: ${data.paymentKind}`);
  }

  if (amount <= 0) {
    throw new Error(`Payment amount for kind '${data.paymentKind}' is zero or unavailable`);
  }

  // Create Razorpay Order
  const authHeader = `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64')}`;
  
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify({
      amount: Math.round(amount * 100), // convert to paise
      currency: 'INR',
      receipt: booking.id,
      notes: {
        bookingId: booking.id,
        paymentKind: data.paymentKind,
        renterId: user.id,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error('Razorpay API failure:', errText);
    throw new Error('Failed to create Razorpay order');
  }

  const orderData = await res.json();

  // Update booking with Razorpay Order ID
  await supabase
    .from('bookings')
    .update({
      razorpay_order_id: orderData.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', booking.id);

  return {
    id: orderData.id,
    amount: orderData.amount,
    currency: orderData.currency,
    receipt: orderData.receipt,
    notes: orderData.notes,
  };
}

export async function confirmPaymentAction(data: ConfirmPaymentInput) {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // 1. Signature verification
  const text = `${data.razorpayOrderId}|${data.razorpayPaymentId}`;
  const generatedSignature = crypto
    .createHmac('sha256', RAZORPAY_KEY_SECRET)
    .update(text)
    .digest('hex');

  if (generatedSignature !== data.razorpaySignature) {
    throw new Error('Payment signature verification failed');
  }

  const supabase = getSupabaseAdminClient();

  // 2. Idempotency check
  const { data: existingPayment, error: searchError } = await supabase
    .from('payments')
    .select('id, status')
    .eq('razorpay_payment_id', data.razorpayPaymentId)
    .maybeSingle();

  if (existingPayment) {
    // Already processed
    const { data: b } = await supabase.from('bookings').select('escrow_status').eq('id', data.bookingId).single();
    return {
      status: 'ALREADY_APPLIED',
      bookingId: data.bookingId,
      escrowStatus: b?.escrow_status || 'PENDING',
    };
  }

  // Fetch the booking details
  const { data: booking, error: fetchError } = await supabase
    .from('bookings')
    .select('*')
    .eq('id', data.bookingId)
    .single();

  if (fetchError || !booking) {
    throw new Error(fetchError?.message || 'Booking not found');
  }

  // Resolve amount from booking (source of truth)
  let amount = 0;
  if (data.paymentKind === 'ADVANCE') {
    amount = Number(booking.advance_amount || 0);
  } else if (data.paymentKind === 'FINAL') {
    amount = Number(booking.remaining_amount || 0);
  } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
    amount = Number(booking.security_deposit || 0);
  }

  // 3. Update booking/escrow status
  let escrowStatus = booking.escrow_status || 'PENDING';
  let paymentStatus = booking.payment_status || 'PENDING';
  let status = booking.status;
  let bookingStatus = booking.booking_status;

  if (data.paymentKind === 'ADVANCE') {
    escrowStatus = 'ADVANCE_HELD';
    paymentStatus = 'PARTIALLY_PAID';
    status = 'CONFIRMED';
    bookingStatus = 'CONFIRMED';
  } else if (data.paymentKind === 'FINAL') {
    escrowStatus = 'FULL_HELD';
    paymentStatus = 'PAID';
    status = 'IN_USE';
    bookingStatus = 'IN_USE';
  }

  // 4. Atomic Database Execution via RPC
  const { data: rpcData, error: rpcError } = await supabase.rpc('confirm_payment_and_booking', {
    p_booking_id: data.bookingId,
    p_payment_id: data.razorpayPaymentId,
    p_razorpay_order_id: data.razorpayOrderId,
    p_amount: amount,
    p_payment_kind: data.paymentKind,
    p_escrow_status: escrowStatus,
    p_payment_status: paymentStatus,
    p_status: status,
    p_booking_status: bookingStatus
  });

  if (rpcError || !rpcData?.success) {
    console.error('Payment confirmation failed:', rpcError || rpcData?.error);
    throw new Error(`Payment confirmation failed: ${rpcError?.message || rpcData?.error || 'Unknown Error'}`);
  }

  // 5. Create user notifications
  await supabase
    .from('notifications')
    .insert([
      {
        user_id: booking.renter_id,
        title: 'Payment Confirmed',
        message: `Your payment of ₹${amount} for booking #${data.bookingId.substring(0, 8)} has been captured.`,
        type: 'PAYMENT',
        is_read: false,
        created_at: new Date().toISOString(),
      },
      {
        user_id: booking.owner_id,
        title: 'Booking Payment Received',
        message: `A payment of ₹${amount} has been secured in escrow for listing booking #${data.bookingId.substring(0, 8)}.`,
        type: 'PAYMENT',
        is_read: false,
        created_at: new Date().toISOString(),
      }
    ]);

  revalidatePath(`/my-bookings`);
  revalidatePath(`/checkout/${data.bookingId}`);

  return {
    status: 'APPLIED',
    bookingId: data.bookingId,
    paymentKind: data.paymentKind,
    escrowStatus,
  };
}
