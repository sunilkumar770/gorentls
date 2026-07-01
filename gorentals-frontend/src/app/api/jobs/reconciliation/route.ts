// src/app/api/jobs/reconciliation/route.ts
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Razorpay from 'razorpay';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute reconciliation job.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

import { getRazorpayKeys } from '@/lib/razorpay';
import { validateEnv } from '@/lib/validateEnv';

export async function POST(req: Request) {
  try {
    validateEnv('reconciliation');
    // 1. Authenticate cron request
    const authHeader = req.headers.get('Authorization');
    const cronSecret = authHeader?.split(' ')[1] || req.headers.get('x-cron-secret');
    const expectedSecret = process.env.CRON_SECRET;

    if (!expectedSecret || cronSecret !== expectedSecret) {
      console.warn('[CRITICAL_ALERT] Reconciliation Cron unauthorized access attempt blocked.');
      return new Response('Unauthorized', { status: 401 });
    }

    const supabase = getSupabaseAdminClient();
    const { keyId, keySecret } = getRazorpayKeys();
    const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });

    // 2. Fetch payments from the last 24 hours
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: payments, error: paymentsError } = await supabase
      .from('payments')
      .select('*')
      .gte('created_at', last24h);

    if (paymentsError) {
      console.error('[CRITICAL_ALERT] Reconciliation Cron database error: Failed to fetch payments:', paymentsError);
      return NextResponse.json({ error: 'Database error fetching payments' }, { status: 500 });
    }

    console.info(`[reconciliation-job] Auditing ${payments?.length || 0} recent payments...`);

    let checked = 0;
    let mismatches = 0;

    if (payments && payments.length > 0) {
      for (const payment of payments) {
        // Skip mock sandbox checkouts
        const isMock = payment.razorpay_payment_id?.startsWith('pay_sandbox_') || 
                       payment.razorpay_payment_id?.startsWith('pay_mock_') || 
                       payment.razorpay_payment_id?.startsWith('pay_smoke_test_');

        if (!payment.razorpay_payment_id || isMock) {
          continue;
        }

        checked++;

        try {
          // Fetch payment state from Razorpay Gateway
          const rzpPayment = await rzp.payments.fetch(payment.razorpay_payment_id);

          const dbAmount = Number(payment.amount);
          const gatewayAmount = Number(rzpPayment.amount) / 100;
          const dbStatus = payment.status ? payment.status.toUpperCase() : '';
          const gatewayStatus = rzpPayment.status ? rzpPayment.status.toUpperCase() : '';

          const amountMismatch = Math.abs(dbAmount - gatewayAmount) > 0.01;
          
          let statusMismatch = false;
          if (dbStatus === 'CAPTURED' && gatewayStatus !== 'CAPTURED' && gatewayStatus !== 'AUTHORIZED') {
            statusMismatch = true;
          } else if (dbStatus === 'FAILED' && (gatewayStatus === 'CAPTURED' || gatewayStatus === 'AUTHORIZED')) {
            statusMismatch = true;
          } else if (dbStatus !== 'CAPTURED' && dbStatus !== 'FAILED' && dbStatus !== gatewayStatus) {
            statusMismatch = true;
          }

          if (amountMismatch || statusMismatch) {
            mismatches++;
            console.warn(`[ALERT_MISMATCH] Reconciliation Audit Mismatch for payment ID ${payment.id} (${payment.razorpay_payment_id}): DB Amount: ₹${dbAmount}, Gateway Amount: ₹${gatewayAmount}; DB Status: ${dbStatus}, Gateway Status: ${gatewayStatus}`);
            
            // Record mismatch
            const { error: upsertError } = await supabase
              .from('payment_reconciliation_issues')
              .upsert({
                payment_id: payment.id,
                db_status: dbStatus,
                gateway_status: gatewayStatus,
                db_amount: dbAmount,
                gateway_amount: gatewayAmount,
                notes: `Automated audit mismatch. Amount mismatch: ${amountMismatch}, Status mismatch: ${statusMismatch}`
              }, {
                onConflict: 'payment_id'
              });

            if (upsertError) {
              console.error(`[CRITICAL_ALERT] Failed to record reconciliation issue for payment ${payment.id}:`, upsertError);
            }
          }
        } catch (gatewayErr: any) {
          console.error(`[CRITICAL_ALERT] Gateway API error in reconciliation for payment ${payment.razorpay_payment_id}:`, gatewayErr.message);
        }
      }
    }

    return NextResponse.json({ success: true, checked, mismatches });

  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Reconciliation job crash: Unexpected error in reconciliation route:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message || 'Unexpected failure' }, { status: 500 });
  }
}
