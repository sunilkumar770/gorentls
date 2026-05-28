// src/app/api/payments/webhook/route.ts
// Production-ready Razorpay webhook handler
// Verifies HMAC-SHA256 signature, ensures idempotency, updates bookings/payments/payouts, and posts ledger entries.

import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

// Helper to get administrative Supabase client
function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL CONFIGURATION ERROR: SUPABASE_SERVICE_ROLE_KEY is missing from environment. Ingestion aborted.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

export async function POST(req: Request) {
  let lockAcquired = false;
  let activeEventId = '';

  try {
    const signature = req.headers.get('x-razorpay-signature');
    if (!signature) {
      console.warn('[webhook] Received request with missing X-Razorpay-Signature header');
      return Response.json({ error: 'Missing signature' }, { status: 400 });
    }

    const rawBody = await req.text();

    // Verify signature using the webhook secret exclusively - NO fallbacks
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) {
      console.error('[webhook] RAZORPAY_WEBHOOK_SECRET is not configured on Vercel.');
      return Response.json({ error: 'Webhook secret not configured' }, { status: 500 });
    }

    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedSignature, 'hex');
    const receivedBuf = Buffer.from(signature, 'hex');
    if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
      console.warn('[webhook] Invalid signature. Signature verification failed.');
      return Response.json({ error: 'Invalid signature' }, { status: 400 });
    }

    // Parse payload
    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch (parseErr) {
      console.error('[webhook] Failed to parse JSON payload:', parseErr);
      return Response.json({ error: 'Unparseable payload' }, { status: 400 });
    }

    const event = body.event;
    // Idempotency event ID - read standard event header per Razorpay recommendation, fallback to body.id
    const eventId = req.headers.get('x-razorpay-event-id') || body.id || `${body.account_id || 'acc'}_${body.created_at || Date.now()}`;
    activeEventId = eventId;

    const supabaseAdmin = getSupabaseAdminClient();

    // Idempotency check
    const { data: existingEvent, error: checkErr } = await supabaseAdmin
      .from('webhook_events')
      .select('id')
      .eq('event_id', eventId)
      .maybeSingle();

    if (checkErr) {
      console.error('[webhook] Error verifying event idempotency in Supabase:', checkErr);
      return Response.json({ error: 'Database check failed' }, { status: 500 });
    }

    if (existingEvent) {
      console.info(`[webhook] Razorpay event already processed (Idempotent): eventId=${eventId}`);
      return Response.json({ received: true, alreadyProcessed: true }, { status: 200 });
    }

    // Store event ID first to guard against concurrent re-entries (acquire lock)
    const { error: storeErr } = await supabaseAdmin
      .from('webhook_events')
      .insert({
        event_id: eventId,
        event_type: event,
        payload: rawBody,
        processed_at: new Date().toISOString()
      });

    if (storeErr) {
      console.error('[webhook] Failed to write webhook event token for idempotency:', storeErr);
      return Response.json({ error: 'Database lock failed' }, { status: 500 });
    }

    lockAcquired = true;
    console.info(`[webhook] Processing event: ${event} (eventId=${eventId})`);

    // Process specific event types
    switch (event) {
      case 'payment.captured': {
        const paymentEntity = body.payload?.payment?.entity;
        if (!paymentEntity) {
          console.error('[WEBHOOK CORRUPTION ERROR] Malformed payload received: missing payload.payment.entity structure.');
          return Response.json({ error: 'Invalid payload schema structure' }, { status: 400 });
        }

        const rpPaymentId = paymentEntity.id;
        const rpOrderId = paymentEntity.order_id;
        const amountPaise = paymentEntity.amount;
        const amountINR = amountPaise / 100;
        
        // P0 Fix: Normalize variable resolution across flexible parameters from notes object
        const notes = paymentEntity.notes || {};
        const bookingId = notes.booking_id || notes.bookingId;
        const paymentKind = (notes.payment_kind || notes.paymentKind || 'ADVANCE').toUpperCase();

        if (!bookingId) {
          console.error(`[WEBHOOK UNRESOLVABLE TRANS] Payment ID ${rpPaymentId} missing internal booking metadata notes identifier.`);
          // CRITICAL: Return 422 to inform Razorpay that the payload is broken so it alerts our engineers without dropping silently
          return Response.json({ error: 'Unresolvable entity transaction tracking metadata' }, { status: 422 });
        }

        // Check if payment already exists in database
        const { data: existingPayment } = await supabaseAdmin
          .from('payments')
          .select('id')
          .eq('razorpay_payment_id', rpPaymentId)
          .maybeSingle();

        if (existingPayment) {
          console.info(`[webhook] Payment ${rpPaymentId} already processed, terminating gracefully.`);
          break;
        }

        // Fetch the corresponding booking using our administrative client context
        const { data: booking, error: bookingErr } = await supabaseAdmin
          .from('bookings')
          .select('*')
          .eq('id', bookingId)
          .maybeSingle();

        if (bookingErr || !booking) {
          console.error(`[WEBHOOK DATABASE MISMATCH] Booking ${bookingId} not found for captured payment reference ${rpPaymentId}`);
          return Response.json({ error: 'Target booking instance mismatch' }, { status: 422 });
        }

        // Record payment in Supabase
        const { error: payInsertErr } = await supabaseAdmin
          .from('payments')
          .insert({
            booking_id: bookingId,
            amount: amountINR,
            payment_type: paymentKind,
            kind: paymentKind,
            razorpay_order_id: rpOrderId,
            razorpay_payment_id: rpPaymentId,
            status: 'CAPTURED',
            payment_method: 'razorpay',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          });

        if (payInsertErr) {
          console.error('[webhook] Failed to insert payment record:', payInsertErr);
          throw payInsertErr;
        }

        // Update booking state
        const currentStatus = booking.status || booking.booking_status;
        const targetStatus = currentStatus === 'PENDING_PAYMENT' ? 'PENDING' : currentStatus;
        const targetEscrow = paymentKind === 'ADVANCE' ? 'ADVANCE_HELD' : 'FULL_HELD';

        const bookingUpdates: any = {
          razorpay_payment_id: rpPaymentId,
          payment_status: 'CAPTURED',
          escrow_status: targetEscrow,
          status: targetStatus,
          booking_status: targetStatus,
          updated_at: new Date().toISOString()
        };

        if (paymentKind === 'ADVANCE') {
          bookingUpdates.advance_amount = amountINR;
        } else if (paymentKind === 'FINAL') {
          bookingUpdates.remaining_amount = amountINR;
        }

        const { error: bookingUpdateErr } = await supabaseAdmin
          .from('bookings')
          .update(bookingUpdates)
          .eq('id', bookingId);

        if (bookingUpdateErr) {
          console.error('[webhook] Failed to update booking state:', bookingUpdateErr);
          throw bookingUpdateErr;
        }

        // Record double-entry internal ledger row
        const ledgerAccount = paymentKind === 'SECURITY_DEPOSIT' ? 'SECURITY_DEPOSIT' : 'RENTER_ESCROW';
        const ledgerDesc = paymentKind === 'SECURITY_DEPOSIT' ? 'Security deposit captured' 
                         : (paymentKind === 'FINAL' ? 'Final payment captured — item in use' 
                         : 'Advance payment captured');

        const { error: ledgerErr } = await supabaseAdmin
          .from('ledger_transactions')
          .insert({
            booking_id: bookingId,
            account: ledgerAccount,
            amount: amountINR,
            description: ledgerDesc,
            reference_id: rpPaymentId,
            created_at: new Date().toISOString()
          });

        if (ledgerErr) {
          console.error('[webhook] Failed to post ledger transaction:', ledgerErr);
          throw ledgerErr;
        }

        console.info(`[webhook] Successfully processed payment.captured for booking ${bookingId}`);
        break;
      }

      case 'payment.failed': {
        const paymentEntity = body.payload.payment.entity;
        const rpPaymentId = paymentEntity.id;
        const errorCode = paymentEntity.error_code?.code || 'UNKNOWN';

        console.warn(`[webhook] payment.failed received for payment ID ${rpPaymentId}, error: ${errorCode}`);

        await supabaseAdmin
          .from('payments')
          .update({
            status: 'FAILED',
            updated_at: new Date().toISOString()
          })
          .eq('razorpay_payment_id', rpPaymentId);
        break;
      }

      case 'transfer.processed':
      case 'payout.processed': {
        const entity = body.payload.transfer?.entity || body.payload.payout?.entity;
        if (!entity) {
          console.warn('[webhook] processed event payload has no transfer/payout entity');
          break;
        }

        const rpPayoutId = entity.id;

        // Find the scheduled payout
        const { data: payout, error: payoutErr } = await supabaseAdmin
          .from('payouts')
          .select('*')
          .eq('rp_payout_id', rpPayoutId)
          .maybeSingle();

        if (payoutErr || !payout) {
          console.warn(`[webhook] No matching payout record found in DB for rpPayoutId: ${rpPayoutId}`);
          break;
        }

        if (payout.status === 'SUCCESS') {
          console.info(`[webhook] Payout ${payout.id} was already marked SUCCESS`);
          break;
        }

        // 1. Mark payout record successful
        const { error: payoutUpdateErr } = await supabaseAdmin
          .from('payouts')
          .update({
            status: 'SUCCESS',
            executed_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })
          .eq('id', payout.id);

        if (payoutUpdateErr) throw payoutUpdateErr;

        // 2. Mark booking fully settled
        const { error: bookingUpdateErr } = await supabaseAdmin
          .from('bookings')
          .update({
            escrow_status: 'PAID_OUT',
            status: 'COMPLETED',
            booking_status: 'COMPLETED',
            updated_at: new Date().toISOString()
          })
          .eq('id', payout.booking_id);

        if (bookingUpdateErr) throw bookingUpdateErr;

        // 3. Post double-entry ledger row: debit OWNER_ESCROW, credit bank settlement
        const { error: ledgerErr } = await supabaseAdmin
          .from('ledger_transactions')
          .insert({
            booking_id: payout.booking_id,
            account: 'OWNER_ESCROW',
            amount: Number(payout.net_amount),
            description: 'Net payout transferred to owner bank/UPI',
            reference_id: rpPayoutId,
            created_at: new Date().toISOString()
          });

        if (ledgerErr) throw ledgerErr;

        // 4. Save admin audit log
        await supabaseAdmin
          .from('admin_audit_logs')
          .insert({
            admin_email: 'system-webhook@gorentals.com',
            action: 'PAYOUT_SUCCESS',
            entity_type: 'PAYOUT',
            entity_id: payout.id,
            description: `Payout successfully completed via Razorpay webhook. Payout ID: ${payout.id}, Razorpay transfer/payout reference: ${rpPayoutId}`,
            created_at: new Date().toISOString()
          });

        console.info(`[webhook] Successfully processed payout transfer ${rpPayoutId} for booking ${payout.booking_id}`);
        break;
      }

      case 'transfer.failed':
      case 'payout.failed': {
        const entity = body.payload.transfer?.entity || body.payload.payout?.entity;
        if (!entity) {
          console.warn('[webhook] failed event payload has no transfer/payout entity');
          break;
        }

        const rpPayoutId = entity.id;
        const failureReason = entity.status_details || entity.failure_reason || 'Transfer failed';

        // Find the scheduled payout
        const { data: payout } = await supabaseAdmin
          .from('payouts')
          .select('*')
          .eq('rp_payout_id', rpPayoutId)
          .maybeSingle();

        if (!payout) {
          console.warn(`[webhook] No matching payout record found in DB for failed rpPayoutId: ${rpPayoutId}`);
          break;
        }

        // Mark payout record failed
        await supabaseAdmin
          .from('payouts')
          .update({
            status: 'FAILED',
            failure_reason: failureReason,
            updated_at: new Date().toISOString()
          })
          .eq('id', payout.id);

        // Save admin audit log
        await supabaseAdmin
          .from('admin_audit_logs')
          .insert({
            admin_email: 'system-webhook@gorentals.com',
            action: 'PAYOUT_FAILED',
            entity_type: 'PAYOUT',
            entity_id: payout.id,
            description: `Payout failed via Razorpay webhook. Reason: ${failureReason}. Razorpay reference: ${rpPayoutId}`,
            created_at: new Date().toISOString()
          });

        console.error(`[webhook] Payout failed: payoutId=${payout.id} rpPayoutId=${rpPayoutId} reason=${failureReason}`);
        break;
      }

      case 'refund.processed': {
        const refundEntity = body.payload.refund.entity;
        const rpRefundId = refundEntity.id;
        const rpPaymentId = refundEntity.payment_id;
        const amountPaise = refundEntity.amount;
        const amountINR = amountPaise / 100;

        // Find corresponding payment record
        const { data: payment } = await supabaseAdmin
          .from('payments')
          .select('*')
          .eq('razorpay_payment_id', rpPaymentId)
          .maybeSingle();

        if (!payment) {
          console.warn(`[webhook] No matching payment found in DB for processed refund: ${rpPaymentId}`);
          break;
        }

        // 1. Mark payment record as refunded
        const { error: payUpdateErr } = await supabaseAdmin
          .from('payments')
          .update({
            status: 'REFUNDED',
            updated_at: new Date().toISOString()
          })
          .eq('id', payment.id);

        if (payUpdateErr) throw payUpdateErr;

        // 2. Mark booking refunded and cancelled
        const { error: bookingUpdateErr } = await supabaseAdmin
          .from('bookings')
          .update({
            escrow_status: 'REFUNDED',
            status: 'CANCELLED',
            booking_status: 'CANCELLED',
            updated_at: new Date().toISOString()
          })
          .eq('id', payment.booking_id);

        if (bookingUpdateErr) throw bookingUpdateErr;

        // 3. Post double-entry reverse ledger row: debit RENTER_ESCROW
        const { error: ledgerErr } = await supabaseAdmin
          .from('ledger_transactions')
          .insert({
            booking_id: payment.booking_id,
            account: 'RENTER_ESCROW',
            amount: amountINR,
            description: `Refund to renter: refund processed via Razorpay`,
            reference_id: rpRefundId,
            created_at: new Date().toISOString()
          });

        if (ledgerErr) throw ledgerErr;

        console.info(`[webhook] Successfully processed refund.processed for booking ${payment.booking_id}`);
        break;
      }

      default: {
        console.info(`[webhook] Unhandled webhook event: ${event} — acknowledged`);
        break;
      }
    }

    return Response.json({ received: true }, { status: 200 });
  } catch (err: any) {
    console.error('[webhook] Critical error in webhook handler:', err.message || err);
    if (lockAcquired && activeEventId) {
      try {
        console.warn(`[webhook] Attempting to release idempotency lock for eventId=${activeEventId}`);
        const supabaseAdmin = getSupabaseAdminClient();
        const { error: deleteErr } = await supabaseAdmin
          .from('webhook_events')
          .delete()
          .eq('event_id', activeEventId);
        
        if (deleteErr) {
          console.error('[webhook] Failed to delete webhook event lock record:', deleteErr);
        } else {
          console.info(`[webhook] Successfully released lock for eventId=${activeEventId}`);
        }
      } catch (cleanupErr: any) {
        console.error('[webhook] Exception caught during lock release cleanup:', cleanupErr.message || cleanupErr);
      }
    }
    return Response.json({ error: err.message || 'Internal handler error' }, { status: 500 });
  }
}
