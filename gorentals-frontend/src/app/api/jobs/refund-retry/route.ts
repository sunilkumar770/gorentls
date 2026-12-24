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
      const raw = Number(amountInr);
      const paise = Math.round(raw * 100);
      if (
        !Number.isFinite(raw) ||
        raw <= 0 ||
        Math.abs(raw * 100 - paise) > 1e-6 ||
        !Number.isSafeInteger(paise) ||
        paise <= 0
      ) {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Non-integer paise refund amount ${String(amountInr)} for outbox ${outboxId}`
        );
      }
      return paise;
    };

    const verifyRazorpayRefundSettled = async (
      refund: any,
      rpRefundId: string,
      initialRefundRes?: any
    ) => {
      const expectedPaise = parseExactPaise(refund.amount, refund.id);
      if (rpRefundId.startsWith('ref_mock_')) {
        return;
      }
      const { rzp, keyId } = ensureRazorpay();
      if (keyId === 'rzp_test_demo') {
        return;
      }
      let res = initialRefundRes;
      if (!res || res.status !== 'processed') {
        if (typeof rzp.refunds?.fetch === 'function') {
          res = await rzp.refunds.fetch(rpRefundId);
        }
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
      if (res?.payment_id && res.payment_id !== refund.payment_id) {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} payment_id mismatch (${res.payment_id} != ${refund.payment_id})`
        );
      }
      if (res?.currency && String(res.currency).toUpperCase() !== 'INR') {
        throw new Error(
          `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} currency mismatch (${res.currency})`
        );
      }
      if (res?.amount !== undefined && res?.amount !== null) {
        if (typeof res.amount !== 'number' || !Number.isSafeInteger(res.amount) || res.amount !== expectedPaise) {
          throw new Error(
            `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} exact integer-paise mismatch (${String(res.amount)} != ${expectedPaise})`
          );
        }
      }
    };

    const completeRefundWithRpc = async (refund: any, rpRefundId: string, claimToken: string) => {
      // C. Atomically verify claim_token + lease, execute process_refund_split, and mark COMPLETED in one DB transaction
      const { data: finalizedRows, error: rpcError } = await supabase.rpc(
        'finalize_refund_claim_and_split',
        {
          p_outbox_id: refund.id,
          p_claim_token: claimToken,
          p_booking_id: refund.booking_id,
          p_refund_amount: Number(refund.amount),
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
        console.warn(
          `[refund-job] Transactional finalization skipped for refund ${refund.id}: ${outcomeRow?.reason || 'CLAIM_OWNERSHIP_LOST'}.`
        );
        counts.skipped += 1;
        return;
      }

      counts.succeeded += 1;
    };

    const recordRetryOrHalt = async (refund: any, apiErr: any, claimToken: string) => {
      console.error(`[CRITICAL_ALERT] Refund processing failed for outbox ${refund.id}:`, apiErr?.message || apiErr);

      const retryCount = refund.retry_count ?? 0;
      const errMessage = String(apiErr?.message || 'Unknown refund error');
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
        const { data: claimed, error: claimErr } = await claimQuery.select('id');

        if (claimErr) {
          console.error(`[CRITICAL_ALERT] Failed to claim stale refund ${refund.id}:`, claimErr);
          counts.failed += 1;
          continue;
        }
        if (!claimed || claimed.length === 0) {
          counts.skipped += 1;
          continue;
        }

        counts.reclaimed += 1;
        console.info(
          `[refund-job] Reconciling stale PROCESSING refund ${refund.id} with persisted rp_refund_id=${refund.rp_refund_id}; verifying Razorpay status before finalizing.`
        );
        try {
          await verifyRazorpayRefundSettled(refund, refund.rp_refund_id);
          await completeRefundWithRpc(refund, refund.rp_refund_id, claimToken);
        } catch (rpcErr: any) {
          await recordRetryOrHalt(refund, rpcErr, claimToken);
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
          .select('id');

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

        let rpRefundId = refund.rp_refund_id || '';
        let initialRefundRes: any = undefined;

        // B. Trigger Razorpay Refund API call only if not already initiated/persisted
        if (!rpRefundId) {
          const { rzp, keyId } = ensureRazorpay();
          if (keyId === 'rzp_test_demo') {
            // Mock Mode
            rpRefundId = `ref_mock_${refund.id.replace(/-/g, '').substring(0, 14)}`;
            console.info(`[refund-job] MOCK Refund processed: refundId=${refund.id} -> ${rpRefundId}`);
          } else {
            // Reconcile existing refunds on retry before initiating a new provider refund (prevents duplicate on lost response)
            const expectedReceipt = `refund_${refund.id}`.slice(0, 40);
            const wasAmbiguous = typeof refund.last_error === 'string' && refund.last_error.startsWith('AMBIGUOUS_INITIATION:');
            if (((refund.retry_count ?? 0) > 0 || wasAmbiguous) && typeof rzp.payments?.fetchMultipleRefund === 'function') {
              const existingList = await rzp.payments.fetchMultipleRefund(refund.payment_id);
              const items: any[] = Array.isArray(existingList?.items) ? existingList.items : [];
              const matched = items.find(
                (item) =>
                  item?.receipt === expectedReceipt ||
                  item?.notes?.outbox_id === refund.id
              );
              if (matched?.id) {
                initialRefundRes = matched;
                rpRefundId = String(matched.id).trim();
                console.info(
                  `[refund-job] Reconciled prior Razorpay refund ${rpRefundId} for outbox ${refund.id} without duplicate initiation.`
                );
              } else if (wasAmbiguous) {
                throw new Error(
                  `CRITICAL_MANUAL_REVIEW: Ambiguous prior refund initiation for outbox ${refund.id} not found in fetchMultipleRefund; manual reconciliation required`
                );
              }
            } else if (wasAmbiguous) {
              throw new Error(
                `CRITICAL_MANUAL_REVIEW: Ambiguous prior refund initiation for outbox ${refund.id} cannot be reconciled without fetchMultipleRefund`
              );
            }

            if (!rpRefundId) {
              const amountPaise = parseExactPaise(refund.amount, refund.id);

              // Initialize refund with receipt idempotency
              try {
                initialRefundRes = await rzp.payments.refund(refund.payment_id, {
                  amount: amountPaise,
                  speed: 'optimum',
                  receipt: expectedReceipt,
                  notes: {
                    outbox_id: refund.id,
                    booking_id: refund.booking_id,
                    reason: refund.reason || 'Booking cancellation',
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
                  `CRITICAL_MANUAL_REVIEW: Razorpay refund response missing id for outbox ${refund.id}`
                );
              }
              console.info(`[refund-job] Real Razorpay Refund initiated: ${rpRefundId}`);
            }
          }

          // Persist rp_refund_id immediately (guarded by status=PROCESSING and claim_token) so subsequent retries never double-refund
          const { data: persistedRows, error: persistRefundErr } = await supabase
            .from('refund_outbox')
            .update({ rp_refund_id: rpRefundId, updated_at: new Date().toISOString() })
            .eq('id', refund.id)
            .eq('status', 'PROCESSING')
            .eq('claim_token', claimToken)
            .select('id');

          if (persistRefundErr) {
            console.error(
              `[CRITICAL_ALERT] Razorpay refund ${rpRefundId} succeeded but failed to persist on outbox ${refund.id}:`,
              persistRefundErr
            );
            throw new Error(
              `CRITICAL_MANUAL_REVIEW: Razorpay refund ${rpRefundId} initiated but rp_refund_id failed to persist`
            );
          }

          if (!persistedRows || persistedRows.length === 0) {
            console.warn(
              `[refund-job] Post-claim rp_refund_id persistence skipped for refund ${refund.id}; claim ownership lost or row is no longer PROCESSING.`
            );
            counts.skipped += 1;
            continue;
          }
        } else {
          console.info(
            `[refund-job] Reusing persisted rp_refund_id=${rpRefundId} for outbox ${refund.id}; verifying Razorpay refund status.`
          );
        }

        await verifyRazorpayRefundSettled(refund, rpRefundId, initialRefundRes);
        await completeRefundWithRpc(refund, rpRefundId, claimToken);
      } catch (apiErr: any) {
        await recordRetryOrHalt(refund, apiErr, claimToken);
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
