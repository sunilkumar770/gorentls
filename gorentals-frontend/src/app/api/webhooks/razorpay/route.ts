// src/app/api/webhooks/razorpay/route.ts
import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import Razorpay from 'razorpay';

import { getRazorpayKeys } from '@/lib/razorpay';

export async function POST(req: Request) {
  let supabaseAdminRef: ReturnType<typeof getSupabaseAdminClient> | null = null;
  let lockedWebhookEventId: string | null = null;
  let lockedProcessedPaymentId: string | null = null;

  const releaseIdempotencyLocks = async () => {
    if (!supabaseAdminRef) return;
    if (lockedProcessedPaymentId) {
      await supabaseAdminRef
        .from('processed_events')
        .delete()
        .eq('razorpay_payment_id', lockedProcessedPaymentId);
      lockedProcessedPaymentId = null;
    }
    if (lockedWebhookEventId) {
      await supabaseAdminRef
        .from('webhook_events')
        .delete()
        .eq('event_id', lockedWebhookEventId);
      lockedWebhookEventId = null;
    }
  };

  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-razorpay-signature');
    const webhookSecretRawPrimary = process.env.RAZORPAY_WEBHOOK_SECRET_PRIMARY || process.env.RAZORPAY_WEBHOOK_SECRET;
    const webhookSecretRawSecondary = process.env.RAZORPAY_WEBHOOK_SECRET_SECONDARY;

    if (!webhookSecretRawPrimary) {
      console.error('[CRITICAL_ALERT] Webhook Secret Unconfigured: Neither RAZORPAY_WEBHOOK_SECRET_PRIMARY nor RAZORPAY_WEBHOOK_SECRET environment variables are configured.');
      return NextResponse.json({ error: 'Webhook Secret Unconfigured' }, { status: 500 });
    }

    if (!signature) {
      return NextResponse.json({ error: 'Missing signature header' }, { status: 400 });
    }

    const secretsToTry = [webhookSecretRawPrimary];
    if (webhookSecretRawSecondary) {
      secretsToTry.push(webhookSecretRawSecondary);
    }

    let isValidSignature = false;

    for (const secretRaw of secretsToTry) {
      const webhookSecret = secretRaw.trim().replace(/\\n/g, '').replace(/\\r/g, '');
      const expectedSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBody)
        .digest('hex');

      const sigBuffer = Buffer.from(signature, 'hex');
      const expectedBuffer = Buffer.from(expectedSignature, 'hex');

      if (sigBuffer.length === expectedBuffer.length && 
          crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
        isValidSignature = true;
        break;
      }
    }

    if (!isValidSignature) {
      console.warn('[CRITICAL_ALERT] Webhook Signature Mismatch: Razorpay payload signature is invalid.');
      return NextResponse.json({ error: 'Invalid Signature' }, { status: 400 });
    }

    const payload = JSON.parse(rawBody);
    const razorpayEventId = req.headers.get('x-razorpay-event-id');
    const actualEventId = razorpayEventId || 
      `${payload.created_at}_${payload.event || 'generic'}_${payload.payload?.payment?.entity?.id || ''}`;
    const eventType = payload.event;

    console.info(`[webhook] Received event: ${eventType} (ID: ${actualEventId})`);

    const supabase = getSupabaseAdminClient();
    supabaseAdminRef = supabase;

    // 2. Uniqueness / Idempotency Check using webhook_events table
    // Save event directly to leverage PostgreSQL UNIQUE constraint to prevent TOCTOU race conditions.
    const { error: insertErr } = await supabase
      .from('webhook_events')
      .insert({
        event_id: actualEventId,
        event_type: eventType,
        payload: payload
      });

    if (insertErr) {
      if (insertErr.code === '23505') {
        console.info(`[webhook] Duplicate event skipped (concurrent write): ${actualEventId}`);
        return NextResponse.json({ success: true, message: 'Already processed' });
      }
      console.error('[webhook] Failed to register event idempotency:', insertErr);
      return NextResponse.json({ success: false, error: 'Database error' }, { status: 500 });
    }
    lockedWebhookEventId = actualEventId;

    // 3. Event Dispatcher
    switch (eventType) {
      case 'payment.captured': {
        const paymentEntity = payload.payload.payment.entity;
        const bookingId = paymentEntity.notes?.booking_id;
        const paymentKind = paymentEntity.notes?.payment_kind || 'ADVANCE';
        const rpPaymentId = paymentEntity.id;
        const rpOrderId = paymentEntity.order_id;
        const amount = Number(paymentEntity.amount) / 100; // paise to INR

        if (!bookingId) {
          console.warn('[webhook] payment.captured event missing notes.booking_id');
          break;
        }

        // Fetch booking to verify current status
        const { data: booking, error: bookingErr } = await supabase
          .from('bookings')
          .select('*, listing:listings(*)')
          .eq('id', bookingId)
          .maybeSingle();

        if (bookingErr || !booking) {
          console.error('[webhook] Booking not found for captured payment:', bookingId);
          break;
        }

        // ── Security Check: Verify order ID matches booking.razorpay_order_id (VULN-08) ──
        const expectedOrderId = booking.razorpay_order_id || booking.payment_order_id;
        if (expectedOrderId && rpOrderId !== expectedOrderId) {
          console.error(`[webhook] Order ID mismatch: payment order_id ${rpOrderId} !== booking order_id ${expectedOrderId}`);
          return NextResponse.json({ error: 'Order ID mismatch: Payment does not match booking order' }, { status: 400 });
        }

        // ── Security Check: Verify paid amount in paise is >= expected advance amount (VULN-08 & R3.4) ──
        let expectedPaise = 0;
        if (paymentKind === 'ADVANCE') {
          expectedPaise = Number(booking.advance_amount_paise ?? Math.round(Number(booking.advance_amount || 0) * 100));
        } else if (paymentKind === 'FINAL') {
          expectedPaise = Number(booking.balance_handover_paise ?? Math.round(Number(booking.remaining_amount || 0) * 100));
        } else if (paymentKind === 'SECURITY_DEPOSIT') {
          expectedPaise = Number(booking.deposit_paise ?? Math.round(Number(booking.security_deposit || 0) * 100));
        } else {
          expectedPaise = Number(booking.advance_amount_paise ?? Math.round(Number(booking.advance_amount || booking.total_amount || 0) * 100));
        }

        const paidPaise = Number(paymentEntity.amount);
        if (expectedPaise > 0 && paidPaise < expectedPaise) {
          console.error(`[webhook] Underpayment detected: paid ${paidPaise} paise, expected at least ${expectedPaise} paise`);
          return NextResponse.json({ error: 'Payment amount mismatch: Paid amount is less than expected advance amount' }, { status: 400 });
        }

        // Atomic deduplication via processed_events table keyed on razorpay_payment_id (BUG-05)
        const { error: processedEventErr } = await supabase
          .from('processed_events')
          .insert({
            razorpay_payment_id: rpPaymentId,
            booking_id: bookingId,
            source: 'webhook'
          });

        if (processedEventErr) {
          if (processedEventErr.code === '23505') {
            console.info(`[webhook] Payment ${rpPaymentId} already processed (deduped via processed_events).`);
            break;
          }
          console.warn('[webhook] processed_events insert warning:', processedEventErr.message);
        } else {
          lockedProcessedPaymentId = rpPaymentId;
        }

        // Check if this specific payment ID has already been recorded in payments table
        const { data: existingPayment } = await supabase
          .from('payments')
          .select('id')
          .eq('razorpay_payment_id', rpPaymentId)
          .maybeSingle();

        if (existingPayment) {
          console.info(`[webhook] Payment ${rpPaymentId} already recorded, skipping duplicate confirm.`);
          break;
        }

        // For ADVANCE payments, skip if the booking has already transitioned past PENDING_PAYMENT
        if (paymentKind === 'ADVANCE' && booking.booking_status !== 'PENDING_PAYMENT') {
          console.info(`[webhook] Booking ${bookingId} already confirmed for advance, skipping webhook confirm.`);
          break;
        }

        // Determine splits and target statuses
        let bookingStatus = 'PENDING';
        let paymentStatus = 'PARTIALLY_PAID';
        let escrowStatus = 'ADVANCE_HELD';

        const listingOwnerId = booking.listing?.owner_id || (Array.isArray(booking.listing) ? booking.listing[0]?.owner_id : null);
        const { data: ownerSettings } = listingOwnerId ? await supabase
          .from('user_settings')
          .select('auto_approve_bookings')
          .eq('user_id', listingOwnerId)
          .maybeSingle() : { data: null };

        const autoApprove = ownerSettings ? ownerSettings.auto_approve_bookings : false;

        if (paymentKind === 'ADVANCE') {
          // If remaining amount is 0 or payment covers the full invoice amount, then booking is paid in full
          const remainingAmount = booking.balance_handover_paise != null
            ? Number(booking.balance_handover_paise) / 100
            : Number(booking.remaining_amount || 0);
          const totalInvoicePaise = Number(booking.total_trip_paise ?? 0) > 0
            ? Number(booking.total_trip_paise) + Number(booking.deposit_paise ?? 0)
            : Math.round(Number(booking.total_amount || 0) * 100);
          const isPaidInFull = remainingAmount <= 0 || (totalInvoicePaise > 0 && (amount * 100) >= (totalInvoicePaise - 100));

          bookingStatus = 'CONFIRMED';
          if (isPaidInFull) {
            paymentStatus = 'PAID';
            escrowStatus = 'FULL_HELD';
          } else {
            paymentStatus = 'PARTIALLY_PAID';
            escrowStatus = 'ADVANCE_HELD';
          }
        } else if (paymentKind === 'FINAL' || paymentKind === 'SECURITY_DEPOSIT') {
          bookingStatus = 'IN_USE';
          paymentStatus = 'PAID';
          escrowStatus = 'FULL_HELD';
        }

        // Execute atomic stored procedure
        const { data: rpcResult, error: rpcError } = await supabase.rpc('confirm_payment_and_booking', {
          p_booking_id: bookingId,
          p_payment_id: rpPaymentId,
          p_razorpay_order_id: rpOrderId,
          p_amount: amount,
          p_payment_kind: paymentKind,
          p_escrow_status: escrowStatus,
          p_payment_status: paymentStatus,
          p_status: bookingStatus,
          p_booking_status: bookingStatus
        });

        if (rpcError || (rpcResult && !rpcResult.success)) {
          console.error('[webhook] confirm_payment_and_booking RPC failed:', rpcError || rpcResult);
          throw new Error('Database transaction split failed');
        }

        console.info(`[webhook] Captured payment applied successfully for booking ${bookingId}`);

        // Insert authoritative notifications for owner and renter
        try {
          const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
          const listingTitle = listingObj?.title || 'Rental Vehicle';
          const ownerId = listingObj?.owner_id;
          const formattedAmount = Number(amount).toLocaleString('en-IN');

          const notifs: any[] = [];
          if (ownerId) {
            const ownerMsg = bookingStatus === 'PENDING'
              ? `Advance payment of ₹${formattedAmount} received for "${listingTitle}". Action required: Please accept or decline within 24 hours.`
              : `Booking confirmed for "${listingTitle}". Prepare item for handover.`;
            notifs.push({
              user_id: ownerId,
              title: bookingStatus === 'PENDING' ? 'GoRentls: Booking Request Received — Action Required' : 'GoRentls: Booking Confirmed',
              message: ownerMsg,
              type: 'BOOKING',
              is_read: false,
              created_at: new Date().toISOString()
            });
          }

          if (booking.renter_id) {
            const renterMsg = bookingStatus === 'PENDING'
              ? `Your advance payment of ₹${formattedAmount} for "${listingTitle}" has been received. Awaiting owner review.`
              : `Your booking for "${listingTitle}" is confirmed!`;
            notifs.push({
              user_id: booking.renter_id,
              title: bookingStatus === 'PENDING' ? 'GoRentls: Booking Request Sent' : 'GoRentls: Booking Confirmed',
              message: renterMsg,
              type: 'BOOKING',
              is_read: false,
              created_at: new Date().toISOString()
            });
          }

          if (notifs.length > 0) {
            await supabase.from('notifications').insert(notifs);
          }
        } catch (notifErr: any) {
          console.warn('[webhook] Failed to insert booking notifications:', notifErr?.message || notifErr);
        }

        // Trigger automated PDF invoice generation & uploading asynchronously
        try {
          await supabase.from('invoice_generation_jobs').insert({
            booking_id: bookingId,
            status: 'PENDING'
          });
        } catch (invoiceErr: any) {
          console.error(`[webhook] Automated invoice generation enqueue failed for booking ${bookingId}:`, invoiceErr.message);
        }
        break;
      }

      case 'payment.failed': {
        const failedPayment = payload.payload?.payment?.entity;
        const failedOrderId = failedPayment?.order_id;

        if (!failedOrderId) {
          console.warn('[webhook] payment.failed: missing order_id in payload');
          break;
        }

        // Look up booking by Razorpay order ID
        const { data: failedBooking, error: failedLookupError } = await supabase
          .from('bookings')
          .select('id, status, booking_status, renter_id')
          .eq('razorpay_order_id', failedOrderId)
          .maybeSingle();

        if (failedLookupError || !failedBooking) {
          console.warn('[webhook] payment.failed: no booking found for order_id', failedOrderId);
          break;
        }

        // Safety guard: never cancel an already-confirmed/approved booking
        if (failedBooking.status !== 'PENDING_PAYMENT' && failedBooking.booking_status !== 'PENDING_PAYMENT') {
          console.log('[webhook] payment.failed: booking already in status',
            failedBooking.status, '— skipping cancel');
          break;
        }

        const { data: cancelledRows, error: cancelError } = await supabase
          .from('bookings')
          .update({
            status: 'CANCELLED',
            booking_status: 'CANCELLED',
            cancellation_reason: 'PAYMENT_FAILED',
            updated_at: new Date().toISOString()
          })
          .eq('id', failedBooking.id)
          .eq('status', 'PENDING_PAYMENT')  // Atomic guard
          .select('id');

        if (cancelError) {
          console.error('[CRITICAL_ALERT] payment.failed: could not cancel booking', {
            bookingId: failedBooking.id,
            orderId: failedOrderId,
            error: cancelError.message
          });
        } else if (!cancelledRows || cancelledRows.length === 0) {
          console.warn('[webhook] payment.failed: 0-row CAS miss — booking status changed concurrently', {
            bookingId: failedBooking.id,
            orderId: failedOrderId
          });
        } else {
          console.log('[webhook] payment.failed → booking CANCELLED', {
            bookingId: failedBooking.id,
            orderId: failedOrderId
          });
        }
        break;
      }

      case 'payout.processed': {
        const payoutEntity = payload.payload.payout.entity;
        const rpPayoutId = payoutEntity.id;
        let bookingId = payoutEntity.notes?.booking_id;

        if (!bookingId) {
          // Resolve booking_id from payouts table
          const { data: payoutRec } = await supabase
            .from('payouts')
            .select('booking_id')
            .eq('rp_payout_id', rpPayoutId)
            .maybeSingle();
            
          bookingId = payoutRec?.booking_id;
        }

        if (bookingId) {
          const { error: rpcError } = await supabase.rpc('process_payout_success', {
            p_booking_id: bookingId,
            p_rp_payout_id: rpPayoutId
          });

          if (rpcError) {
            console.error(`[CRITICAL_ALERT] process_payout_success RPC failed for booking ${bookingId}:`, rpcError);
            throw new Error('Payout split transition failed');
          }

          console.info(`[webhook] Processed payout success splits for booking ${bookingId}`);
        } else {
          console.warn(`[CRITICAL_ALERT] Could not resolve booking ID for payout.processed event: ${rpPayoutId}`);
        }
        break;
      }

      case 'payout.failed': {
        const payoutEntity = payload.payload.payout.entity;
        const rpPayoutId = payoutEntity.id;
        const reason = payoutEntity.status_details?.reason || 'RazorpayX internal failure';

        const { error: updateError } = await supabase
          .from('payouts')
          .update({ status: 'FAILED', failure_reason: reason })
          .eq('rp_payout_id', rpPayoutId);

        if (updateError) {
          console.error(`[CRITICAL_ALERT] Failed to update payout failure details for ${rpPayoutId}:`, updateError);
        } else {
          console.info(`[webhook] Recorded payout failure for ${rpPayoutId}: ${reason}`);
        }
        break;
      }

      case 'refund.processed': {
        const refundEntity = payload.payload?.refund?.entity;
        const rpRefundId = typeof refundEntity?.id === 'string' ? refundEntity.id.trim() : '';
        const rpPaymentId = typeof refundEntity?.payment_id === 'string' ? refundEntity.payment_id.trim() : '';
        const bookingId = typeof refundEntity?.notes?.booking_id === 'string' ? refundEntity.notes.booking_id.trim() : '';
        const currency = typeof refundEntity?.currency === 'string' ? refundEntity.currency.trim().toUpperCase() : '';
        const amountPaise = refundEntity?.amount;

        if (!rpRefundId || !rpPaymentId || currency !== 'INR' || typeof amountPaise !== 'number' || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
          console.error('[CRITICAL_ALERT] Invalid refund.processed webhook payload identity fields', {
            rpRefundId: rpRefundId || null,
            rpPaymentId: rpPaymentId || null,
            currency: currency || null,
          });
          throw new Error('Invalid refund.processed webhook payload');
        }

        // Bind strictly by unique provider refund ID — never update by booking_id + payment_id alone
        const { data: outboxRow, error: lookupErr } = await supabase
          .from('refund_outbox')
          .select('*')
          .eq('rp_refund_id', rpRefundId)
          .maybeSingle();

        if (lookupErr) {
          console.error(`[CRITICAL_ALERT] Failed to lookup refund_outbox for rp_refund_id=${rpRefundId}:`, lookupErr);
          throw lookupErr;
        }

        if (!outboxRow) {
          // Arrived before worker persisted rp_refund_id; do NOT mutate unrelated rows by booking/payment
          console.warn(`[webhook] refund.processed for rp_refund_id=${rpRefundId} has no bound refund_outbox row yet; deferring to worker reconciliation.`);
          return NextResponse.json({
            success: true,
            reconciled: false,
            reason: 'REFUND_OUTBOX_NOT_BOUND_YET',
          });
        }

        const expectedPaise = Math.round(Number(outboxRow.amount) * 100);
        if (
          outboxRow.payment_id !== rpPaymentId ||
          expectedPaise !== amountPaise ||
          (bookingId && outboxRow.booking_id !== bookingId)
        ) {
          console.error(`[CRITICAL_ALERT] refund.processed mismatch for rp_refund_id=${rpRefundId}`, {
            outboxId: outboxRow.id,
            bookingMatch: !bookingId || outboxRow.booking_id === bookingId,
            paymentMatch: outboxRow.payment_id === rpPaymentId,
            amountMatch: expectedPaise === amountPaise,
          });
          throw new Error(`Webhook refund.processed obligation mismatch for ${rpRefundId}`);
        }

        if (outboxRow.status === 'COMPLETED') {
          console.info(`[webhook] Duplicate refund.processed ignored; outbox ${outboxRow.id} already COMPLETED.`);
          break;
        }

        if (outboxRow.status !== 'PENDING') {
          // Active worker claim (PROCESSING) or manual review quarantine (FAILED) — never overwrite
          console.info(`[webhook] refund.processed deferred for outbox ${outboxRow.id} in status=${outboxRow.status}.`);
          break;
        }

        const claimToken = crypto.randomUUID();
        const claimNowMs = Date.now();
        const claimIso = new Date(claimNowMs).toISOString();
        const claimExpiresAt = new Date(claimNowMs + 10 * 60 * 1000).toISOString();

        const { data: claimedRows, error: claimErr } = await supabase
          .from('refund_outbox')
          .update({
            status: 'PROCESSING',
            claim_token: claimToken,
            claim_expires_at: claimExpiresAt,
            updated_at: claimIso,
          })
          .eq('id', outboxRow.id)
          .eq('status', 'PENDING')
          .eq('rp_refund_id', rpRefundId)
          .select('*');

        if (claimErr) {
          console.error(`[CRITICAL_ALERT] Webhook failed to claim refund_outbox ${outboxRow.id}:`, claimErr);
          throw claimErr;
        }

        if (!claimedRows || claimedRows.length === 0) {
          console.info(`[webhook] refund.processed skipped claim for outbox ${outboxRow.id}; worker owns row.`);
          break;
        }

        const claimed = claimedRows[0];
        const { data: finalizedRows, error: rpcErr } = await supabase.rpc(
          'finalize_refund_claim_and_split',
          {
            p_outbox_id: claimed.id,
            p_claim_token: claimToken,
            p_booking_id: claimed.booking_id,
            p_refund_amount: claimed.amount,
            p_reason: claimed.reason || 'Razorpay refund processed webhook',
            p_rp_refund_id: claimed.rp_refund_id,
          }
        );

        if (rpcErr) {
          console.error(`[CRITICAL_ALERT] Webhook finalize_refund_claim_and_split failed for outbox ${claimed.id}:`, rpcErr);
          throw rpcErr;
        }

        const outcomeRow = Array.isArray(finalizedRows) ? finalizedRows[0] : finalizedRows;
        if (!outcomeRow || outcomeRow.applied !== true) {
          const finReason = typeof outcomeRow?.reason === 'string' ? outcomeRow.reason : 'EMPTY_FINALIZER_RESPONSE';
          if (finReason === 'CLAIM_OWNERSHIP_LOST' || finReason === 'CLAIM_LEASE_EXPIRED') {
            console.warn(`[webhook] finalize_refund_claim_and_split skipped for outbox ${claimed.id}: ${finReason}`);
            break;
          }
          throw new Error(`Webhook finalize_refund_claim_and_split rejected outbox ${claimed.id}: ${finReason}`);
        }

        console.info(`[webhook] Finalized refund.processed via transactional RPC for outbox ${claimed.id} (${rpRefundId})`);
        break;
      }

      case 'refund.failed': {
        const refundEntity = payload.payload?.refund?.entity;
        const rpRefundId = typeof refundEntity?.id === 'string' ? refundEntity.id.trim() : '';
        const rpPaymentId = typeof refundEntity?.payment_id === 'string' ? refundEntity.payment_id.trim() : '';
        const bookingId = typeof refundEntity?.notes?.booking_id === 'string' ? refundEntity.notes.booking_id.trim() : '';
        const reason = refundEntity?.status_details?.reason || 'Razorpay internal refund failure';

        if (!rpRefundId || !rpPaymentId) {
          console.error('[CRITICAL_ALERT] Invalid refund.failed webhook payload missing id/payment_id');
          throw new Error('Invalid refund.failed webhook payload');
        }

        const { data: outboxRow, error: lookupErr } = await supabase
          .from('refund_outbox')
          .select('*')
          .eq('rp_refund_id', rpRefundId)
          .maybeSingle();

        if (lookupErr) {
          console.error(`[CRITICAL_ALERT] Failed to lookup refund_outbox for refund.failed ${rpRefundId}:`, lookupErr);
          throw lookupErr;
        }

        if (!outboxRow) {
          console.warn(`[webhook] refund.failed for unbound rp_refund_id=${rpRefundId}; ignoring without broad booking/payment update.`);
          break;
        }

        if (outboxRow.payment_id !== rpPaymentId || (bookingId && outboxRow.booking_id !== bookingId)) {
          console.error(`[CRITICAL_ALERT] refund.failed mismatch for rp_refund_id=${rpRefundId}`);
          throw new Error(`Webhook refund.failed obligation mismatch for ${rpRefundId}`);
        }

        // Never overwrite COMPLETED, active PROCESSING, or already-FAILED rows
        if (outboxRow.status !== 'PENDING') {
          console.info(`[webhook] refund.failed ignored for outbox ${outboxRow.id} in status=${outboxRow.status}.`);
          break;
        }

        const { error: outboxErr } = await supabase
          .from('refund_outbox')
          .update({
            status: 'FAILED',
            next_retry_at: null,
            last_error: `CRITICAL_MANUAL_REVIEW: webhook refund.failed: ${reason}`,
            updated_at: new Date().toISOString(),
          })
          .eq('id', outboxRow.id)
          .eq('status', 'PENDING')
          .eq('rp_refund_id', rpRefundId);

        if (outboxErr) {
          console.error(`[CRITICAL_ALERT] Failed to quarantine refund_outbox ${outboxRow.id} on refund.failed:`, outboxErr);
          throw outboxErr;
        }
        console.error(`[CRITICAL_ALERT] Quarantined PENDING refund_outbox ${outboxRow.id} (${rpRefundId}) on refund.failed: ${reason}`);
        break;
      }

      default:
        console.info(`[webhook] Unhandled event type ignored: ${eventType}`);
        break;
    }

    return NextResponse.json({ success: true });

  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Webhook crash: Unexpected crash in handler:', err);
    try {
      await releaseIdempotencyLocks();
    } catch (releaseErr) {
      console.error('[webhook] Failed to release idempotency locks after failure:', releaseErr);
    }
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
