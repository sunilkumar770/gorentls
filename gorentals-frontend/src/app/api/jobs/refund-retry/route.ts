// src/app/api/jobs/refund-retry/route.ts
import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import Razorpay from 'razorpay';
import { verifyCronSecret } from '@/lib/cronAuth';

import { getRazorpayKeys } from '@/lib/razorpay';
import { validateEnv } from '@/lib/validateEnv';

async function handleRefundRetry(req: Request) {
  try {
    // 1. Authenticate cron call FIRST using constant-time comparison (SEC-09, F-08)
    if (!verifyCronSecret(req)) {
      console.warn('[CRITICAL_ALERT] Refund Cron unauthorized access attempt blocked.');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    validateEnv('refund-retry');

    if (process.env.ENABLE_REFUNDS !== 'true') {
      console.warn('[refund-job] Refund engine is disabled by ENABLE_REFUNDS feature flag.');
      return NextResponse.json({ success: true, message: 'Refund engine is disabled by feature flag' });
    }

    const supabase = getSupabaseAdminClient();

    // 2. Fetch pending outbox refunds whose retry window has arrived
    const { data: pendingRefunds, error: fetchError } = await supabase
      .from('refund_outbox')
      .select('*')
      .eq('status', 'PENDING')
      .lte('next_retry_at', new Date().toISOString())
      .limit(10);

    if (fetchError) {
      console.error('[CRITICAL_ALERT] Refund Cron database error: Failed to fetch pending refunds:', fetchError);
      return NextResponse.json({ error: 'Database error fetching refunds' }, { status: 500 });
    }

    console.info(`[refund-job] Found ${pendingRefunds?.length || 0} refunds ready for retry processing.`);

    const { keyId, keySecret } = getRazorpayKeys();
    const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });

    // 3. Process each refund
    if (pendingRefunds && pendingRefunds.length > 0) {
      for (const refund of pendingRefunds) {
        try {
          // A. Mark outbox entry as PROCESSING to lock it and guarantee single run (CAS)
          const { data: lockedRows, error: lockError } = await supabase
            .from('refund_outbox')
            .update({ status: 'PROCESSING', updated_at: new Date().toISOString() })
            .eq('id', refund.id)
            .eq('status', 'PENDING')
            .select('id');

          if (lockError || !lockedRows || lockedRows.length === 0) {
            console.warn(`[refund-job] Failed to lock refund outbox entry ${refund.id}. Skipping.`);
            continue;
          }

          let rpRefundId = refund.rp_refund_id || '';

          // B. Trigger Razorpay Refund API call only if not already initiated/persisted
          if (!rpRefundId) {
            if (keyId === 'rzp_test_demo') {
              // Mock Mode
              rpRefundId = `ref_mock_${refund.id.replace(/-/g, '').substring(0, 14)}`;
              console.info(`[refund-job] MOCK Refund processed: refundId=${refund.id} -> ${rpRefundId}`);
            } else {
              // Production Real Refund
              const amountINR = Number(refund.amount);
              const amountPaise = Math.round(amountINR * 100);

              // Initialize refund with receipt idempotency
              const refundRes = await rzp.payments.refund(refund.payment_id, {
                amount: amountPaise,
                speed: 'optimum',
                receipt: `refund_${refund.id}`.slice(0, 40),
                notes: {
                  outbox_id: refund.id,
                  booking_id: refund.booking_id,
                  reason: refund.reason || 'Booking cancellation',
                },
              });

              rpRefundId = refundRes.id;
              console.info(`[refund-job] Real Razorpay Refund initiated: ${rpRefundId}`);
            }

            // Persist rp_refund_id immediately so subsequent retries never double-refund
            const { error: persistRefundErr } = await supabase
              .from('refund_outbox')
              .update({ rp_refund_id: rpRefundId, updated_at: new Date().toISOString() })
              .eq('id', refund.id);

            if (persistRefundErr) {
              console.error(
                `[CRITICAL_ALERT] Razorpay refund ${rpRefundId} succeeded but failed to persist on outbox ${refund.id}:`,
                persistRefundErr
              );
              throw new Error(
                `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} initiated but rp_refund_id failed to persist`
              );
            }
          } else {
            console.info(
              `[refund-job] Reusing persisted rp_refund_id=${rpRefundId} for outbox ${refund.id}; skipping Razorpay API call.`
            );
          }

          // C. Call DB stored procedure process_refund_split to execute splits and post ledger entries
          const { error: rpcError } = await supabase.rpc('process_refund_split', {
            p_booking_id: refund.booking_id,
            p_refund_amount: Number(refund.amount),
            p_reason: refund.reason || 'Cancelled booking',
            p_rp_refund_id: rpRefundId,
          });

          if (rpcError) {
            console.error(`[CRITICAL_ALERT] process_refund_split RPC failed for booking ${refund.booking_id}:`, rpcError);
            throw rpcError; // force backoff retry
          }

          // D. Mark outbox entry as COMPLETED
          await supabase
            .from('refund_outbox')
            .update({
              status: 'COMPLETED',
              updated_at: new Date().toISOString(),
            })
            .eq('id', refund.id);

        } catch (apiErr: any) {
          console.error(`[CRITICAL_ALERT] Refund processing failed for outbox ${refund.id}:`, apiErr.message);

          // E. Implement exponential backoff schedule (halt immediately on unpersisted live refund)
          const retryCount = refund.retry_count || 0;
          const mustHaltRetries =
            retryCount >= 5 || String(apiErr?.message || '').startsWith('CRITICAL_MANUAL_REVIEW');

          if (mustHaltRetries) {
            console.error(
              `[CRITICAL_ALERT] Refund halted (FAILED): outbox_id=${refund.id}, booking_id=${refund.booking_id}, payment_id=${refund.payment_id}, amount=${refund.amount}.`
            );
          }

          const nextRetry = mustHaltRetries
            ? null
            : new Date(Date.now() + Math.pow(2, retryCount + 1) * 60 * 1000).toISOString();

          await supabase
            .from('refund_outbox')
            .update({
              status: mustHaltRetries ? 'FAILED' : 'PENDING',
              retry_count: retryCount + 1,
              next_retry_at: nextRetry,
              last_error: apiErr.message,
              updated_at: new Date().toISOString(),
            })
            .eq('id', refund.id);
        }
      }
    }

    return NextResponse.json({ success: true, message: 'Refund retry processing complete' });

  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Refund retry crash: Unexpected error in refund retry route:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return handleRefundRetry(req);
}

export async function POST(req: Request) {
  return handleRefundRetry(req);
}
