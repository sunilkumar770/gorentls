// src/services/payoutBatchReconciler.ts
// Automated Payout Batch Reconciler with 3-Way Zero-Paise Balance Invariant & Deterministic Route Idempotency Keys

import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export interface ReconciliationItemInput {
  bookingId: string;
  settlementSeq?: number;
  ruleVersionId?: string;
  grossPaise: number;
  netStoreSettlementPaise: number;
  tds194oPaise?: number;
  tcsGstPaise?: number;
  platformFeePaise?: number;
  platformFeeGstPaise?: number;
  refundableDepositPaise?: number;
}

export interface ReconciliationBatchResult {
  bookingId: string;
  idempotencyKey: string;
  variancePaise: number;
  reconStatus: 'MATCHED' | 'RECON_MISMATCH_HOLD' | 'INITIATED' | 'SETTLED' | 'FAILED';
  executionMode: 'DRY_RUN_RECON_ONLY' | 'LIVE_ROUTE_PAYOUT';
  errorReason?: string;
}

/**
 * [P2-02] Generates deterministic Razorpay Route idempotency keys.
 * Format: rzp_route:{booking_id}:{settlement_seq}:{rule_version_id}
 */
export function buildDeterministicRouteIdempotencyKey(
  bookingId: string,
  settlementSeq: number = 1,
  ruleVersionId: string = 'v1_standard'
): string {
  if (!bookingId || !settlementSeq || !ruleVersionId) {
    throw new Error('Missing required arguments for route idempotency key');
  }
  return `rzp_route:${bookingId}:${settlementSeq}:${ruleVersionId}`;
}

/**
 * [P2-02] Evaluates a single reconciliation batch item against the 3-way zero-paise invariant.
 * Circuit-breaker: Any variance !== 0 holds transfer initiation immediately.
 */
export function evaluateReconciliationBatchItem(
  item: ReconciliationItemInput,
  options?: { settlementPayoutEnabled?: boolean }
): ReconciliationBatchResult {
  const settlementPayoutEnabled =
    options?.settlementPayoutEnabled ?? (process.env.SETTLEMENT_PAYOUT_ENABLED === 'true');

  const {
    bookingId,
    settlementSeq = 1,
    ruleVersionId = 'v1_standard',
    grossPaise,
    netStoreSettlementPaise,
    tds194oPaise = 0,
    tcsGstPaise = 0,
    platformFeePaise = 0,
    platformFeeGstPaise = 0,
    refundableDepositPaise = 0,
  } = item;

  const allocatedSum =
    netStoreSettlementPaise +
    tds194oPaise +
    tcsGstPaise +
    platformFeePaise +
    platformFeeGstPaise +
    refundableDepositPaise;

  const variancePaise = grossPaise - allocatedSum;
  const idempotencyKey = buildDeterministicRouteIdempotencyKey(bookingId, settlementSeq, ruleVersionId);

  // Circuit breaker: Non-zero drift halts payout
  if (variancePaise !== 0) {
    return {
      bookingId,
      idempotencyKey,
      variancePaise,
      reconStatus: 'RECON_MISMATCH_HOLD',
      executionMode: 'DRY_RUN_RECON_ONLY',
      errorReason: `P0_RECON_MISMATCH: Non-zero variance (${variancePaise} paise) between captured gross and ledger allocation`,
    };
  }

  // Dry run mode when payouts are disabled
  if (!settlementPayoutEnabled) {
    return {
      bookingId,
      idempotencyKey,
      variancePaise: 0,
      reconStatus: 'MATCHED',
      executionMode: 'DRY_RUN_RECON_ONLY',
    };
  }

  // Live route transfer mode
  return {
    bookingId,
    idempotencyKey,
    variancePaise: 0,
    reconStatus: 'INITIATED',
    executionMode: 'LIVE_ROUTE_PAYOUT',
  };
}

/**
 * Persists an evaluated batch item into public.payout_reconciliation_batches.
 */
export async function persistReconciliationBatchItem(
  batchId: string,
  item: ReconciliationItemInput,
  result: ReconciliationBatchResult
): Promise<void> {
  const adminClient = getSupabaseAdminClient();

  const { error } = await adminClient.from('payout_reconciliation_batches').upsert(
    {
      batch_id: batchId,
      booking_id: item.bookingId,
      settlement_seq: item.settlementSeq ?? 1,
      rule_version_id: item.ruleVersionId ?? 'v1_standard',
      idempotency_key: result.idempotencyKey,
      gross_paise: item.grossPaise,
      net_store_settlement_paise: item.netStoreSettlementPaise,
      tds_194o_paise: item.tds194oPaise ?? 0,
      tcs_gst_paise: item.tcsGstPaise ?? 0,
      platform_fee_paise: item.platformFeePaise ?? 0,
      platform_fee_gst_paise: item.platformFeeGstPaise ?? 0,
      refundable_deposit_paise: item.refundableDepositPaise ?? 0,
      variance_paise: result.variancePaise,
      recon_status: result.reconStatus,
      execution_mode: result.executionMode,
      error_reason: result.errorReason || null,
    },
    { onConflict: 'idempotency_key' }
  );

  if (error) {
    console.error(`[payoutBatchReconciler] Failed to persist batch item ${result.idempotencyKey}:`, error);
  }
}
