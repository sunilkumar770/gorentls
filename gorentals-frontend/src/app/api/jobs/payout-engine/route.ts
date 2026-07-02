// src/app/api/jobs/payout-engine/route.ts
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute payout job.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

import { getRazorpayKeys } from '@/lib/razorpay';

function getRazorpayXCredentials() {
  const { keyId, keySecret } = getRazorpayKeys();
  const accountNumber = process.env.RAZORPAY_X_ACCOUNT_NUMBER?.trim().replace(/\\n/g, '').replace(/\\r/g, '');
  return { keyId, keySecret, accountNumber };
}

import { validateEnv } from '@/lib/validateEnv';

function validateRazorpayXConfig() {
  const { keyId, keySecret, accountNumber } = getRazorpayXCredentials();
  const isProd = process.env.NODE_ENV === 'production';
  const liveMode = process.env.RAZORPAY_LIVE_MODE === 'true';

  if (isProd) {
    if (!liveMode) {
      throw new Error('CRITICAL CONFIGURATION ERROR: RAZORPAY_LIVE_MODE must be enabled in production.');
    }
    if (keyId.startsWith('rzp_test_')) {
      throw new Error('CRITICAL CONFIGURATION ERROR: Test key ID detected in production environment.');
    }
    if (!accountNumber || accountNumber.startsWith('MOCK') || accountNumber.includes('demo') || accountNumber.includes('MOCK_ACC_NUM')) {
      throw new Error('CRITICAL CONFIGURATION ERROR: Invalid or mock RazorpayX account number in production.');
    }
  }
}

export async function POST(req: Request) {
  try {
    validateEnv('payout-engine');
    validateRazorpayXConfig();
    // 1. Authenticate the cron request
    const authHeader = req.headers.get('Authorization');
    const cronSecret = authHeader?.split(' ')[1] || req.headers.get('x-cron-secret');
    const expectedSecret = process.env.CRON_SECRET;

    if (!expectedSecret || cronSecret !== expectedSecret) {
      console.warn('[CRITICAL_ALERT] Payout Cron unauthorized access attempt blocked.');
      return new Response('Unauthorized', { status: 401 });
    }

    if (process.env.ENABLE_PAYOUTS === 'false') {
      console.warn('[payout-job] Payout engine is disabled by ENABLE_PAYOUTS feature flag.');
      return NextResponse.json({ success: true, message: 'Payout engine is disabled by feature flag' });
    }

    const supabase = getSupabaseAdminClient();

    // 2. Scan for RETURNED bookings whose dispute window has expired
    const { data: expiredBookings, error: bookingsErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(*)')
      .eq('booking_status', 'RETURNED')
      .in('escrow_status', ['ADVANCE_HELD', 'FULL_HELD'])
      .lt('dispute_window_ends_at', new Date().toISOString());

    if (bookingsErr) {
      console.error('[CRITICAL_ALERT] Payout Cron database error: Failed to fetch returned bookings:', bookingsErr);
      return NextResponse.json({ error: 'Database error fetching bookings' }, { status: 500 });
    }

    console.info(`[payout-job] Found ${expiredBookings?.length || 0} returned bookings ready for payout processing.`);

    // 3. For each booking, execute process_payout_split
    if (expiredBookings && expiredBookings.length > 0) {
      for (const booking of expiredBookings) {
        try {
          const ownerId = booking.listing.owner_id;
          
          // Calculate owner YTD payouts
          const { data: ytdData } = await supabase
            .from('payouts')
            .select('net_amount')
            .eq('owner_id', ownerId)
            .eq('status', 'SUCCESS')
            .gte('created_at', new Date(new Date().getFullYear(), 0, 1).toISOString());

          const ytdSum = ytdData ? ytdData.reduce((sum, p) => sum + Number(p.net_amount), 0) : 0;

          // Restrict process_payout_split to only execute if RAZORPAY_LIVE_MODE is true
          if (process.env.RAZORPAY_LIVE_MODE !== 'true') {
            console.warn(`[payout-job] Skipping process_payout_split RPC for booking ${booking.id} because RAZORPAY_LIVE_MODE is not true.`);
            continue;
          }

          // Call PostgreSQL procedure to split escrow, post ledger, and schedule payout
          const { error: rpcError } = await supabase.rpc('process_payout_split', {
            p_booking_id: booking.id,
            p_owner_annual_running: ytdSum
          });

          if (rpcError) {
            console.error(`[CRITICAL_ALERT] process_payout_split RPC failed for booking ${booking.id}:`, rpcError);
          } else {
            console.info(`[payout-job] Payout split processed and queued for booking ${booking.id}`);
          }
        } catch (splitErr: any) {
          console.error(`[CRITICAL_ALERT] Payout split error: Unexpected error processing split for booking ${booking.id}:`, splitErr.message);
        }
      }
    }

    // 4. Fetch PENDING payouts to execute transfers
    const { data: pendingPayouts, error: payoutsErr } = await supabase
      .from('payouts')
      .select('*')
      .eq('status', 'PENDING');

    if (payoutsErr) {
      console.error('[CRITICAL_ALERT] Payout Cron database error: Failed to fetch pending payouts:', payoutsErr);
      return NextResponse.json({ error: 'Database error fetching payouts' }, { status: 500 });
    }

    const { keyId, keySecret, accountNumber } = getRazorpayXCredentials();

    // 5. Execute pending payouts via RazorpayX
    if (pendingPayouts && pendingPayouts.length > 0) {
      for (const payout of pendingPayouts) {
        try {
          // Alert if payout has been pending for more than 48 hours
          const ageHours = (Date.now() - new Date(payout.created_at).getTime()) / (1000 * 60 * 60);
          if (ageHours > 48) {
            console.error(`[CRITICAL_ALERT] Payout pending for more than 48 hours: payout_id=${payout.id}, booking_id=${payout.booking_id}, amount=${payout.net_amount}, age_hours=${ageHours.toFixed(1)}`);
          }

          // Check if owner fund account exists and is valid
          if (!payout.fund_account_id || payout.fund_account_id === 'MOCK_ACCOUNT') {
            console.warn(`[payout-job] Payout ${payout.id} missing verified fund account. Skipping.`);
            continue;
          }

          if (!accountNumber || accountNumber.startsWith('MOCK')) {
            await supabase.from('payouts')
              .update({ 
                status: 'CONFIG_ERROR', 
                failure_reason: 'RAZORPAY_X_ACCOUNT_NUMBER not configured or is mock value',
                updated_at: new Date().toISOString()
              })
              .eq('id', payout.id);
            console.error(`[payout-job] CRITICAL CONFIG_ERROR: payout ${payout.id} aborted`);
            continue;
          }

          // A. Mark payout as PROCESSING to lock it and prevent double execution
          const { error: lockError } = await supabase
            .from('payouts')
            .update({ status: 'PROCESSING', updated_at: new Date().toISOString() })
            .eq('id', payout.id)
            .eq('status', 'PENDING'); // CAS (Compare and Swap) guarantee

          if (lockError) {
            console.warn(`[payout-job] Failed to lock payout ${payout.id} (possible concurrent execution). Skipping.`);
            continue;
          }

          let rpPayoutId = '';
          const narration = `GoRentls Payout ${payout.booking_id.substring(0, 8)}`;

          // B. Trigger RazorpayX transfer
          if (keyId === 'rzp_test_demo') {
            // Sandbox/Mock Mode
            rpPayoutId = `pout_mock_${payout.id.replace(/-/g, '').substring(0, 14)}`;
            console.info(`[payout-job] MOCK Payout initiated: payoutId=${payout.id} -> ${rpPayoutId}`);
          } else {
            // Production Real Transfer Call
            const amountINR = Number(payout.net_amount);
            const paise = Math.round(amountINR * 100);
            const mode = amountINR >= 200000 ? 'NEFT' : 'IMPS';

            const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
            
            const rzpXResponse = await fetch('https://api.razorpay.com/v1/payouts', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Payout-Idempotency': payout.id, // Payout UUID acts as idempotency key
                'Authorization': `Basic ${auth}`
              },
              body: JSON.stringify({
                account_number: accountNumber,
                fund_account_id: payout.fund_account_id,
                amount: paise,
                currency: 'INR',
                mode: mode,
                purpose: 'payout',
                reference_id: payout.id,
                narration: narration
              })
            });

            if (!rzpXResponse.ok) {
              const errBody = await rzpXResponse.text();
              throw new Error(`RazorpayX API returned status ${rzpXResponse.status}: ${errBody}`);
            }

            const resJson = await rzpXResponse.json();
            rpPayoutId = resJson.id;
            console.info(`[payout-job] Real RazorpayX Payout initiated successfully: ${rpPayoutId}`);
          }

          // C. Update Payout status to INITIATED
          await supabase
            .from('payouts')
            .update({
              status: 'INITIATED',
              rp_payout_id: rpPayoutId,
              last_retry_at: new Date().toISOString(),
              updated_at: new Date().toISOString()
            })
            .eq('id', payout.id);

        } catch (apiErr: any) {
          console.error(`[CRITICAL_ALERT] Payout execution failed for payout ${payout.id}:`, apiErr.message);
          
          // D. Handle failure and schedule retry with exponential backoff
          const nextRetry = payout.retry_count >= 5
            ? null
            : new Date(new Date().getTime() + Math.pow(2, payout.retry_count + 1) * 60 * 1000).toISOString();

          await supabase
            .from('payouts')
            .update({
              status: payout.retry_count >= 5 ? 'FAILED' : 'PENDING',
              retry_count: payout.retry_count + 1,
              next_retry_at: nextRetry,
              failure_reason: apiErr.message,
              updated_at: new Date().toISOString()
            })
            .eq('id', payout.id);
        }
      }
    }

    return NextResponse.json({ success: true, message: 'Payout engine execution complete' });

  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Payout engine crash: Unexpected error in payout engine route:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: err.message || 'Unexpected failure' }, { status: 500 });
  }
}
