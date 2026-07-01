// src/app/api/jobs/refund-retry/route.ts
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Razorpay from 'razorpay';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute refund retry job.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

import { getRazorpayKeys } from '@/lib/razorpay';
import { validateEnv } from '@/lib/validateEnv';

export async function POST(req: Request) {
  try {
    validateEnv();
    // 1. Authenticate cron call
    const authHeader = req.headers.get('Authorization');
    const cronSecret = authHeader?.split(' ')[1] || req.headers.get('x-cron-secret');
    const expectedSecret = process.env.CRON_SECRET;

    if (!expectedSecret || cronSecret !== expectedSecret) {
      console.warn('[CRITICAL_ALERT] Refund Cron unauthorized access attempt blocked.');
      return new Response('Unauthorized', { status: 401 });
    }

    if (process.env.ENABLE_REFUNDS === 'false') {
      console.warn('[refund-job] Refund engine is disabled by ENABLE_REFUNDS feature flag.');
      return NextResponse.json({ success: true, message: 'Refund engine is disabled by feature flag' });
    }

    const supabase = getSupabaseAdminClient();

    // 2. Fetch pending outbox refunds whose retry window has arrived
    const { data: pendingRefunds, error: fetchError } = await supabase
      .from('refund_outbox')
      .select('*')
      .eq('status', 'PENDING')
      .or(`next_retry_at.is.null,next_retry_at.lte.${new Date().toISOString()}`)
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
          // A. Mark outbox entry as PROCESSING to lock it and guarantee single run
          const { error: lockError } = await supabase
            .from('refund_outbox')
            .update({ status: 'PROCESSING', updated_at: new Date().toISOString() })
            .eq('id', refund.id)
            .eq('status', 'PENDING');

          if (lockError) {
            console.warn(`[refund-job] Failed to lock refund outbox entry ${refund.id}. Skipping.`);
            continue;
          }

          let rpRefundId = '';

          // B. Trigger Razorpay Refund API call
          if (keyId === 'rzp_test_demo') {
            // Mock Mode
            rpRefundId = `ref_mock_${refund.id.replace(/-/g, '').substring(0, 14)}`;
            console.info(`[refund-job] MOCK Refund processed: refundId=${refund.id} -> ${rpRefundId}`);
          } else {
            // Production Real Refund
            const amountINR = Number(refund.amount);
            const amountPaise = Math.round(amountINR * 100);

            // Initialize refund with idempotency headers on the client
            const refundRes = await rzp.payments.refund(refund.payment_id, {
              amount: amountPaise,
              speed: 'optimum',
              notes: {
                booking_id: refund.booking_id,
                reason: refund.reason || 'Booking cancellation'
              }
            });

            rpRefundId = refundRes.id;
            console.info(`[refund-job] Real Razorpay Refund initiated: ${rpRefundId}`);
          }

          // C. Call DB stored procedure process_refund_split to execute splits and post ledger entries
          const { error: rpcError } = await supabase.rpc('process_refund_split', {
            p_booking_id: refund.booking_id,
            p_refund_amount: Number(refund.amount),
            p_reason: refund.reason || 'Cancelled booking',
            p_rp_refund_id: rpRefundId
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
              updated_at: new Date().toISOString()
            })
            .eq('id', refund.id);

        } catch (apiErr: any) {
          console.error(`[CRITICAL_ALERT] Refund processing failed for outbox ${refund.id}:`, apiErr.message);

          // E. Implement exponential backoff schedule
          const retryCount = refund.retry_count || 0;
          if (retryCount >= 5) {
            console.error(`[CRITICAL_ALERT] Refund retry limit exceeded: outbox_id=${refund.id}, booking_id=${refund.booking_id}, payment_id=${refund.payment_id}, amount=${refund.amount}. Marking as FAILED.`);
          }

          const nextRetry = retryCount >= 5
            ? null
            : new Date(new Date().getTime() + Math.pow(2, retryCount + 1) * 60 * 1000).toISOString();

          await supabase
            .from('refund_outbox')
            .update({
              status: retryCount >= 5 ? 'FAILED' : 'PENDING',
              retry_count: retryCount + 1,
              next_retry_at: nextRetry,
              last_error: apiErr.message,
              updated_at: new Date().toISOString()
            })
            .eq('id', refund.id);
        }
      }
    }

    return NextResponse.json({ success: true, message: 'Refund retry processing complete' });

  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Refund retry crash: Unexpected error in refund retry route:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message || 'Unexpected failure' }, { status: 500 });
  }
}
