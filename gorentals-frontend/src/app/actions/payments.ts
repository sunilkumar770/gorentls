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

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080/api';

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
    throw new Error(`Failed to create payment order: ${errText}`);
  }

  const orderData = await res.json();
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

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080/api';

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
    throw new Error(`Payment confirmation failed: ${errText}`);
  }

  const result = await res.json();

  revalidatePath(`/my-bookings`);
  revalidatePath(`/checkout/${data.bookingId}`);

  return result;
}

