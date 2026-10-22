/**
 * GoRentls Vehicle Payments Engine — Cancellation & Refund Policies
 * Implements Consumer Protection (E-Commerce) Rules, 2020 refund tiers
 * and double-entry ledger reversals.
 */

import { assertPositiveIntegerPaise, assertNonNegativeIntegerPaise, LedgerPosting, assertBalancedPostings } from './money';
import { CancellationRefundResult, TaxComputationSnapshot } from './types';

/**
 * Evaluates pre-pickup cancellation refund amounts based on seconds prior to pickup.
 * 
 * Tiers (in Asia/Kolkata timeline):
 * - >= 172,800 sec (>= 48.0 Hours): 100% Rent Refund + 100% Deposit Release
 * - 86,400 to 172,799 sec (24.0h to < 48.0h): 50% Rent Refund + 100% Deposit Release
 * - < 86,400 sec (< 24.0 Hours): 0% Rent Refund + 100% Deposit Release
 */
export function evaluateCancellationRefund(
  bookingId: string,
  baseRentalPaise: number,
  totalRentalGstPaise: number,
  refundableDepositPaise: number,
  pickupTimestampUtc: string,
  cancellationTimestampUtc: string
): CancellationRefundResult {
  assertPositiveIntegerPaise(baseRentalPaise, 'BASE_RENTAL');
  assertNonNegativeIntegerPaise(totalRentalGstPaise, 'RENTAL_GST');
  assertNonNegativeIntegerPaise(refundableDepositPaise, 'REFUNDABLE_DEPOSIT');

  const pickupMs = new Date(pickupTimestampUtc).getTime();
  const cancelMs = new Date(cancellationTimestampUtc).getTime();

  if (isNaN(pickupMs) || isNaN(cancelMs)) {
    throw new Error('INVALID_CANCELLATION_TIMESTAMP');
  }

  const secondsBeforePickup = Math.floor((pickupMs - cancelMs) / 1000);
  const totalRentAndGst = baseRentalPaise + totalRentalGstPaise;

  let rentRefundPaise = 0;
  let tierApplied: CancellationRefundResult['tierApplied'];

  if (secondsBeforePickup >= 172800) {
    // 48 hours or more: 100% Rent Refund
    rentRefundPaise = totalRentAndGst;
    tierApplied = 'TIER_48H_FULL_REFUND';
  } else if (secondsBeforePickup >= 86400) {
    // 24 to 48 hours: 50% Rent Refund
    rentRefundPaise = Math.round(totalRentAndGst * 0.5);
    tierApplied = 'TIER_24H_PARTIAL_REFUND';
  } else {
    // Less than 24 hours: 0% Rent Refund
    rentRefundPaise = 0;
    tierApplied = 'TIER_0H_NO_RENT_REFUND';
  }

  const depositRefundPaise = refundableDepositPaise; // 100% deposit refund across all tiers
  const totalRefundPaise = rentRefundPaise + depositRefundPaise;
  const storeCancellationPayoutPaise = totalRentAndGst - rentRefundPaise;

  return {
    bookingId,
    tierApplied,
    secondsBeforePickup,
    rentRefundPaise,
    depositRefundPaise,
    totalRefundPaise,
    storeCancellationPayoutPaise,
    tdsReversalPaise: 0,
  };
}

/**
 * Builds balancing double-entry ledger postings for a pre-pickup cancellation.
 */
export function buildCancellationLedgerPostings(
  journalId: string,
  computation: TaxComputationSnapshot,
  cancellation: CancellationRefundResult
): LedgerPosting[] {
  const totalUnearned = computation.baseRentalPaise + computation.totalRentalGstPaise;
  const deposit = computation.refundableDepositPaise;

  const postings: LedgerPosting[] = [
    // Debit Unearned Rental Escrow to close out unearned booking liability
    {
      accountCode: 'UNEARNED_RENTAL_ESCROW',
      direction: 'DEBIT',
      amountPaise: totalUnearned,
    },
    // Debit Refundable Deposit Liability to close out deposit hold
    {
      accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY',
      direction: 'DEBIT',
      amountPaise: deposit,
    },
  ];

  // Credit PA_ESCROW_CLEARING for the portion refunded to the customer
  if (cancellation.totalRefundPaise > 0) {
    postings.push({
      accountCode: 'PA_ESCROW_CLEARING',
      direction: 'CREDIT',
      amountPaise: cancellation.totalRefundPaise,
    });
  }

  // If store retains a portion (50% or 100% cancellation fee)
  if (cancellation.storeCancellationPayoutPaise > 0) {
    // Calculate proportional tax for the retained portion
    const retainedRatio = cancellation.storeCancellationPayoutPaise / totalUnearned;
    const tdsWithheld = Math.round(computation.incomeTaxTdsPaise * retainedRatio);
    const tcsWithheld = Math.round(computation.totalGstTcsPaise * retainedRatio);
    const netStorePayout = cancellation.storeCancellationPayoutPaise - tdsWithheld - tcsWithheld;

    if (netStorePayout > 0) {
      postings.push({
        accountCode: 'STORE_PAYABLE_NET',
        direction: 'CREDIT',
        amountPaise: netStorePayout,
      });
    }

    if (tdsWithheld > 0) {
      postings.push({
        accountCode: 'TDS_194O_PAYABLE_GOVT',
        direction: 'CREDIT',
        amountPaise: tdsWithheld,
      });
    }

    if (tcsWithheld > 0) {
      // Split TCS if applicable or allocate
      postings.push({
        accountCode: 'TCS_CGST_PAYABLE_GOVT',
        direction: 'CREDIT',
        amountPaise: tcsWithheld,
      });
    }
  }

  // Ensure postings balance strictly
  assertBalancedPostings(postings, journalId);

  return postings;
}
