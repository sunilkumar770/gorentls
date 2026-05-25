'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import { supabase } from '@/lib/supabase';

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
      .select('listing_id, start_date, end_date')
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
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Spring Boot payments order creation failed:', errText);
      return { error: `Failed to create payment order: ${errText}` };
    }

    const orderData = await res.json();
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
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('Spring Boot payments confirmation failed:', errText);
      return { error: `Payment confirmation failed: ${errText}` };
    }

    const result = await res.json();

    revalidatePath(`/my-bookings`);
    revalidatePath(`/checkout/${data.bookingId}`);

    return { success: true, data: result };
  } catch (err: any) {
    return { error: err.message || 'Payment confirmation failed' };
  }
}

