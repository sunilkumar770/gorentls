// src/app/api/jobs/reconciliation/route.ts
import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import Razorpay from 'razorpay';
import { verifyCronSecret } from '@/lib/cronAuth';

import { getRazorpayKeys } from '@/lib/razorpay';
import { validateEnv } from '@/lib/validateEnv';
import {
  evaluateReconciliationBatchItem,
  persistReconciliationBatchItem,
} from '@/services/payoutBatchReconciler';

export async function POST(req: Request) {
  try {
    validateEnv('reconciliation');
    // 1. Authenticate cron request using constant-time comparison (SEC-09)
    if (!verifyCronSecret(req)) {
      console.warn('[CRITICAL_ALERT] Reconciliation Cron unauthorized access attempt blocked.');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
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

          // Fetch ledger debit sum for this payment reference_id (Database.ledger_entry_paise comparison)
          const { data: ledgerRows, error: ledgerRowsErr } = await supabase
            .from('ledger_transactions')
            .select('amount')
            .eq('reference_id', payment.razorpay_payment_id)
            .eq('direction', 'DEBIT');

          if (ledgerRowsErr) {
            console.error(`[reconciliation-job] Failed to fetch ledger entries for payment ${payment.razorpay_payment_id}:`, ledgerRowsErr);
          }

          const ledgerSum = ledgerRows ? ledgerRows.reduce((sum, r) => sum + Number(r.amount), 0) : 0;
          const ledgerPaise = Math.round(ledgerSum * 100);
          const gatewayPaise = Number(rzpPayment.amount); // in paise

          const ledgerMismatch = Math.abs(ledgerPaise - gatewayPaise) > 0;

          if (amountMismatch || statusMismatch || ledgerMismatch) {
            mismatches++;
            console.warn(`[ALERT_MISMATCH] Reconciliation Audit Mismatch for payment ID ${payment.id} (${payment.razorpay_payment_id}): DB Amount: ₹${dbAmount}, Gateway Amount: ₹${gatewayAmount}; DB Status: ${dbStatus}, Gateway Status: ${gatewayStatus}; Ledger Sum: ${ledgerSum} (Paise: ${ledgerPaise}), Gateway Paise: ${gatewayPaise}`);
            
            // Record mismatch
            const { error: upsertError } = await supabase
              .from('payment_reconciliation_issues')
              .upsert({
                payment_id: payment.id,
                db_status: dbStatus,
                gateway_status: gatewayStatus,
                db_amount: dbAmount,
                gateway_amount: gatewayAmount,
                notes: `Automated audit mismatch. Amount mismatch: ${amountMismatch}, Status mismatch: ${statusMismatch}, Ledger mismatch: ${ledgerMismatch} (Ledger: ${ledgerPaise} paise, Gateway: ${gatewayPaise} paise)`
              }, {
                onConflict: 'payment_id'
              });

            if (upsertError) {
              console.error(`[CRITICAL_ALERT] Failed to record reconciliation issue for payment ${payment.id}:`, upsertError);
            }

            // PagerDuty Alerting
            if (ledgerMismatch) {
              const delta = Math.abs(ledgerPaise - gatewayPaise);
              if (delta > 0) {
                await triggerPagerDutyAlert(payment.id, delta);
              }
            }
          }
        } catch (gatewayErr: any) {
          console.error(`[CRITICAL_ALERT] Gateway API error in reconciliation for payment ${payment.razorpay_payment_id}:`, gatewayErr.message);
        }
      }
    }

    // Fetch and send Slack alerts for new/unnotified mismatches
    const { data: unsentIssues } = await supabase
      .from('payment_reconciliation_issues')
      .select('*')
      .is('alert_sent_at', null);

    if (unsentIssues && unsentIssues.length > 0) {
      await sendReconciliationAlert(unsentIssues, supabase);
    }

    // 3. Ledger imbalance audit check
    let ledgerImbalanceCount = 0;
    try {
      const { data: imbalances, error: ledgerErr } = await supabase.rpc('check_ledger_imbalances');
      if (ledgerErr) {
        console.error('[CRITICAL_ALERT] Ledger audit failed: check_ledger_imbalances RPC returned error:', ledgerErr);
      } else if (imbalances && imbalances.length > 0) {
        ledgerImbalanceCount = imbalances.length;
        console.error(`[CRITICAL_ALERT] LEDGER IMBALANCE DETECTED: Found ${imbalances.length} unbalanced booking(s).`);
        await sendLedgerImbalanceAlert(imbalances);
      }
    } catch (auditErr: any) {
      console.error('[CRITICAL_ALERT] Ledger audit crashed unexpectedly:', auditErr.message);
    }

    // 4. [P2-02] Process Payout Reconciliation Batches with 3-Way Zero-Paise Invariant
    let reconBatchesProcessed = 0;
    let reconHoldCount = 0;
    try {
      const batchId = `recon_batch_${Date.now()}`;
      const { data: eligibleBookings } = await supabase
        .from('bookings')
        .select(`
          id,
          total_amount,
          rental_amount,
          deposit_amount,
          security_deposit,
          status
        `)
        .in('status', ['COMPLETED', 'CONFIRMED', 'ACTIVE'])
        .limit(50);

      if (eligibleBookings && eligibleBookings.length > 0) {
        for (const bk of eligibleBookings) {
          reconBatchesProcessed++;
          const grossPaise = Math.round(Number(bk.total_amount || 0) * 100);
          const rentalPaise = Math.round(Number(bk.rental_amount || 0) * 100);
          const depositPaise = Math.round(Number(bk.security_deposit || bk.deposit_amount || 0) * 100);
          const platformFeePaise = Math.round(rentalPaise * 0.10);
          const platformFeeGstPaise = Math.round(platformFeePaise * 0.18);
          const tds194oPaise = Math.round(rentalPaise * 0.01);
          const tcsGstPaise = 0;
          const netStoreSettlementPaise = grossPaise - (platformFeePaise + platformFeeGstPaise + tds194oPaise + tcsGstPaise + depositPaise);

          const reconItem = {
            bookingId: bk.id,
            settlementSeq: 1,
            ruleVersionId: 'v1_standard',
            grossPaise,
            netStoreSettlementPaise,
            tds194oPaise,
            tcsGstPaise,
            platformFeePaise,
            platformFeeGstPaise,
            refundableDepositPaise: depositPaise,
          };

          const evaluation = evaluateReconciliationBatchItem(reconItem);
          if (evaluation.reconStatus === 'RECON_MISMATCH_HOLD') {
            reconHoldCount++;
            console.warn(`[P0_RECON_MISMATCH] Circuit-breaker hold for booking ${bk.id}: ${evaluation.errorReason}`);
          }

          await persistReconciliationBatchItem(batchId, reconItem, evaluation);
        }
      }
    } catch (batchErr: any) {
      console.error('[reconciliation-job] Error processing payout reconciliation batches:', batchErr.message);
    }

    return NextResponse.json({
      success: true,
      checked,
      mismatches,
      ledgerImbalanceCount,
      reconBatchesProcessed,
      reconHoldCount,
    });

  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Reconciliation job crash: Unexpected error in reconciliation route:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message || 'Unexpected failure' }, { status: 500 });
  }
}

async function sendReconciliationAlert(issues: any[], supabase: any) {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url || issues.length === 0) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `🚨 *GoRentls Reconciliation Alert* — ${issues.length} mismatch(es) detected`,
        attachments: issues.slice(0, 5).map(i => ({
          color: 'danger',
          text: `ID: ${i.payment_id} | DB: ${i.db_status}/₹${i.db_amount} | Gateway: ${i.gateway_status}/₹${i.gateway_amount}`
        }))
      })
    });
    
    const ids = issues.map(i => i.payment_id);
    await supabase.from('payment_reconciliation_issues')
      .update({ alert_sent_at: new Date().toISOString() })
      .in('payment_id', ids)
      .is('alert_sent_at', null);
  } catch (alertErr) {
    console.error('[reconciliation-job] Failed to send Slack alert:', alertErr);
  }
}

async function sendLedgerImbalanceAlert(imbalances: any[]) {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url || imbalances.length === 0) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `🚨 *CRITICAL LEDGER IMBALANCE ALERT* — Principal Payment Engineer Attention Required!\nFound *${imbalances.length}* unbalanced booking(s) in the double-entry ledger.`,
        attachments: imbalances.slice(0, 5).map(i => ({
          color: 'danger',
          text: `Booking ID: ${i.booking_id} | Balance Discrepancy: ₹${i.total_balance}`
        }))
      })
    });
  } catch (alertErr) {
    console.error('[reconciliation-job] Failed to send Slack ledger imbalance alert:', alertErr);
  }
}

async function triggerPagerDutyAlert(paymentId: string, delta: number) {
  const integrationKey = process.env.PAGERDUTY_INTEGRATION_KEY;
  if (!integrationKey) {
    console.warn('[reconciliation-job] PagerDuty integration key not set. Skipping PagerDuty alert.');
    return;
  }

  try {
    await fetch('https://events.pagerduty.com/v2/enqueue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routing_key: integrationKey,
        event_action: 'trigger',
        payload: {
          summary: `CRITICAL RECONCILIATION LEAK: Payment ID ${paymentId} has ledger variance of ${delta} paise`,
          source: 'gorentls-reconciliation',
          severity: 'critical',
          component: 'payout-engine',
          custom_details: {
            payment_id: paymentId,
            delta_paise: delta
          }
        }
      })
    });
    console.info(`[reconciliation-job] PagerDuty alert successfully triggered for payment ID ${paymentId}`);
  } catch (err) {
    console.error('[reconciliation-job] Failed to send PagerDuty alert:', err);
  }
}
