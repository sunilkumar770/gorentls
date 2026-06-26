'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { getSupabaseServerClient } from '@/lib/supabase';
import { ComplianceGateService } from '@/services/compliance';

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

  // Hardening: Verify format to prevent silent truncated key configurations
  if (keyId !== 'rzp_test_demo') {
    if (!keyId.startsWith('rzp_test_') && !keyId.startsWith('rzp_live_')) {
      throw new Error('NEXT_PUBLIC_RAZORPAY_KEY_ID must start with "rzp_test_" or "rzp_live_"');
    }
    if (keyId.length !== 23) {
      throw new Error(`NEXT_PUBLIC_RAZORPAY_KEY_ID must be exactly 23 characters long. Detected: ${keyId} (Length: ${keyId.length})`);
    }
    if (keySecret.length !== 24) {
      throw new Error(`RAZORPAY_KEY_SECRET must be exactly 24 characters long. Detected length: ${keySecret.length}`);
    }
  }
  
  return { keyId, keySecret };
}

export interface CreateOrderInput {
  bookingId: string;
  paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT';
  advancePct?: number; // Configurable advance percentage e.g. 0.20, 0.30, 0.50, 1.00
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

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;
    if (!token) {
      return { error: 'No authentication token found' };
    }

    // ── GATING RULE ──
    const mode = await ComplianceGateService.getActiveMode();
    if (mode === 'production_locked') {
      return { 
        error: 'COMPLIANCE_GATE_LOCKED', 
        message: 'Production checkout is blocked. Compliance registration, settlement approval, or KYC gates are pending.' 
      };
    }

    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';
    const response = await fetch(`${apiBaseUrl}/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        bookingId: data.bookingId,
        paymentKind: data.paymentKind
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      let errMsg = 'Failed to create payment order';
      try {
        const errJson = JSON.parse(errText);
        errMsg = errJson.message || errMsg;
      } catch {}
      console.error('[payments] Java backend createOrder failed:', errText);
      return { error: errMsg };
    }

    const resJson = await response.json();
    return {
      id: resJson.id,
      amount: resJson.amount,
      currency: resJson.currency,
      receipt: resJson.receipt,
      notes: resJson.notes
    };
  } catch (err) {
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

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;
    if (!token) {
      return { error: 'No authentication token found' };
    }

    const mode = await ComplianceGateService.getActiveMode();
    if (mode === 'production_locked') {
      return { error: 'COMPLIANCE_GATE_LOCKED', message: 'Payments are currently locked.' };
    }

    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';
    const response = await fetch(`${apiBaseUrl}/payments/confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        bookingId: data.bookingId,
        razorpayOrderId: data.razorpayOrderId,
        razorpayPaymentId: data.razorpayPaymentId,
        razorpaySignature: data.razorpaySignature,
        paymentKind: data.paymentKind
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      let errMsg = 'Failed to confirm payment';
      try {
        const errJson = JSON.parse(errText);
        errMsg = errJson.message || errMsg;
      } catch {}
      console.error('[payments] Java backend confirm failed:', errText);
      return { error: errMsg };
    }

    const resJson = await response.json();
    revalidatePath(`/my-rentals`);
    revalidatePath(`/checkout/${data.bookingId}`);

    return { success: true, data: resJson };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Payment confirmation failed';
    return { error: errMsg };
  }
}

export async function initiateRefundAction(bookingId: string, cancelledBy: 'OWNER' | 'CUSTOMER' | 'SYSTEM') {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;
    if (!token) {
      return { error: 'No authentication token found' };
    }

    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';
    const response = await fetch(`${apiBaseUrl}/bookings/${bookingId}/cancel`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      let errMsg = 'Failed to process cancellation refund';
      try {
        const errJson = JSON.parse(errText);
        errMsg = errJson.message || errMsg;
      } catch {}
      console.error('[refund] Java backend cancel failed:', errText);
      return { error: errMsg };
    }

    const resJson = await response.json();
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);

    return { success: true, data: resJson };
  } catch (err) {
    console.error('[refund] initiateRefundAction failed:', err);
    const errMsg = err instanceof Error ? err.message : 'Refund initiation failed';
    return { error: errMsg };
  }
}
