'use server';

import { getCurrentUser } from '@/lib/auth';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { revalidatePath } from 'next/cache';

const RAZORPAY_KEY_ID = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || 'rzp_test_SeZg5VpXOL9ZOX';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'pjMGDypSnDKbdfoBbgPDnbvf';

export interface CreateSubscriptionInput {
  planType: 'RENTER_PREMIUM' | 'OWNER_PRO';
}

export interface ConfirmSubscriptionInput {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseKey);
}

export async function createSubscriptionOrderAction(data: CreateSubscriptionInput) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  let amount = 0;
  if (data.planType === 'RENTER_PREMIUM') amount = 399;
  else if (data.planType === 'OWNER_PRO') amount = 799;
  else throw new Error('Invalid plan type');

  const authHeader = `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64')}`;
  
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify({
      amount: amount * 100, // in paise
      currency: 'INR',
      receipt: `sub_${user.id.substring(0, 8)}`,
      notes: {
        userId: user.id,
        planType: data.planType,
        type: 'subscription'
      },
    }),
  });

  if (!res.ok) {
    throw new Error('Failed to create Razorpay order for subscription');
  }

  const orderData = await res.json();
  const supabase = getSupabaseAdminClient();

  // Upsert subscription record
  await supabase
    .from('user_subscriptions')
    .upsert({
      user_id: user.id,
      razorpay_subscription_id: orderData.id,
      payment_status: 'PENDING',
      plan_type: data.planType,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });

  return {
    id: orderData.id,
    amount: orderData.amount,
    currency: orderData.currency,
  };
}

export async function verifySubscriptionPaymentAction(data: ConfirmSubscriptionInput) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  // Verify signature
  const text = `${data.razorpayOrderId}|${data.razorpayPaymentId}`;
  const generatedSignature = crypto
    .createHmac('sha256', RAZORPAY_KEY_SECRET)
    .update(text)
    .digest('hex');

  if (generatedSignature !== data.razorpaySignature) {
    throw new Error('Payment signature verification failed');
  }

  const supabase = getSupabaseAdminClient();

  // Fetch the pending subscription
  const { data: sub, error } = await supabase
    .from('user_subscriptions')
    .select('*')
    .eq('user_id', user.id)
    .single();

  if (error || !sub) {
    throw new Error('Subscription record not found');
  }

  // Activate it
  const startDate = new Date();
  const expiryDate = new Date();
  expiryDate.setDate(expiryDate.getDate() + 30); // 30 days access

  await supabase
    .from('user_subscriptions')
    .update({
      payment_status: 'ACTIVE',
      start_date: startDate.toISOString(),
      expiry_date: expiryDate.toISOString(),
      razorpay_subscription_id: data.razorpayPaymentId, // store captured payment ID
      updated_at: new Date().toISOString()
    })
    .eq('id', sub.id);

  revalidatePath('/dashboard');
  revalidatePath('/owner');
  return { status: 'ACTIVE' };
}
