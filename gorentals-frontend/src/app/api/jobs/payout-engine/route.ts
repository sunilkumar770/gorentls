// src/app/api/jobs/payout-engine/route.ts
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyCronSecret } from '@/lib/cronAuth';
import { getRazorpayKeys } from '@/lib/razorpay';
import { getIndianFinancialYearStartIso } from '@/lib/pricing';
import { validateEnv } from '@/lib/validateEnv';

const BATCH_SIZE = 10;
const TIME_BUDGET_MS = 45_000;
const STALE_PROCESSING_MS = 10 * 60 * 1000;
const MAX_FAILURE_REASON_LEN = 255;

type WorkerOutcome = 'disabled' | 'no_work' | 'success' | 'partial_failure' | 'failure';

interface WorkerCounts {
  selected: number;
  succeeded: number;
  failed: number;
  skipped: number;
  reclaimed: number;
}

function truncateReason(reason: string): string {
  return reason.length > MAX_FAILURE_REASON_LEN
    ? reason.slice(0, MAX_FAILURE_REASON_LEN)
    : reason;
}

function buildWorkerResponse(
  outcome: WorkerOutcome,
  message: string,
  counts: WorkerCounts,
  oldestDueAgeMs: number | null,
  timeBudgetExceeded: boolean
) {
  const success = outcome !== 'partial_failure' && outcome !== 'failure';
  const status = outcome === 'partial_failure' ? 207 : outcome === 'failure' ? 500 : 200;
  return NextResponse.json(
    {
      success,
      outcome,
      message,
      ...counts,
      oldest_due_age_ms: oldestDueAgeMs,
      time_budget_exceeded: timeBudgetExceeded,
    },
    { status }
  );
}

function computeOldestDueAgeMs(
  nowMs: number,
  staleRows: Array<{ updated_at?: string | null }>,
  pendingRows: Array<{ next_retry_at?: string | null; scheduled_at?: string | null; created_at?: string | null }>
): number | null {
  let oldest: number | null = null;
  const record = (ts?: string | null) => {
    if (!ts) return;
    const ms = Date.parse(ts);
    if (!Number.isFinite(ms)) return;
    const age = Math.max(0, nowMs - ms);
    oldest = oldest === null ? age : Math.max(oldest, age);
  };
  for (const row of staleRows) record(row.updated_at);
  for (const row of pendingRows) record(row.next_retry_at ?? row.scheduled_at ?? row.created_at);
  return oldest;
}

function resolveOutcome(counts: WorkerCounts, splitFailures: number): WorkerOutcome {
  const totalFailed = counts.failed + splitFailures;
  if (totalFailed > 0 && counts.succeeded > 0) return 'partial_failure';
  if (totalFailed > 0) return 'failure';
  if (counts.succeeded > 0) return 'success';
  return 'no_work';
}

function getRazorpayXCredentials() {
  const { keyId, keySecret } = getRazorpayKeys();
  const accountNumber = process.env.RAZORPAY_X_ACCOUNT_NUMBER?.trim().replace(/\\n/g, '').replace(/\\r/g, '');
  return { keyId, keySecret, accountNumber };
}

function validateRazorpayXConfig() {
  const { keyId, accountNumber } = getRazorpayXCredentials();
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

async function handlePayoutEngine(req: Request) {
  const startedAt = Date.now();
  const counts: WorkerCounts = {
    selected: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    reclaimed: 0,
  };
  let oldestDueAgeMs: number | null = null;
  let timeBudgetExceeded = false;
  let splitFailures = 0;

  try {
    // 1. Authenticate the cron request FIRST using constant-time comparison (SEC-09, F-08)
    if (!verifyCronSecret(req)) {
      console.warn('[CRITICAL_ALERT] Payout Cron unauthorized access attempt blocked.');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    validateEnv('payout-engine');

    // 2. Fail-closed feature flag check BEFORE provider config validation or DB init
    if (process.env.ENABLE_PAYOUTS !== 'true') {
      console.warn('[payout-job] Payout engine is disabled by ENABLE_PAYOUTS feature flag.');
      return buildWorkerResponse(
        'disabled',
        'Payout engine is disabled by feature flag',
        counts,
        null,
        false
      );
    }

    validateRazorpayXConfig();

    const supabase = getSupabaseAdminClient();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const staleCutoffIso = new Date(nowMs - STALE_PROCESSING_MS).toISOString();

    // 3. Scan for RETURNED bookings whose dispute window has expired (bounded, oldest-first)
    const { data: expiredBookings, error: bookingsErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(*)')
      .eq('booking_status', 'RETURNED')
      .in('escrow_status', ['ADVANCE_HELD', 'FULL_HELD'])
      .lt('dispute_window_ends_at', nowIso)
      .order('dispute_window_ends_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(BATCH_SIZE);

    if (bookingsErr) {
      console.error('[CRITICAL_ALERT] Payout Cron database error: Failed to fetch returned bookings:', bookingsErr);
      return NextResponse.json(
        { error: 'Database error fetching bookings', success: false, outcome: 'failure' },
        { status: 500 }
      );
    }

    console.info(`[payout-job] Found ${expiredBookings?.length || 0} returned bookings ready for payout processing.`);

    // 4. For each booking, execute process_payout_split
    if (expiredBookings && expiredBookings.length > 0) {
      for (const booking of expiredBookings) {
        if (Date.now() - startedAt >= TIME_BUDGET_MS) {
          timeBudgetExceeded = true;
          break;
        }
        try {
          const ownerId = booking.listing?.owner_id;
          if (!ownerId) {
            console.error(`[CRITICAL_ALERT] Missing listing owner_id for booking ${booking.id}`);
            splitFailures += 1;
            continue;
          }

          // Calculate owner YTD payouts (Indian Financial Year: April 1 - March 31 IST)
          const { data: ytdData, error: ytdErr } = await supabase
            .from('payouts')
            .select('net_amount')
            .eq('owner_id', ownerId)
            .eq('status', 'SUCCESS')
            .gte('created_at', getIndianFinancialYearStartIso());

          if (ytdErr) {
            console.error(`[CRITICAL_ALERT] Failed to compute owner YTD payouts for booking ${booking.id}:`, ytdErr);
            splitFailures += 1;
            continue;
          }

          const ytdSum = ytdData
            ? ytdData.reduce((sum: number, p: { net_amount: number | string }) => sum + Number(p.net_amount), 0)
            : 0;

          // Restrict process_payout_split to only execute if RAZORPAY_LIVE_MODE is true
          if (process.env.RAZORPAY_LIVE_MODE !== 'true') {
            console.warn(`[payout-job] Skipping process_payout_split RPC for booking ${booking.id} because RAZORPAY_LIVE_MODE is not true.`);
            continue;
          }

          // Call PostgreSQL procedure to split escrow, post ledger, and schedule payout
          const { error: rpcError } = await supabase.rpc('process_payout_split', {
            p_booking_id: booking.id,
            p_owner_ytd_gross: ytdSum,
          });

          if (rpcError) {
            console.error(`[CRITICAL_ALERT] process_payout_split RPC failed for booking ${booking.id}:`, rpcError);
            splitFailures += 1;
          } else {
            console.info(`[payout-job] Payout split processed and queued for booking ${booking.id}`);
          }
        } catch (splitErr: any) {
          console.error(`[CRITICAL_ALERT] Payout split error: Unexpected error processing split for booking ${booking.id}:`, splitErr.message);
          splitFailures += 1;
        }
      }
    }

    // 5. Find stale PROCESSING payout leases (claim_expires_at expired, or legacy NULL claim_expires_at with old updated_at), bounded and oldest-first
    const { data: staleData, error: staleErr } = await supabase
      .from('payouts')
      .select('*')
      .eq('status', 'PROCESSING')
      .or(`claim_expires_at.lte.${nowIso},and(claim_expires_at.is.null,updated_at.is.null),and(claim_expires_at.is.null,updated_at.lte.${staleCutoffIso})`)
      .order('updated_at', { ascending: true, nullsFirst: true })
      .order('id', { ascending: true })
      .limit(BATCH_SIZE);

    if (staleErr) {
      console.error('[CRITICAL_ALERT] Payout Cron database error: Failed to fetch stale PROCESSING payouts:', staleErr);
      return NextResponse.json(
        { error: 'Database error fetching stale payouts', success: false, outcome: 'failure' },
        { status: 500 }
      );
    }

    const stalePayouts = staleData ?? [];
    const remainingBatch = Math.max(0, BATCH_SIZE - stalePayouts.length);

    // 6. Fetch due PENDING payouts (NULL next_retry_at = initial payout, immediately eligible; bounded to BATCH_SIZE)
    let pendingPayouts: any[] = [];
    if (remainingBatch > 0) {
      const { data: pendingData, error: payoutsErr } = await supabase
        .from('payouts')
        .select('*')
        .eq('status', 'PENDING')
        .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
        .order('next_retry_at', { ascending: true, nullsFirst: true })
        .order('id', { ascending: true })
        .limit(remainingBatch);

      if (payoutsErr) {
        console.error('[CRITICAL_ALERT] Payout Cron database error: Failed to fetch pending payouts:', payoutsErr);
        return NextResponse.json(
          { error: 'Database error fetching payouts', success: false, outcome: 'failure' },
          { status: 500 }
        );
      }

      pendingPayouts = pendingData ?? [];
    }

    counts.selected = stalePayouts.length + pendingPayouts.length;
    oldestDueAgeMs = computeOldestDueAgeMs(nowMs, stalePayouts, pendingPayouts);

    console.info(
      `[payout-job] Selected ${counts.selected} payouts (stale=${stalePayouts.length}, pending=${pendingPayouts.length}, oldest_due_age_ms=${oldestDueAgeMs}).`
    );

    if (counts.selected === 0 && splitFailures === 0) {
      return buildWorkerResponse('no_work', 'No payouts due for processing', counts, null, timeBudgetExceeded);
    }

    const { keyId, keySecret, accountNumber } = getRazorpayXCredentials();

    const applyOldClaimTokenFilter = (query: any, token: unknown) =>
      token === null || token === undefined ? query.is('claim_token', null) : query.eq('claim_token', token);

    // 7. Reconcile stale PROCESSING payouts safely
    // Note: Although live calls include X-Payout-Idempotency: payout.id, a stale PROCESSING row
    // WITHOUT a persisted rp_payout_id is quarantined to ON_HOLD/MANUAL_REVIEW so operators confirm
    // provider state before any re-execution (never risks an unverified duplicate transfer).
    for (const payout of stalePayouts) {
      if (Date.now() - startedAt >= TIME_BUDGET_MS) {
        timeBudgetExceeded = true;
        break;
      }

      if (payout.rp_payout_id) {
        // Provider payout ID already exists — move to INITIATED (NOT SUCCESS; settlement is async via webhook/recon)
        const reconcileBase = applyOldClaimTokenFilter(
          supabase
            .from('payouts')
            .update({
              status: 'INITIATED',
              claim_token: null,
              claim_expires_at: null,
              last_retry_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq('id', payout.id)
            .eq('status', 'PROCESSING'),
          payout.claim_token
        );
        const reconcileQuery =
          payout.updated_at === null || payout.updated_at === undefined
            ? reconcileBase.is('updated_at', null)
            : reconcileBase.eq('updated_at', payout.updated_at);
        const { data: reconciled, error: reconcileErr } = await reconcileQuery.select('id');

        if (reconcileErr) {
          console.error(`[CRITICAL_ALERT] Failed to reconcile stale payout ${payout.id}:`, reconcileErr);
          counts.failed += 1;
          continue;
        }
        if (!reconciled || reconciled.length === 0) {
          counts.skipped += 1;
          continue;
        }

        counts.reclaimed += 1;
        counts.succeeded += 1;
        console.info(
          `[payout-job] Reconciled stale PROCESSING payout ${payout.id} with rp_payout_id=${payout.rp_payout_id} to INITIATED without calling RazorpayX.`
        );
      } else {
        // Use valid payout_status enum 'ON_HOLD' (never invalid 'MANUAL_REVIEW' or 'CONFIG_ERROR')
        const quarantineBase = applyOldClaimTokenFilter(
          supabase
            .from('payouts')
            .update({
              status: 'ON_HOLD',
              failure_reason: truncateReason(
                'MANUAL_REVIEW: Stale PROCESSING payout lease without persisted rp_payout_id; verify RazorpayX before retry'
              ),
              claim_token: null,
              claim_expires_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', payout.id)
            .eq('status', 'PROCESSING'),
          payout.claim_token
        );
        const quarantineQuery =
          payout.updated_at === null || payout.updated_at === undefined
            ? quarantineBase.is('updated_at', null)
            : quarantineBase.eq('updated_at', payout.updated_at);
        const { data: quarantined, error: quarantineErr } = await quarantineQuery.select('id');

        if (quarantineErr) {
          console.error(`[CRITICAL_ALERT] Failed to quarantine stale payout ${payout.id}:`, quarantineErr);
          counts.failed += 1;
          continue;
        }
        if (!quarantined || quarantined.length === 0) {
          counts.skipped += 1;
          continue;
        }

        counts.reclaimed += 1;
        counts.failed += 1;
        console.error(
          `[CRITICAL_ALERT] Quarantined stale PROCESSING payout without rp_payout_id to ON_HOLD: payout_id=${payout.id}, booking_id=${payout.booking_id}.`
        );
      }
    }

    // 8. Execute due PENDING payouts via RazorpayX
    for (const payout of pendingPayouts) {
      if (Date.now() - startedAt >= TIME_BUDGET_MS) {
        timeBudgetExceeded = true;
        break;
      }

      const claimToken = randomUUID();
      try {
        // Alert if payout has been pending for more than 48 hours
        const ageHours = (Date.now() - new Date(payout.created_at).getTime()) / (1000 * 60 * 60);
        if (ageHours > 48) {
          console.error(
            `[CRITICAL_ALERT] Payout pending for more than 48 hours: payout_id=${payout.id}, booking_id=${payout.booking_id}, amount=${payout.net_amount}, age_hours=${ageHours.toFixed(1)}`
          );
        }

        // Check if owner fund account exists and is valid
        if (!payout.fund_account_id || payout.fund_account_id === 'MOCK_ACCOUNT') {
          console.warn(`[payout-job] Payout ${payout.id} missing verified fund account. Skipping.`);
          counts.skipped += 1;
          continue;
        }

        if (!accountNumber || accountNumber.startsWith('MOCK')) {
          // Use valid payout_status enum 'ON_HOLD' (CONFIG_ERROR is not in public.payout_status enum)
          const { error: cfgErr } = await supabase
            .from('payouts')
            .update({
              status: 'ON_HOLD',
              failure_reason: truncateReason(
                'CONFIG_ERROR: RAZORPAY_X_ACCOUNT_NUMBER not configured or is mock value'
              ),
              claim_token: null,
              claim_expires_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', payout.id)
            .eq('status', 'PENDING');

          if (cfgErr) {
            console.error(`[CRITICAL_ALERT] Failed to mark payout ${payout.id} ON_HOLD (CONFIG_ERROR):`, cfgErr);
          }
          console.error(`[payout-job] CRITICAL CONFIG_ERROR: payout ${payout.id} moved to ON_HOLD`);
          counts.failed += 1;
          continue;
        }

        // A. Mark payout as PROCESSING with final due-state recheck (CAS) and unique claim_token
        const claimNowMs = Date.now();
        const claimIso = new Date(claimNowMs).toISOString();
        const claimExpiresAt = new Date(claimNowMs + STALE_PROCESSING_MS).toISOString();
        const { data: lockedRows, error: lockError } = await supabase
          .from('payouts')
          .update({
            status: 'PROCESSING',
            claim_token: claimToken,
            claim_expires_at: claimExpiresAt,
            updated_at: claimIso,
          })
          .eq('id', payout.id)
          .eq('status', 'PENDING') // CAS (Compare and Swap) guarantee
          .or(`next_retry_at.is.null,next_retry_at.lte.${claimIso}`)
          .select('id');

        if (lockError) {
          console.error(`[CRITICAL_ALERT] DB error locking payout ${payout.id}:`, lockError);
          counts.failed += 1;
          continue;
        }

        if (!lockedRows || lockedRows.length === 0) {
          console.warn(`[payout-job] Failed to lock payout ${payout.id} (possible concurrent execution). Skipping.`);
          counts.skipped += 1;
          continue;
        }

        let rpPayoutId = payout.rp_payout_id || '';
        const narration = `GoRentls Payout ${payout.booking_id.substring(0, 8)}`;

        // B. Trigger RazorpayX transfer only if no provider payout ID is persisted yet
        if (!rpPayoutId) {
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
            const remainingBudgetMs = TIME_BUDGET_MS - (Date.now() - startedAt);
            const fetchTimeoutMs = Math.min(15_000, Math.max(1_000, remainingBudgetMs));

            const rzpXResponse = await fetch('https://api.razorpay.com/v1/payouts', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Payout-Idempotency': payout.id, // Payout UUID acts as idempotency key
                Authorization: `Basic ${auth}`,
              },
              signal: AbortSignal.timeout(fetchTimeoutMs),
              body: JSON.stringify({
                account_number: accountNumber,
                fund_account_id: payout.fund_account_id,
                amount: paise,
                currency: 'INR',
                mode,
                purpose: 'payout',
                reference_id: payout.id,
                narration,
              }),
            });

            if (!rzpXResponse.ok) {
              const errBody = await rzpXResponse.text();
              throw new Error(`RazorpayX API returned status ${rzpXResponse.status}: ${errBody}`);
            }

            const resJson = await rzpXResponse.json().catch(() => ({}));
            rpPayoutId = typeof resJson?.id === 'string' ? resJson.id.trim() : '';

            // Never equate HTTP 200 without a payout id with initiation or settlement
            if (!rpPayoutId) {
              const { data: heldRows, error: holdErr } = await supabase
                .from('payouts')
                .update({
                  status: 'ON_HOLD',
                  failure_reason: truncateReason(
                    'MANUAL_REVIEW: RazorpayX returned HTTP 200 without payout id; verify transfer before retry'
                  ),
                  claim_token: null,
                  claim_expires_at: null,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', payout.id)
                .eq('status', 'PROCESSING')
                .eq('claim_token', claimToken)
                .select('id');

              if (holdErr) {
                console.error(
                  `[CRITICAL_ALERT] Failed to mark payout ${payout.id} ON_HOLD after empty 200 response:`,
                  holdErr
                );
                counts.failed += 1;
                continue;
              }
              if (!heldRows || heldRows.length === 0) {
                console.warn(
                  `[payout-job] Post-claim ON_HOLD update skipped for payout ${payout.id} after empty 200; claim ownership lost or row is no longer PROCESSING.`
                );
                counts.skipped += 1;
                continue;
              }
              console.error(
                `[CRITICAL_ALERT] RazorpayX returned HTTP 200 without id for payout ${payout.id}; moved to ON_HOLD.`
              );
              counts.failed += 1;
              continue;
            }

            console.info(`[payout-job] Real RazorpayX Payout initiated successfully: ${rpPayoutId}`);
          }
        } else {
          console.info(
            `[payout-job] Reusing persisted rp_payout_id=${rpPayoutId} for payout ${payout.id}; skipping RazorpayX API call.`
          );
        }

        // C. Update Payout status to INITIATED (guarded by status=PROCESSING and claim_token; NEVER SUCCESS)
        const { data: initiatedRows, error: initiateErr } = await supabase
          .from('payouts')
          .update({
            status: 'INITIATED',
            rp_payout_id: rpPayoutId,
            claim_token: null,
            claim_expires_at: null,
            last_retry_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', payout.id)
          .eq('status', 'PROCESSING')
          .eq('claim_token', claimToken)
          .select('id');

        if (initiateErr) {
          // Provider transfer succeeded — NEVER revert back to PENDING! Hold for manual review.
          console.error(
            `[CRITICAL_ALERT] RazorpayX payout ${rpPayoutId} initiated but failed to persist INITIATED status for payout ${payout.id}:`,
            initiateErr
          );
          const { data: holdRows, error: holdErr } = await supabase
            .from('payouts')
            .update({
              status: 'ON_HOLD',
              failure_reason: truncateReason(
                `CRITICAL_MANUAL_REVIEW: RazorpayX payout ${rpPayoutId} initiated but INITIATED persistence failed: ${initiateErr.message}`
              ),
              claim_token: null,
              claim_expires_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', payout.id)
            .eq('status', 'PROCESSING')
            .eq('claim_token', claimToken)
            .select('id');

          if (holdErr) {
            console.error(
              `[CRITICAL_ALERT] Failed to mark payout ${payout.id} ON_HOLD after INITIATED persistence failure:`,
              holdErr
            );
            counts.failed += 1;
            continue;
          }
          if (!holdRows || holdRows.length === 0) {
            console.warn(
              `[payout-job] Post-claim ON_HOLD update skipped for payout ${payout.id} after INITIATED persistence failure; claim ownership lost or row is no longer PROCESSING.`
            );
            counts.skipped += 1;
            continue;
          }
          counts.failed += 1;
          continue;
        }

        if (!initiatedRows || initiatedRows.length === 0) {
          console.warn(
            `[payout-job] Post-claim INITIATED update skipped for payout ${payout.id}; claim ownership lost or row is no longer PROCESSING.`
          );
          counts.skipped += 1;
          continue;
        }

        counts.succeeded += 1;
      } catch (apiErr: any) {
        console.error(`[CRITICAL_ALERT] Payout execution failed for payout ${payout.id}:`, apiErr.message);

        // D. Handle failure before provider acceptance and schedule retry with exponential backoff
        const retryCount = payout.retry_count ?? 0;
        const nextRetry =
          retryCount >= 5
            ? null
            : new Date(Date.now() + Math.pow(2, retryCount + 1) * 60 * 1000).toISOString();

        const { data: retryRows, error: retryErr } = await supabase
          .from('payouts')
          .update({
            status: retryCount >= 5 ? 'FAILED' : 'PENDING',
            retry_count: retryCount + 1,
            next_retry_at: nextRetry,
            failure_reason: truncateReason(String(apiErr?.message || 'Unknown payout error')),
            claim_token: null,
            claim_expires_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', payout.id)
          .eq('status', 'PROCESSING')
          .eq('claim_token', claimToken)
          .select('id');

        if (retryErr) {
          console.error(`[CRITICAL_ALERT] Failed to persist retry/FAILED state for payout ${payout.id}:`, retryErr);
          counts.failed += 1;
          continue;
        }

        if (!retryRows || retryRows.length === 0) {
          console.warn(
            `[payout-job] Post-claim retry/FAILED update skipped for payout ${payout.id}; claim ownership lost or row is no longer PROCESSING.`
          );
          counts.skipped += 1;
          continue;
        }

        counts.failed += 1;
      }
    }

    const outcome = resolveOutcome(counts, splitFailures);
    return buildWorkerResponse(
      outcome,
      `Payout engine execution complete (${outcome})`,
      counts,
      oldestDueAgeMs,
      timeBudgetExceeded
    );
  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Payout engine crash: Unexpected error in payout engine route:', err);
    return NextResponse.json(
      { error: 'Internal Server Error', success: false, outcome: 'failure' },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  return handlePayoutEngine(req);
}

export async function POST(req: Request) {
  return handlePayoutEngine(req);
}
