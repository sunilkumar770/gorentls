/**
 * GoRentls Vehicle Payments Engine — Core Calculation & 4-Gate State Machine
 * Compliant with:
 * - Rent-a-Cab Scheme, 1989 / Rent-a-Motor Cycle Scheme, 1997
 * - Section 194-O, Income-tax Act, 1961 (CBDT Circular 17/2020)
 * - Section 52, CGST Act, 2017 (Notification No. 15/2024-Central Tax)
 * - Rule 46, CGST Rules, 2017
 */

import { roundHalfUpPaise, assertPositiveIntegerPaise, assertNonNegativeIntegerPaise } from './money';
import {
  StoreTaxProfile,
  BookingTaxInput,
  EffectiveTaxConfig,
  TaxComputationSnapshot,
  FourGateStoreRecord,
  FourGateVehicleRecord,
  FourGateListingRecord,
  FourGateBookingEligibilityResult,
} from './types';

/**
 * Computes booking tax snapshot, statutory withholdings, and net store settlement.
 * Strict integer-paise arithmetic; throws if inputs are invalid or CA memo is pending.
 */
export function computeBookingTaxAndSettlement(
  store: StoreTaxProfile,
  booking: BookingTaxInput,
  config: EffectiveTaxConfig
): TaxComputationSnapshot {
  // 1. Enforce Integer Paise & Active CA Sign-off
  assertPositiveIntegerPaise(booking.baseRentalPaise, 'BASE_RENTAL');
  assertNonNegativeIntegerPaise(booking.refundableDepositPaise, 'REFUNDABLE_DEPOSIT');

  if (config.tdsBaseMode === 'TODO_CA') {
    throw new Error('CA_MEMO_REQUIRED: tdsBaseMode is still set to TODO_CA');
  }

  // 2. Rental GST Calculation (SAC 997311 - Rate of Like Goods)
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  const isIntraState = store.stateCode === booking.placeOfSupplyStateCode;

  // Rental GST is charged ONLY when the store is GST_REGULAR_ACTIVE
  if (store.taxStatus === 'GST_REGULAR_ACTIVE') {
    if (isIntraState) {
      const halfRateBps = booking.vehicleGstRateBps / 2;
      cgstPaise = roundHalfUpPaise(booking.baseRentalPaise * halfRateBps, 10000);
      sgstPaise = roundHalfUpPaise(booking.baseRentalPaise * halfRateBps, 10000);
    } else {
      igstPaise = roundHalfUpPaise(booking.baseRentalPaise * booking.vehicleGstRateBps, 10000);
    }
  }

  const totalRentalGstPaise = cgstPaise + sgstPaise + igstPaise;
  const grossCustomerPaymentPaise =
    booking.baseRentalPaise + totalRentalGstPaise + booking.refundableDepositPaise;

  // 3. Section 194-O TDS Base Resolution (CBDT Circular 17/2020)
  const tdsBasePaise =
    config.tdsBaseMode === 'TAXABLE_EXCL_GST'
      ? booking.baseRentalPaise
      : booking.baseRentalPaise + totalRentalGstPaise;

  const updatedCumulativeGrossPaiseFy = store.cumulativeGrossPaiseFy + tdsBasePaise;
  const isIndividualOrHuf = store.entityType === 'INDIVIDUAL' || store.entityType === 'HUF';
  const hasTaxId = store.panFurnished || store.aadhaarFurnished;
  let incomeTaxTdsPaise = 0;
  let tdsCatchUpApplied = false;

  // 4. Section 194-O TDS Threshold & Catch-Up Logic
  if (!hasTaxId) {
    // Proviso to Section 206AA(1): 5% (500 bps) penalty with 0 exemption
    const targetCumulativeTds = roundHalfUpPaise(
      updatedCumulativeGrossPaiseFy * config.tdsNoPanRateBps,
      10000
    );
    incomeTaxTdsPaise = Math.max(0, targetCumulativeTds - store.netTdsDeductedPaiseFy);
  } else if (isIndividualOrHuf && updatedCumulativeGrossPaiseFy <= config.individualHufThresholdPaise) {
    // Individual/HUF with PAN/Aadhaar up to Rs 5,00,000 (50,000,000 paise) = 0 TDS
    incomeTaxTdsPaise = 0;
  } else {
    // Company/LLP/Firm (from Re 0) OR Individual/HUF crossing Rs 5,00,000 threshold
    if (isIndividualOrHuf && store.cumulativeGrossPaiseFy <= config.individualHufThresholdPaise) {
      tdsCatchUpApplied = true;
    }
    const targetCumulativeTds = roundHalfUpPaise(
      updatedCumulativeGrossPaiseFy * config.tdsStandardRateBps,
      10000
    );
    incomeTaxTdsPaise = Math.max(0, targetCumulativeTds - store.netTdsDeductedPaiseFy);
  }

  // 5. Section 52 GST TCS (0.5% total: 25 bps CGST + 25 bps SGST or 50 bps IGST)
  let tcsCgstPaise = 0;
  let tcsSgstPaise = 0;
  let tcsIgstPaise = 0;
  const isUnregistered = store.taxStatus.startsWith('GST_UNREGISTERED');
  const applyTcs =
    store.taxStatus === 'GST_REGULAR_ACTIVE' ||
    (isUnregistered && config.tcsAppliesToUnregistered === true);

  if (applyTcs) {
    if (isIntraState) {
      const halfTcsBps = config.tcsTotalRateBps / 2; // 25 bps = 0.25%
      tcsCgstPaise = roundHalfUpPaise(booking.baseRentalPaise * halfTcsBps, 10000);
      tcsSgstPaise = roundHalfUpPaise(booking.baseRentalPaise * halfTcsBps, 10000);
    } else {
      tcsIgstPaise = roundHalfUpPaise(booking.baseRentalPaise * config.tcsTotalRateBps, 10000);
    }
  }

  const totalGstTcsPaise = tcsCgstPaise + tcsSgstPaise + tcsIgstPaise;

  // 6. Net Settlement Computation
  const netStoreSettlementPaise =
    booking.baseRentalPaise +
    totalRentalGstPaise -
    totalGstTcsPaise -
    incomeTaxTdsPaise;

  return Object.freeze({
    ruleVersionId: config.ruleVersionId,
    customerDocumentType:
      store.taxStatus === 'GST_REGULAR_ACTIVE'
        ? 'GST_TAX_INVOICE_RULE_46'
        : 'RENTAL_RECEIPT_NOT_A_GST_INVOICE',
    baseRentalPaise: booking.baseRentalPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalRentalGstPaise,
    refundableDepositPaise: booking.refundableDepositPaise,
    grossCustomerPaymentPaise,
    tdsBasePaise,
    incomeTaxTdsPaise,
    tdsCatchUpApplied,
    tcsCgstPaise,
    tcsSgstPaise,
    tcsIgstPaise,
    totalGstTcsPaise,
    netStoreSettlementPaise,
    updatedCumulativeGrossPaiseFy,
    updatedNetTdsDeductedPaiseFy: store.netTdsDeductedPaiseFy + incomeTaxTdsPaise,
  });
}

/**
 * Executes the Four-Gate Pre-Flight check and document expiry validation.
 */
export function verifyFourGateBookingEligibility(
  store: FourGateStoreRecord,
  vehicle: FourGateVehicleRecord,
  listing: FourGateListingRecord,
  bookingEndDateUtc: string
): FourGateBookingEligibilityResult {
  const failedGates: string[] = [];
  const reasons: string[] = [];

  // Gate 1: Store KYC & Onboarding
  if (store.onboardingStatus !== 'APPROVED' || !store.kycVerified) {
    failedGates.push('GATE_1_STORE_KYC');
    reasons.push(`Store onboarding status is ${store.onboardingStatus} or KYC unverified`);
  }

  // Gate 2: Commercial Vehicle Compliance
  if (vehicle.vehicleStatus !== 'APPROVED') {
    failedGates.push('GATE_2_VEHICLE_STATUS');
    reasons.push(`Vehicle status is ${vehicle.vehicleStatus}; must be APPROVED`);
  }
  if (vehicle.plateStyle !== 'BLACK_WITH_YELLOW_COMMERCIAL') {
    failedGates.push('GATE_2_COMMERCIAL_PLATE');
    reasons.push('Vehicle must have BLACK_WITH_YELLOW_COMMERCIAL plates under Rent-a-Cab Scheme');
  }
  if (!vehicle.commercialInsuranceActive) {
    failedGates.push('GATE_2_COMMERCIAL_INSURANCE');
    reasons.push('Commercial self-drive insurance policy is inactive');
  }
  if (vehicle.hasHireOrRewardExclusion) {
    failedGates.push('GATE_2_INSURANCE_EXCLUSION');
    reasons.push('Insurance contains prohibited Hire or Reward exclusion clause');
  }

  // Gate 3: Listing State
  if (listing.listingStatus !== 'PUBLISHED') {
    failedGates.push('GATE_3_LISTING_STATUS');
    reasons.push(`Listing status is ${listing.listingStatus}; must be PUBLISHED`);
  }

  // Gate 4: Payment Sub-Merchant Route Account
  if (store.paymentStatus !== 'PAYMENT_ENABLED' || !store.subMerchantAccountId) {
    failedGates.push('GATE_4_PAYMENT_ACCOUNT');
    reasons.push('Store payment status is not PAYMENT_ENABLED or sub-merchant account missing');
  }

  // Collection Model Guard
  if (listing.collectionModel === 'OWNER_COLLECTS_CONTROLLED') {
    failedGates.push('COLLECTION_MODEL_PROHIBITED');
    reasons.push('OWNER_COLLECTS_CONTROLLED is disabled by policy under Explanation to Sec 194-O(1)');
  }

  // Document Expiry Guard
  const bookingEndMs = new Date(bookingEndDateUtc).getTime();
  if (isNaN(bookingEndMs)) {
    failedGates.push('INVALID_BOOKING_END_DATE');
    reasons.push('Booking end date is not a valid UTC ISO string');
  } else {
    const docExpiries = [
      { name: 'RC', date: vehicle.rcExpiryUtc },
      { name: 'Permit', date: vehicle.permitExpiryUtc },
      { name: 'Fitness', date: vehicle.fitnessExpiryUtc },
      { name: 'PUC', date: vehicle.pucExpiryUtc },
      { name: 'Insurance', date: vehicle.insuranceExpiryUtc },
    ];

    let earliestExpiryMs = Infinity;
    let earliestDocName = '';

    for (const doc of docExpiries) {
      const docMs = new Date(doc.date).getTime();
      if (!isNaN(docMs) && docMs < earliestExpiryMs) {
        earliestExpiryMs = docMs;
        earliestDocName = doc.name;
      }
    }

    if (bookingEndMs > earliestExpiryMs) {
      failedGates.push('DOCUMENT_EXPIRY_CONFLICT');
      reasons.push(
        `Booking end date (${bookingEndDateUtc}) exceeds ${earliestDocName} expiry date (${new Date(earliestExpiryMs).toISOString()})`
      );
    }
  }

  return {
    allowed: failedGates.length === 0,
    failedGates,
    reasons,
  };
}
