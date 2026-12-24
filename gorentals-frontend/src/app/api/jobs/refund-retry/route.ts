// src/app/api/jobs/refund-retry/route.ts
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import Razorpay from 'razorpay';
import { verifyCronSecret } from '@/lib/cronAuth';
import { getRazorpayKeys } from '@/lib/razorpay';
import { validateEnv } from '@/lib/validateEnv';

const BATCH_SIZE = 10;
const TIME_BUDGET_MS = 45_000;
const STALE_PROCESSING_MS = 10 * 60 * 1000;

type WorkerOutcome = 'disabled' | 'no_work' | 'success' | 'partial_failure' | 'failure';

interface WorkerCounts {
  selected: number;
  succeeded: number;
  failed: number;
  skipped: number;
  reclaimed: number;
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
  pendingRows: Array<{ next_retry_at?: string | null; created_at?: string | null }>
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
  for (const row of pendingRows) record(row.next_retry_at ?? row.created_at);
  return oldest;
}

function resolveOutcome(counts: WorkerCounts): WorkerOutcome {
  if (counts.failed > 0 && counts.succeeded > 0) return 'partial_failure';
  if (counts.failed > 0) return 'failure';
  if (counts.succeeded > 0) return 'success';
  return 'no_work';
}

async function handleRefundRetry(req: Request) {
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

  try {
    // 1. Authenticate cron call FIRST using constant-time comparison (SEC-09, F-08)
    if (!verifyCronSecret(req)) {
      console.warn('[CRITICAL_ALERT] Refund Cron unauthorized access attempt blocked.');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    validateEnv('refund-retry');

    // 2. Fail-closed feature flag check BEFORE DB or provider initialization
    if (process.env.ENABLE_REFUNDS !== 'true') {
      console.warn('[refund-job] Refund engine is disabled by ENABLE_REFUNDS feature flag.');
      return buildWorkerResponse(
        'disabled',
        'Refund engine is disabled by feature flag',
        counts,
        null,
        false
      );
    }

    const supabase = getSupabaseAdminClient();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const staleCutoffIso = new Date(nowMs - STALE_PROCESSING_MS).toISOString();

    // 3. Find stale PROCESSING leases (claim_expires_at expired, or legacy NULL claim_expires_at with old updated_at), bounded and oldest-first
    const { data: staleData, error: staleError } = await supabase
      .from('refund_outbox')
      .select('*')
      .eq('status', 'PROCESSING')
      .or(`claim_expires_at.lte.${nowIso},and(claim_expires_at.is.null,updated_at.is.null),and(claim_expires_at.is.null,updated_at.lte.${staleCutoffIso})`)
      .order('updated_at', { ascending: true, nullsFirst: true })
      .order('id', { ascending: true })
      .limit(BATCH_SIZE);

    if (staleError) {
      console.error('[CRITICAL_ALERT] Refund Cron database error: Failed to fetch stale PROCESSING refunds:', staleError);
      return NextResponse.json(
        { error: 'Database error fetching stale refunds', success: false, outcome: 'failure' },
        { status: 500 }
      );
    }

    const staleRefunds = staleData ?? [];
    const remainingBatch = Math.max(0, BATCH_SIZE - staleRefunds.length);

    // 4. Fetch pending outbox refunds whose retry window has arrived (NULL next_retry_at = immediately due)
    let pendingRefunds: any[] = [];
    if (remainingBatch > 0) {
      const { data: pendingData, error: fetchError } = await supabase
        .from('refund_outbox')
        .select('*')
        .eq('status', 'PENDING')
        .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
        .order('next_retry_at', { ascending: true, nullsFirst: true })
        .order('id', { ascending: true })
        .limit(remainingBatch);

      if (fetchError) {
        console.error('[CRITICAL_ALERT] Refund Cron database error: Failed to fetch pending refunds:', fetchError);
        return NextResponse.json(
          { error: 'Database error fetching refunds', success: false, outcome: 'failure' },
          { status: 500 }
        );
      }

      pendingRefunds = pendingData ?? [];
    }

    counts.selected = staleRefunds.length + pendingRefunds.length;
    oldestDueAgeMs = computeOldestDueAgeMs(nowMs, staleRefunds, pendingRefunds);

    console.info(
      `[refund-job] Selected ${counts.selected} refunds (stale=${staleRefunds.length}, pending=${pendingRefunds.length}, oldest_due_age_ms=${oldestDueAgeMs}).`
    );

    if (counts.selected === 0) {
      return buildWorkerResponse('no_work', 'No refunds due for processing', counts, null, false);
    }

    // Lazily initialize Razorpay only when an item actually requires a provider call
    let rzpClient: Razorpay | null = null;
    let rzpKeyId: string | null = null;
    const ensureRazorpay = () => {
      if (!rzpClient || !rzpKeyId) {
        const { keyId, keySecret } = getRazorpayKeys();
        rzpKeyId = keyId;
        rzpClient = new Razorpay({ key_id: keyId, key_secret: keySecret });
      }
      return { rzp: rzpClient, keyId: rzpKeyId };
    };

    const parseExactPaise = (amountInr: unknown, outboxId: string): number => {
      const normalized =
        typeof amountInr === 'string'
          ? amountInr.trim()
          : typeof amountInr === 'number' && Number.isFinite(amountInr)
            ? String(amountInr)
            : '';
      if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Non-integer paise refund amount ${String(amountInr)} for outbox ${outboxId}`
        );
      }
      const [wholeStr, fracStr = ''] = normalized.split('.');
      const whole = Number(wholeStr);
      const frac = Number(fracStr.padEnd(2, '0'));
      const paise = whole * 100 + frac;
      if (!Number.isSafeInteger(paise) || paise <= 0) {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Invalid refund amount ${String(amountInr)} for outbox ${outboxId}`
        );
      }
      return paise;
    };

    const verifyRefundEntityIdentity = (refund: any, rpRefundId: string, res: any) => {
      const expectedPaise = parseExactPaise(refund.amount, refund.id);
      if (typeof res?.id !== 'string' || res.id.trim() !== rpRefundId) {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Razorpay refund id mismatch (${String(res?.id)} != ${rpRefundId})`
        );
      }
      if (typeof res?.payment_id !== 'string' || res.payment_id.trim() !== refund.payment_id) {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} payment_id mismatch (${String(res?.payment_id)} != ${refund.payment_id})`
        );
      }
      if (typeof res?.currency !== 'string' || res.currency.trim().toUpperCase() !== 'INR') {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} currency mismatch (${String(res?.currency)})`
        );
      }
      if (typeof res?.amount !== 'number' || !Number.isSafeInteger(res.amount) || res.amount !== expectedPaise) {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} exact integer-paise mismatch (${String(res?.amount)} != ${expectedPaise})`
        );
      }
    };

    const verifyRazorpayRefundSettled = async (
      refund: any,
      rpRefundId: string,
      initialRefundRes?: any
    ) => {
      parseExactPaise(refund.amount, refund.id);
      const { rzp, keyId } = ensureRazorpay();
      if (keyId === 'rzp_test_demo' || rpRefundId.startsWith('ref_mock_')) {
        if (process.env.NODE_ENV === 'production' || keyId !== 'rzp_test_demo') {
          throw new Error(
            `CRITICAL_MANUAL_REVIEW: Synthetic refund reference ${rpRefundId} rejected in real settlement environment for outbox ${refund.id}`
          );
        }
        return;
      }
      let res = initialRefundRes;
      const hasAllIdentity =
        res &&
        typeof res.id === 'string' &&
        typeof res.payment_id === 'string' &&
        typeof res.currency === 'string' &&
        typeof res.amount === 'number';
      if (!res || res.status !== 'processed' || !hasAllIdentity) {
        if (typeof rzp.refunds?.fetch !== 'function') {
          throw new Error(
            `CRITICAL_MANUAL_REVIEW: Razorpay refunds.fetch unavailable to verify ${rpRefundId} for outbox ${refund.id}`
          );
        }
        res = await rzp.refunds.fetch(rpRefundId);
      }
      const status = typeof res?.status === 'string' ? res.status.toLowerCase() : 'unknown';
      if (status === 'failed') {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} failed for outbox ${refund.id}`
        );
      }
      if (status !== 'processed') {
        throw new Error(
          `Razorpay refund ${rpRefundId} status is ${status}; awaiting settlement`
        );
      }
      verifyRefundEntityIdentity(refund, rpRefundId, res);
    };

    const completeRefundWithRpc = async (refund: any, rpRefundId: string, claimToken: string) => {
      // C. Atomically verify claim_token + lease, execute process_refund_split, and mark COMPLETED in one DB transaction
      const { data: finalizedRows, error: rpcError } = await supabase.rpc(
        'finalize_refund_claim_and_split',
        {
          p_outbox_id: refund.id,
          p_claim_token: claimToken,
          p_booking_id: refund.booking_id,
          p_refund_amount: refund.amount,
          p_reason: refund.reason || 'Cancelled booking',
          p_rp_refund_id: rpRefundId,
        }
      );

      if (rpcError) {
        console.error(`[CRITICAL_ALERT] finalize_refund_claim_and_split RPC failed for booking ${refund.booking_id}:`, rpcError);
        throw rpcError; // force backoff retry while preserving rp_refund_id
      }

      const outcomeRow = Array.isArray(finalizedRows) ? finalizedRows[0] : finalizedRows;
      if (!outcomeRow || outcomeRow.applied !== true) {
        const reason = typeof outcomeRow?.reason === 'string' ? outcomeRow.reason : 'EMPTY_FINALIZER_RESPONSE';
        if (reason === 'CLAIM_OWNERSHIP_LOST' || reason === 'CLAIM_LEASE_EXPIRED') {
          console.warn(
            `[refund-job] Transactional finalization skipped for refund ${refund.id}: ${reason}.`
          );
          counts.skipped += 1;
          return;
        }
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: finalize_refund_claim_and_split rejected outbox ${refund.id}: ${reason}`
        );
      }

      counts.succeeded += 1;
    };

    const recordRetryOrHalt = async (refund: any, apiErr: any, claimToken: string) => {
      console.error(`[CRITICAL_ALERT] Refund processing failed for outbox ${refund.id}:`, apiErr?.message || apiErr);

      const retryCount = refund.retry_count ?? 0;
      const rawErrMessage = String(apiErr?.message || 'Unknown refund error');
      const priorAmbiguous =
        typeof refund.last_error === 'string' && refund.last_error.startsWith('AMBIGUOUS_INITIATION:');
      const errMessage =
        priorAmbiguous &&
        !rawErrMessage.startsWith('AMBIGUOUS_INITIATION:') &&
        !rawErrMessage.startsWith('CRITICAL_MANUAL_REVIEW')
          ? `AMBIGUOUS_INITIATION: ${rawErrMessage}`
          : rawErrMessage;
      const mustHaltRetries =
        retryCount >= 5 || errMessage.startsWith('CRITICAL_MANUAL_REVIEW');

      if (mustHaltRetries) {
        console.error(
          `[CRITICAL_ALERT] Refund halted (FAILED): outbox_id=${refund.id}, booking_id=${refund.booking_id}, payment_id=${refund.payment_id}, amount=${refund.amount}.`
        );
      }

      const nextRetry = mustHaltRetries
        ? null
        : new Date(Date.now() + Math.pow(2, retryCount + 1) * 60 * 1000).toISOString();

      const { data: updatedRows, error: updateErr } = await supabase
        .from('refund_outbox')
        .update({
          status: mustHaltRetries ? 'FAILED' : 'PENDING',
          retry_count: retryCount + 1,
          next_retry_at: nextRetry,
          last_error: errMessage,
          claim_token: null,
          claim_expires_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', refund.id)
        .eq('status', 'PROCESSING')
        .eq('claim_token', claimToken)
        .select('id');

      if (updateErr) {
        console.error(
          `[CRITICAL_ALERT] Failed to persist retry/FAILED state for refund outbox ${refund.id}:`,
          updateErr
        );
        counts.failed += 1;
        return;
      }

      if (!updatedRows || updatedRows.length === 0) {
        console.warn(
          `[refund-job] Post-claim retry/FAILED update skipped for refund ${refund.id}; claim ownership lost or row is no longer PROCESSING.`
        );
        counts.skipped += 1;
        return;
      }

      counts.failed += 1;
    };

    const applyOldClaimTokenFilter = (query: any, token: unknown) =>
      token === null || token === undefined ? query.is('claim_token', null) : query.eq('claim_token', token);

    // 5. Reconcile stale PROCESSING leases safely
    for (const refund of staleRefunds) {
      if (Date.now() - startedAt >= TIME_BUDGET_MS) {
        timeBudgetExceeded = true;
        break;
      }

      if (refund.rp_refund_id) {
        // Provider refund ID already persisted — CAS refresh lease with a fresh claim_token and resume idempotent RPC without calling Razorpay again
        const claimToken = randomUUID();
        const claimNowMs = Date.now();
        const claimIso = new Date(claimNowMs).toISOString();
        const claimExpiresAt = new Date(claimNowMs + STALE_PROCESSING_MS).toISOString();
        const claimBase = applyOldClaimTokenFilter(
          supabase
            .from('refund_outbox')
            .update({
              claim_token: claimToken,
              claim_expires_at: claimExpiresAt,
              updated_at: claimIso,
            })
            .eq('id', refund.id)
            .eq('status', 'PROCESSING'),
          refund.claim_token
        );
        const claimQuery =
          refund.updated_at === null || refund.updated_at === undefined
            ? claimBase.is('updated_at', null)
            : claimBase.eq('updated_at', refund.updated_at);
        const { data: claimed, error: claimErr } = await claimQuery.select('*');

        if (claimErr) {
          console.error(`[CRITICAL_ALERT] Failed to claim stale refund ${refund.id}:`, claimErr);
          counts.failed += 1;
          continue;
        }
        if (!claimed || claimed.length === 0) {
          counts.skipped += 1;
          continue;
        }

        const claimedRefund = claimed[0];
        counts.reclaimed += 1;
        console.info(
          `[refund-job] Reconciling stale PROCESSING refund ${claimedRefund.id} with persisted rp_refund_id=${claimedRefund.rp_refund_id}; verifying Razorpay status before finalizing.`
        );
        try {
          if (!claimedRefund.rp_refund_id) {
            throw new Error(
              `CRITICAL_MANUAL_REVIEW: Reclaimed stale refund ${claimedRefund.id} missing persisted rp_refund_id`
            );
          }
          await verifyRazorpayRefundSettled(claimedRefund, claimedRefund.rp_refund_id);
          await completeRefundWithRpc(claimedRefund, claimedRefund.rp_refund_id, claimToken);
        } catch (rpcErr: any) {
          await recordRetryOrHalt(claimedRefund, rpcErr, claimToken);
        }
      } else {
        // Without a persisted rp_refund_id, a prior worker may have already triggered Razorpay.
        // Quarantine to FAILED / CRITICAL_MANUAL_REVIEW so we never risk a double-refund.
        const quarantineBase = applyOldClaimTokenFilter(
          supabase
            .from('refund_outbox')
            .update({
              status: 'FAILED',
              next_retry_at: null,
              last_error:
                'CRITICAL_MANUAL_REVIEW: Stale PROCESSING refund lease without persisted rp_refund_id; verify in Razorpay before retrying',
              claim_token: null,
              claim_expires_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', refund.id)
            .eq('status', 'PROCESSING'),
          refund.claim_token
        );
        const quarantineQuery =
          refund.updated_at === null || refund.updated_at === undefined
            ? quarantineBase.is('updated_at', null)
            : quarantineBase.eq('updated_at', refund.updated_at);
        const { data: quarantined, error: quarantineErr } = await quarantineQuery.select('id');

        if (quarantineErr) {
          console.error(`[CRITICAL_ALERT] Failed to quarantine stale refund ${refund.id}:`, quarantineErr);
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
          `[CRITICAL_ALERT] Quarantined stale PROCESSING refund without rp_refund_id: outbox_id=${refund.id}, booking_id=${refund.booking_id}.`
        );
      }
    }

    // 6. Process each due PENDING refund
    for (const refund of pendingRefunds) {
      if (Date.now() - startedAt >= TIME_BUDGET_MS) {
        timeBudgetExceeded = true;
        break;
      }

      const claimToken = randomUUID();
      let activeRefund = refund;
      try {
        // A. Mark outbox entry as PROCESSING with final due-state recheck (CAS) and unique claim_token
        const claimNowMs = Date.now();
        const claimIso = new Date(claimNowMs).toISOString();
        const claimExpiresAt = new Date(claimNowMs + STALE_PROCESSING_MS).toISOString();
        const { data: lockedRows, error: lockError } = await supabase
          .from('refund_outbox')
          .update({
            status: 'PROCESSING',
            claim_token: claimToken,
            claim_expires_at: claimExpiresAt,
            updated_at: claimIso,
          })
          .eq('id', refund.id)
          .eq('status', 'PENDING')
          .or(`next_retry_at.is.null,next_retry_at.lte.${claimIso}`)
          .select('*');

        if (lockError) {
          console.error(`[CRITICAL_ALERT] DB error locking refund outbox entry ${refund.id}:`, lockError);
          counts.failed += 1;
          continue;
        }

        if (!lockedRows || lockedRows.length === 0) {
          console.warn(`[refund-job] Failed to lock refund outbox entry ${refund.id}. Skipping.`);
          counts.skipped += 1;
          continue;
        }

        // P0-05: Use ONLY the authoritative row returned by the claim update
        activeRefund = lockedRows[0];
        let rpRefundId = activeRefund.rp_refund_id || '';
        let initialRefundRes: any = undefined;

        // B. Trigger Razorpay Refund API call only if not already initiated/persisted on the CLAIMED row
        if (!rpRefundId) {
          const { rzp, keyId } = ensureRazorpay();
          if (keyId === 'rzp_test_demo') {
            if (process.env.NODE_ENV === 'production') {
              throw new Error(
                `CRITICAL_MANUAL_REVIEW: Demo key rejected in production for outbox ${activeRefund.id}`
              );
            }
            // Mock Mode (non-production only)
            rpRefundId = `ref_mock_${activeRefund.id.replace(/-/g, '').substring(0, 14)}`;
            console.info(`[refund-job] MOCK Refund processed: refundId=${activeRefund.id} -> ${rpRefundId}`);
          } else {
            // Reconcile existing refunds on retry before initiating a new provider refund (prevents duplicate on lost response)
            const expectedReceipt = `refund_${activeRefund.id}`.slice(0, 40);
            const wasAmbiguous =
              typeof activeRefund.last_error === 'string' &&
              activeRefund.last_error.startsWith('AMBIGUOUS_INITIATION:');
            if ((activeRefund.retry_count ?? 0) > 0 || wasAmbiguous) {
              if (typeof rzp.payments?.fetchMultipleRefund !== 'function') {
                throw new Error(
                  `CRITICAL_MANUAL_REVIEW: fetchMultipleRefund unavailable to reconcile retry for outbox ${activeRefund.id}`
                );
              }
              const pageSize = 100;
              const maxPages = 10;
              const collected: any[] = [];
              let exhausted = false;
              for (let page = 0; page < maxPages; page++) {
                const existingList = await rzp.payments.fetchMultipleRefund(activeRefund.payment_id, {
                  count: pageSize,
                  skip: page * pageSize,
                });
                if (!existingList || !Array.isArray(existingList.items)) {
                  throw new Error(
                    `AMBIGUOUS_INITIATION: Malformed fetchMultipleRefund response for payment ${activeRefund.payment_id}`
                  );
                }
                collected.push(...existingList.items);
                if (existingList.items.length < pageSize) {
                  exhausted = true;
                  break;
                }
              }
              if (!exhausted) {
                throw new Error(
                  `CRITICAL_MANUAL_REVIEW: fetchMultipleRefund pagination limit reached for payment ${activeRefund.payment_id}`
                );
              }
              // Union of note matches and receipt matches by distinct provider refund ID (prevents hiding conflicts across pages)
              const matchMap = new Map<string, any>();
              for (const item of collected) {
                if (item?.notes?.outbox_id === activeRefund.id || item?.receipt === expectedReceipt) {
                  const itemId = typeof item?.id === 'string' ? item.id.trim() : '';
                  if (!itemId) {
                    throw new Error(
                      `CRITICAL_MANUAL_REVIEW: Matched Razorpay refund missing id for outbox ${activeRefund.id}`
                    );
                  }
                  matchMap.set(itemId, item);
                }
              }
              if (matchMap.size > 1) {
                throw new Error(
                  `CRITICAL_MANUAL_REVIEW: Conflicting matching Razorpay refunds (${Array.from(matchMap.keys()).join(', ')}) found for outbox ${activeRefund.id}`
                );
              }
              if (matchMap.size === 1) {
                const [matchedId, matched] = Array.from(matchMap.entries())[0];
                verifyRefundEntityIdentity(activeRefund, matchedId, matched);
                initialRefundRes = matched;
                rpRefundId = matchedId;
                console.info(
                  `[refund-job] Reconciled prior Razorpay refund ${rpRefundId} for outbox ${activeRefund.id} without duplicate initiation.`
                );
              } else if (wasAmbiguous) {
                throw new Error(
                  `CRITICAL_MANUAL_REVIEW: Ambiguous prior refund initiation for outbox ${activeRefund.id} not found in fetchMultipleRefund; manual reconciliation required`
                );
              }
            }

            if (!rpRefundId) {
              const amountPaise = parseExactPaise(activeRefund.amount, activeRefund.id);

              // Initialize refund with receipt idempotency
              try {
                initialRefundRes = await rzp.payments.refund(activeRefund.payment_id, {
                  amount: amountPaise,
                  speed: 'optimum',
                  receipt: expectedReceipt,
                  notes: {
                    outbox_id: activeRefund.id,
                    booking_id: activeRefund.booking_id,
                    reason: activeRefund.reason || 'Booking cancellation',
                  },
                });
              } catch (initiateErr: any) {
                const msg = String(initiateErr?.message || 'Unknown initiation error');
                if (msg.startsWith('CRITICAL_MANUAL_REVIEW')) {
                  throw initiateErr;
                }
                throw new Error(`AMBIGUOUS_INITIATION: ${msg}`);
              }

              rpRefundId = typeof initialRefundRes?.id === 'string' ? initialRefundRes.id.trim() : '';
              if (!rpRefundId) {
                throw new Error(
                  `CRITICAL_MANUAL_REVIEW: Razorpay refund response missing id for outbox ${activeRefund.id}`
                );
              }
              console.info(`[refund-job] Real Razorpay Refund initiated: ${rpRefundId}`);
            }
          }

          // Persist rp_refund_id immediately (guarded by status=PROCESSING, claim_token, and rp_refund_id IS NULL) so subsequent retries never double-refund or overwrite
          const { data: persistedRows, error: persistRefundErr } = await supabase
            .from('refund_outbox')
            .update({ rp_refund_id: rpRefundId, updated_at: new Date().toISOString() })
            .eq('id', activeRefund.id)
            .eq('status', 'PROCESSING')
            .eq('claim_token', claimToken)
            .is('rp_refund_id', null)
            .select('id');

          if (persistRefundErr) {
            console.error(
              `[CRITICAL_ALERT] Razorpay refund ${rpRefundId} succeeded but failed to persist on outbox ${activeRefund.id}:`,
              persistRefundErr
            );
            throw new Error(
              `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} initiated but rp_refund_id failed to persist`
            );
          }

          if (!persistedRows || persistedRows.length === 0) {
            console.error(
              `[CRITICAL_ALERT] Orphaned/unpersisted provider refund: outbox_id=${activeRefund.id}, booking_id=${activeRefund.booking_id}, payment_id=${activeRefund.payment_id}, amount=${activeRefund.amount}, rp_refund_id=${rpRefundId}; claim ownership lost or rp_refund_id already set.`
            );
            counts.failed += 1;
            continue;
          }
        } else {
          console.info(
            `[refund-job] Reusing persisted rp_refund_id=${rpRefundId} for outbox ${activeRefund.id}; verifying Razorpay refund status.`
          );
        }

        await verifyRazorpayRefundSettled(activeRefund, rpRefundId, initialRefundRes);
        await completeRefundWithRpc(activeRefund, rpRefundId, claimToken);
      } catch (apiErr: any) {
        await recordRetryOrHalt(activeRefund, apiErr, claimToken);
      }
    }

    const outcome = resolveOutcome(counts);
    return buildWorkerResponse(
      outcome,
      `Refund retry processing complete (${outcome})`,
      counts,
      oldestDueAgeMs,
      timeBudgetExceeded
    );
  } catch (err: any) {
    console.error('[CRITICAL_ALERT] Refund retry crash: Unexpected error in refund retry route:', err);
    return NextResponse.json(
      { error: 'Internal Server Error', success: false, outcome: 'failure' },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  return handleRefundRetry(req);
}

export async function POST(req: Request) {
  return handleRefundRetry(req);
}
