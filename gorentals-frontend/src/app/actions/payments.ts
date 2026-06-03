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
    const flags = await ComplianceGateService.getFeatureFlags();

    if (mode === 'production_locked') {
      return { 
        error: 'COMPLIANCE_GATE_LOCKED', 
        message: 'Production checkout is blocked. Compliance registration, settlement approval, or KYC gates are pending.' 
      };
    }

    const supabaseClient = getSupabaseServerClient(token);
    const { data: booking, error: bookingErr } = await supabaseClient
      .from('bookings')
      .select('id, renter_id, listing_id, start_date, end_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status')
      .eq('id', data.bookingId)
      .single();

    if (bookingErr || !booking) {
      return { error: 'Booking not found' };
    }

    // Conflict Check
    const { data: dateConflicts, error: dateConflictsError } = await supabaseClient
      .from('blocked_dates')
      .select('id, booking_id')
      .eq('listing_id', booking.listing_id)
      .neq('booking_id', data.bookingId)
      .lt('start_date', booking.end_date)
      .gt('end_date', booking.start_date);

    if (dateConflictsError) {
      return { error: 'INTERNAL_ERROR', message: 'Unable to verify schedule availability safely.' };
    }

    if (dateConflicts && dateConflicts.length > 0) {
      return { 
        error: 'DATE_CONFLICT', 
        message: 'Selected dates are already reserved.' 
      };
    }

    // Resolve advance multiplier
    const advancePct = data.advancePct ?? 0.20; // Default to 20% if not provided

    let amountVal = 0;
    if (data.paymentKind === 'ADVANCE') {
      const baseRental = Number(booking.total_amount) - Number(booking.security_deposit) - (Number(booking.platform_fee) || 0) - (Number(booking.gst_amount) || 0);
      const advanceBase = baseRental * advancePct;
      const gstPortion = (Number(booking.gst_amount) || 0) * advancePct;
      const platformFeePortion = (Number(booking.platform_fee) || 0) * advancePct;
      amountVal = advanceBase + gstPortion + platformFeePortion;
    } else if (data.paymentKind === 'FINAL') {
      const baseRental = Number(booking.total_amount) - Number(booking.security_deposit) - (Number(booking.platform_fee) || 0) - (Number(booking.gst_amount) || 0);
      const remainingPct = 1 - advancePct;
      amountVal = (baseRental + (Number(booking.gst_amount) || 0) + (Number(booking.platform_fee) || 0)) * remainingPct;
    } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
      amountVal = Number(booking.security_deposit) || 0;
    }

    if (amountVal <= 0) {
      return { error: `Payment amount is zero or unavailable` };
    }

    const amountInPaise = Math.round(amountVal * 100);

    // ── SANDBOX SIMULATION BRANCH ──
    if (mode === 'sandbox' || mode === 'restricted_beta' || flags.sandbox_enabled) {
      const simOrderId = `order_sim_${crypto.randomBytes(4).toString('hex')}`;
      
      // Write booking intent locally
      const supabaseAdmin = getSupabaseAdminClient();
      await supabaseAdmin
        .from('booking_intents')
        .insert({
          id: booking.id,
          renter_id: booking.renter_id,
          listing_id: booking.listing_id,
          start_date: booking.start_date,
          end_date: booking.end_date,
          total_days: Math.max(1, Math.ceil((new Date(booking.end_date).getTime() - new Date(booking.start_date).getTime()) / 86400000)),
          rental_amount: booking.total_amount - booking.security_deposit,
          security_deposit: booking.security_deposit,
          total_amount: booking.total_amount,
          advance_pct: advancePct,
          status: 'intent_created'
        });

      return {
        id: simOrderId,
        amount: amountInPaise,
        currency: 'INR',
        receipt: `sim_rcpt_${booking.id.substring(0,8)}`,
        notes: {
          bookingId: booking.id,
          paymentKind: data.paymentKind,
          simulated: 'true',
          advancePct: String(advancePct)
        }
      };
    }

    // ── PRODUCTION INTEGRATION BRANCH (Fail-Closed) ──
    if (mode !== 'production_enabled' || !flags.payments_enabled) {
      return { 
        error: 'COMPLIANCE_GATE_LOCKED', 
        message: 'Production gateway actions are locked. compliance requirements unmet.' 
      };
    }

    const { keyId, keySecret } = getRazorpayKeys();
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
    const receiptId = `rcpt_${booking.id.replace(/-/g, '').substring(0, 15)}_${data.paymentKind.substring(0, 8)}`.toLowerCase();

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
      return { error: `Payment order creation failed: ${rzpErrText}` };
    }

    const rzpOrder = await rzpRes.json();

    const supabaseAdmin = getSupabaseAdminClient();
    await supabaseAdmin
      .from('bookings')
      .update({ razorpay_order_id: rzpOrder.id })
      .eq('id', booking.id);

    return {
      id: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      receipt: rzpOrder.receipt,
      notes: rzpOrder.notes,
    };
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
    const flags = await ComplianceGateService.getFeatureFlags();

    if (mode === 'production_locked') {
      return { error: 'COMPLIANCE_GATE_LOCKED', message: 'Payments are currently locked.' };
    }

    const isSimulated = data.razorpayOrderId.startsWith('order_sim_') || data.razorpayPaymentId.startsWith('pay_sim_');

    // ── SIGNATURE CHECK ──
    if (!isSimulated) {
      const text = `${data.razorpayOrderId}|${data.razorpayPaymentId}`;
      const { keySecret } = getRazorpayKeys();
      const generatedSignature = crypto
        .createHmac('sha256', keySecret)
        .update(text)
        .digest('hex');

      const expectedSig = Buffer.from(generatedSignature, 'hex');
      const receivedSig = Buffer.from(data.razorpaySignature, 'hex');
      if (expectedSig.length !== receivedSig.length || !crypto.timingSafeEqual(expectedSig, receivedSig)) {
        return { error: 'Payment signature verification failed.' };
      }
    }

    const supabaseAdmin = getSupabaseAdminClient();

    // Idempotency
    const { data: existingPayment } = await supabaseAdmin
      .from('payment_events')
      .select('id')
      .eq('external_transaction_id', data.razorpayPaymentId)
      .maybeSingle();

    if (existingPayment) {
      return { success: true, data: { status: 'ALREADY_APPLIED', bookingId: data.bookingId } };
    }

    // Fetch booking
    const { data: booking, error: bookingErr } = await supabaseAdmin
      .from('bookings')
      .select('id, renter_id, listing_id, total_amount, security_deposit, gst_amount, platform_fee, status')
      .eq('id', data.bookingId)
      .single();

    if (bookingErr || !booking) {
      return { error: 'Booking not found' };
    }

    // Capture simulated payment
    if (isSimulated) {
      // Create ledger rows using generic financial ledger
      const advancePct = 0.20; // Simulated advance pct
      const subtotalVal = Number(booking.total_amount) - Number(booking.security_deposit);
      const advanceAmount = subtotalVal * advancePct;
      const depositAmount = Number(booking.security_deposit);

      // Write booking intent event
      await supabaseAdmin
        .from('booking_events')
        .insert({
          booking_intent_id: booking.id,
          from_state: 'intent_created',
          to_state: 'sandbox_paid',
          event_type: 'PAYMENT_CAPTURE',
          actor_id: user.id
        });

      // Write booking audit log
      await supabaseAdmin
        .from('booking_audit_log')
        .insert({
          booking_intent_id: booking.id,
          action: 'SANDBOX_PAYMENT_VERIFIED',
          details: `Simulated advance payment verified: ₹${advanceAmount}, deposit: ₹${depositAmount}`
        });

      // Double-entry ledger postings using generic accounts (CUSTOMER_HOLD, PLATFORM_HOLD, DEPOSIT_HOLD, etc.)
      await supabaseAdmin
        .from('financial_ledger')
        .insert([
          {
            booking_intent_id: booking.id,
            from_account: 'CUSTOMER_HOLD',
            to_account: 'PLATFORM_HOLD',
            amount: advanceAmount,
            reference_id: data.razorpayPaymentId
          },
          {
            booking_intent_id: booking.id,
            from_account: 'CUSTOMER_HOLD',
            to_account: 'DEPOSIT_HOLD',
            amount: depositAmount,
            reference_id: data.razorpayPaymentId
          }
        ]);

      // Record payment event
      await supabaseAdmin
        .from('payment_events')
        .insert({
          provider_name: 'sandbox_simulator',
          external_transaction_id: data.razorpayPaymentId,
          event_type: 'PAYMENT_CAPTURED',
          payload: { bookingId: booking.id, amount: advanceAmount + depositAmount }
        });

      // Update booking status to simulated/sandbox state
      await supabaseAdmin
        .from('bookings')
        .update({
          status: 'sandbox_paid',
          booking_status: 'sandbox_paid',
          escrow_status: 'sandbox_paid',
          payment_status: 'CAPTURED',
          advance_amount: advanceAmount,
          remaining_amount: subtotalVal - advanceAmount,
          razorpay_payment_id: data.razorpayPaymentId
        })
        .eq('id', booking.id);

      revalidatePath(`/my-rentals`);
      return { success: true, data: { status: 'APPLIED', bookingId: data.bookingId, paymentKind: data.paymentKind, escrowStatus: 'sandbox_paid' } };
    }

    // ── PRODUCTION PAYMENT FLOW ──
    if (mode !== 'production_enabled' || !flags.payments_enabled) {
      return { error: 'COMPLIANCE_GATE_LOCKED', message: 'Production gateway operations are locked.' };
    }

    let amountVal = 0;
    if (data.paymentKind === 'ADVANCE') {
      amountVal = Number(booking.total_amount) * 0.20; // Simulated/configured 20%
    } else if (data.paymentKind === 'FINAL') {
      amountVal = Number(booking.total_amount) * 0.80;
    } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
      amountVal = Number(booking.security_deposit) || 0;
    }

    // Process using RPC function
    const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('confirm_payment_and_booking', {
      p_booking_id: data.bookingId,
      p_payment_id: data.razorpayPaymentId,
      p_razorpay_order_id: data.razorpayOrderId,
      p_amount: amountVal,
      p_payment_kind: data.paymentKind,
      p_escrow_status: 'FULL_HELD',
      p_payment_status: 'CAPTURED',
      p_status: 'CONFIRMED',
      p_booking_status: 'CONFIRMED'
    });

    if (rpcErr) {
      return { error: `Failed to confirm payment atomically: ${rpcErr.message}` };
    }

    // Insert generic payment event log
    await supabaseAdmin
      .from('payment_events')
      .insert({
        provider_name: 'razorpay',
        external_transaction_id: data.razorpayPaymentId,
        event_type: 'PAYMENT_CONFIRMED',
        payload: { bookingId: data.bookingId }
      });

    revalidatePath(`/my-rentals`);
    return { success: true, data: { status: 'APPLIED', bookingId: data.bookingId, paymentKind: data.paymentKind, escrowStatus: 'FULL_HELD' } };

  } catch (err: any) {
    return { error: err.message || 'Payment confirmation failed' };
  }
}
