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
      .select('id, renter_id, listing_id, start_date, end_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status, rental_amount, advance_percent_snapshot')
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

    let rawAdvancePct = Number(booking.advance_percent_snapshot ?? data.advancePct ?? 0.20);
    const advancePct = rawAdvancePct > 1.0 ? rawAdvancePct / 100 : rawAdvancePct;

    const baseRental = Number(booking.rental_amount);
    const gstAmount = Number(booking.gst_amount ?? 0);
    const platformFee = Number(booking.platform_fee ?? 0);
    const deposit = Number(booking.security_deposit ?? 0);

    let amountVal = 0;
    if (data.paymentKind === 'ADVANCE') {
      amountVal = Math.round(((baseRental + gstAmount + platformFee) * advancePct) + deposit);
    } else if (data.paymentKind === 'FINAL') {
      amountVal = Math.round((baseRental + gstAmount + platformFee) * (1 - advancePct));
    } else if (data.paymentKind === 'SECURITY_DEPOSIT') {
      amountVal = deposit;
    }

    if (amountVal <= 0) {
      return { error: `Payment amount is zero or unavailable` };
    }

    const amountInPaise = Math.round(amountVal * 100);
    const receiptId = `rcpt_${booking.id.replace(/-/g, '').substring(0, 15)}_${data.paymentKind.substring(0, 8)}`.toLowerCase();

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
    if (mode === 'production_enabled' && flags.payments_enabled) {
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

      // Update the booking's razorpay_order_id in Supabase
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
    }

    return { 
      error: 'PAYMENTS_LOCKED', 
      message: 'Payment rails are locked. Production payment channels must clear compliance gates first.' 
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
        console.error('[payments] Signature verification failed.');
        return { error: 'Payment signature verification failed. Do not retry — contact support.' };
      }
    }

    const supabaseAdmin = getSupabaseAdminClient();

    // 2. Idempotency Check
    const { data: existingPayment } = await supabaseAdmin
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
      .select('id, renter_id, listing_id, start_date, end_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status, payment_status, escrow_status, rental_amount, advance_percent_snapshot, booking_status')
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

    // Capture simulated payment
    if (isSimulated) {
      // Create ledger rows using generic financial ledger
      const rawAdvancePct = Number(booking.advance_percent_snapshot ?? 0.20);
      const advancePct = rawAdvancePct > 1.0 ? rawAdvancePct / 100 : rawAdvancePct;
      
      const baseRental = Number(booking.rental_amount);
      const gstAmount = Number(booking.gst_amount ?? 0);
      const platformFee = Number(booking.platform_fee ?? 0);
      
      const advanceAmount = Math.round((baseRental + gstAmount + platformFee) * advancePct);
      const depositAmount = Number(booking.security_deposit ?? 0);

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
          remaining_amount: (baseRental + gstAmount + platformFee) - advanceAmount,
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

    // 5.5 Check ledger and call RPC if missing to ensure ledger entries are created
    const { data: existingLedger } = await supabaseAdmin
      .from('ledger_transactions')
      .select('id')
      .eq('reference_id', data.razorpayPaymentId)
      .maybeSingle();

    const targetEscrow = (data.paymentKind === 'ADVANCE') ? 'ADVANCE_HELD' : 'FULL_HELD';
    const currentStatus = booking.status || booking.booking_status;
    const targetStatus = currentStatus === 'PENDING_PAYMENT' ? 'PENDING' : currentStatus;

    if (!existingLedger) {
      const { error: rpcError } = await supabaseAdmin.rpc('confirm_payment_and_booking', {
        p_booking_id: data.bookingId,
        p_payment_id: data.razorpayPaymentId,
        p_razorpay_order_id: data.razorpayOrderId,
        p_amount: amountVal,
        p_payment_kind: data.paymentKind,
        p_escrow_status: targetEscrow,
        p_payment_status: 'CAPTURED',
        p_status: targetStatus,
        p_booking_status: targetStatus
      });

      if (rpcError) {
        console.error('[payments] Ledger RPC failed:', rpcError);
        return { error: `Ledger write failed: ${rpcError.message}` };
      }
    }

    // 6. Update booking state in Database (Guarded Transition, in case RPC was skipped)
    if (booking.payment_status === 'PENDING' || booking.payment_status === 'PROCESSING') {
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

    // Insert generic payment event log
    await supabaseAdmin
      .from('payment_events')
      .insert({
        provider_name: 'razorpay',
        external_transaction_id: data.razorpayPaymentId,
        event_type: 'PAYMENT_CONFIRMED',
        payload: { bookingId: data.bookingId }
      });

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

export async function initiateRefundAction(bookingId: string, cancelledBy: 'OWNER' | 'CUSTOMER' | 'SYSTEM') {
  try {
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch booking (retrieve razorpay_payment_id, advance amount, security deposit, start_date)
    const { data: booking, error: bookingErr } = await supabaseAdmin
      .from('bookings')
      .select('id, renter_id, start_date, total_amount, security_deposit, advance_amount, remaining_amount, gst_amount, platform_fee, status, payment_status, escrow_status, razorpay_payment_id')
      .eq('id', bookingId)
      .single();

    if (bookingErr || !booking) {
      console.error('[refund] Failed to fetch booking:', bookingErr);
      return { error: 'Booking not found' };
    }

    if (booking.escrow_status === 'REFUNDED') {
      return { success: true, message: 'Already refunded' };
    }

    // 2. Determine refund eligibility and refundable percentage
    const startTime = new Date(booking.start_date + 'T00:00:00Z').getTime();
    const now = Date.now();
    const hoursUntilStart = (startTime - now) / (1000 * 60 * 60);

    const advancePaid = Number(booking.advance_amount || 0);
    const depositPaid = Number(booking.security_deposit || 0);

    let advanceRefund = 0;
    let depositRefund = depositPaid; // 100% of deposit is always refunded

    if (cancelledBy === 'OWNER' || cancelledBy === 'SYSTEM') {
      advanceRefund = advancePaid;
    } else if (cancelledBy === 'CUSTOMER') {
      if (hoursUntilStart > 72) {
        advanceRefund = advancePaid;
      } else if (hoursUntilStart >= 24) {
        advanceRefund = Math.round(advancePaid * 0.5);
      } else {
        advanceRefund = 0;
      }
    }

    const totalRefund = advanceRefund + depositRefund;

    const isSimulated = !booking.razorpay_payment_id || booking.razorpay_payment_id.startsWith('pay_sim_') || booking.razorpay_payment_id.startsWith('order_sim_');
    const mode = await ComplianceGateService.getActiveMode();
    const flags = await ComplianceGateService.getFeatureFlags();
    const useSim = isSimulated || mode === 'sandbox' || mode === 'restricted_beta' || flags.sandbox_enabled;

    // 3. Razorpay Refund API call
    if (!useSim && totalRefund > 0 && booking.razorpay_payment_id) {
      const { keyId, keySecret } = getRazorpayKeys();
      const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
      const refundAmountInPaise = Math.round(totalRefund * 100);

      const rzpRes = await fetch(`https://api.razorpay.com/v1/payments/${booking.razorpay_payment_id}/refund`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
          'X-Razorpay-Idempotency-Key': `ref_${bookingId}`
        },
        body: JSON.stringify({
          amount: refundAmountInPaise,
          notes: {
            bookingId: bookingId,
            cancelledBy: cancelledBy,
            reason: `Cancellation by ${cancelledBy}`
          }
        })
      });

      if (!rzpRes.ok) {
        const rzpErrText = await rzpRes.text();
        console.error('[refund] Razorpay refund failed:', rzpErrText);

        // Insert pending status in refund_outbox
        await supabaseAdmin.from('refund_outbox').insert({
          booking_id: bookingId,
          payment_id: booking.razorpay_payment_id || 'none',
          amount: totalRefund,
          reason: `Cancelled by ${cancelledBy}`,
          status: 'PENDING',
          last_error: rzpErrText,
          next_retry_at: new Date(Date.now() + 300000).toISOString()
        });

        return { error: `Razorpay refund failed: ${rzpErrText}` };
      }

      const rzpRefundObj = await rzpRes.json();
      console.info('[refund] Razorpay refund succeeded:', rzpRefundObj);
    }

    // 4. Insert refund outbox log
    await supabaseAdmin.from('refund_outbox').insert({
      booking_id: bookingId,
      payment_id: booking.razorpay_payment_id || 'none',
      amount: totalRefund,
      reason: `Cancelled by ${cancelledBy}`,
      status: 'REFUNDED'
    });

    // 5. Write balancing ledger entries
    if (totalRefund > 0) {
      if (useSim) {
        const ledgerEntries = [];
        if (advanceRefund > 0) {
          ledgerEntries.push({
            booking_intent_id: bookingId,
            from_account: 'PLATFORM_HOLD',
            to_account: 'CUSTOMER_HOLD',
            amount: advanceRefund,
            reference_id: `ref_${bookingId}`
          });
        }
        if (depositRefund > 0) {
          ledgerEntries.push({
            booking_intent_id: bookingId,
            from_account: 'DEPOSIT_HOLD',
            to_account: 'CUSTOMER_HOLD',
            amount: depositRefund,
            reference_id: `ref_${bookingId}`
          });
        }
        if (ledgerEntries.length > 0) {
          await supabaseAdmin.from('financial_ledger').insert(ledgerEntries);
        }
      } else {
        const ledgerEntries = [];
        if (advanceRefund > 0) {
          ledgerEntries.push({
            booking_id: bookingId,
            account: 'RENTER_ESCROW',
            amount: advanceRefund,
            description: `Refunded advance rental to renter - cancelled by ${cancelledBy}`,
            reference_id: `ref_${bookingId}`
          });
        }
        if (depositRefund > 0) {
          ledgerEntries.push({
            booking_id: bookingId,
            account: 'SECURITY_DEPOSIT',
            amount: depositRefund,
            description: `Refunded security deposit to renter - cancelled by ${cancelledBy}`,
            reference_id: `ref_${bookingId}`
          });
        }
        if (ledgerEntries.length > 0) {
          const { error: ledgerErr } = await supabaseAdmin.from('ledger_transactions').insert(ledgerEntries);
          if (ledgerErr) {
            console.error('[refund] Failed to write ledger transactions:', ledgerErr);
          }
        }
      }
    }

    // 6. Update bookings escrow_status to REFUNDED
    const { error: bookingUpdateErr } = await supabaseAdmin
      .from('bookings')
      .update({
        escrow_status: 'REFUNDED',
        updated_at: new Date().toISOString()
      })
      .eq('id', bookingId);

    if (bookingUpdateErr) {
      console.error('[refund] Failed to update booking escrow_status:', bookingUpdateErr);
      return { error: `Failed to update escrow_status: ${bookingUpdateErr.message}` };
    }

    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);

    return { success: true, refundAmount: totalRefund };
  } catch (err: any) {
    console.error('[refund] initiateRefundAction failed:', err);
    return { error: err.message || 'Refund initiation failed' };
  }
}
