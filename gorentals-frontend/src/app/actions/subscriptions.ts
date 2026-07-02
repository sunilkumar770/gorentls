'use server';

import { getCurrentUser } from '@/lib/auth';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { revalidatePath } from 'next/cache';

import { getRazorpayKeys } from '@/lib/razorpay';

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
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute subscription operations.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

export async function createSubscriptionOrderAction(data: CreateSubscriptionInput) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  let amount = 0;
  if (data.planType === 'RENTER_PREMIUM') amount = 399;
  else if (data.planType === 'OWNER_PRO') amount = 799;
  else throw new Error('Invalid plan type');

  const { keyId, keySecret } = getRazorpayKeys();
  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  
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

  // Verify signature with timing-safe comparison
  const { keySecret } = getRazorpayKeys();
  const text = `${data.razorpayOrderId}|${data.razorpayPaymentId}`;
  const generatedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(text)
    .digest('hex');

  const expected = Buffer.from(generatedSignature, 'hex');
  const received = Buffer.from(data.razorpaySignature, 'hex');
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    throw new Error('Payment signature verification failed. Do not retry — contact support.');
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

export async function cancelSubscriptionAction(): Promise<{ success?: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: 'UNAUTHORIZED' };

  const supabase = getSupabaseAdminClient();

  // Set subscription to cancel (payment_status update)
  const { error } = await supabase
    .from('user_subscriptions')
    .update({
      payment_status: 'CANCELLED',
      updated_at: new Date().toISOString()
    })
    .eq('user_id', user.id);

  if (error) {
    console.error('[cancelSubscriptionAction] Failed:', error);
    return { error: 'Failed to cancel subscription' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/owner');
  return { success: true };
}
