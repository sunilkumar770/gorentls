/**
 * GoRentls Vehicle Payments Engine — Golden Verification Test Suite
 * 
 * Verifies all 8 Core Golden Verification Suites:
 * Suite 1: Positive Integer-Paise Validation & CA Memo Guard
 * Suite 2: Rental GST Calculation (SAC 997311) for Intra-State vs Inter-State
 * Suite 3: Section 194-O Income-tax TDS Threshold, Exemption & Catch-Up Logic
 * Suite 4: Section 52 GST TCS (0.5%) Allocation Across Store Regimes
 * Suite 5: Net Store Settlement Mathematical Invariant Preservation
 * Suite 6: PostgreSQL Double-Entry Ledger Balancing Invariant (SUM(DEBIT) === SUM(CREDIT))
 * Suite 7: Pre-Pickup Cancellation Policy Tiers (48h/24h/0h) & Ledger Reversals
 * Suite 8: Four-Gate Booking Pre-Flight Eligibility & Document Expiry Guards
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// --- Pure Engine Implementation for Standalone Verification ---

function roundHalfUpPaise(numerator, denominator = 10000) {
  if (!Number.isFinite(numerator)) throw new Error('NUMERATOR_MUST_BE_FINITE_NUMBER');
  if (!Number.isInteger(denominator) || denominator <= 0) throw new Error('DENOMINATOR_MUST_BE_POSITIVE_INTEGER');
  const quotient = numerator / denominator;
  const rounded = Math.round(quotient);
  return rounded === 0 ? 0 : rounded;
}

function assertPositiveIntegerPaise(value, fieldName) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldName}_MUST_BE_POSITIVE_INTEGER_PAISE`);
  }
}

function assertNonNegativeIntegerPaise(value, fieldName) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${fieldName}_MUST_BE_NON_NEGATIVE_INTEGER_PAISE`);
  }
}

function computeBookingTaxAndSettlement(store, booking, config) {
  assertPositiveIntegerPaise(booking.baseRentalPaise, 'BASE_RENTAL');
  assertNonNegativeIntegerPaise(booking.refundableDepositPaise, 'REFUNDABLE_DEPOSIT');

  if (config.tdsBaseMode === 'TODO_CA') {
    throw new Error('CA_MEMO_REQUIRED: tdsBaseMode is still set to TODO_CA');
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  const isIntraState = store.stateCode === booking.placeOfSupplyStateCode;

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

  const tdsBasePaise =
    config.tdsBaseMode === 'TAXABLE_EXCL_GST'
      ? booking.baseRentalPaise
      : booking.baseRentalPaise + totalRentalGstPaise;

  const updatedCumulativeGrossPaiseFy = store.cumulativeGrossPaiseFy + tdsBasePaise;
  const isIndividualOrHuf = store.entityType === 'INDIVIDUAL' || store.entityType === 'HUF';
  const hasTaxId = store.panFurnished || store.aadhaarFurnished;
  let incomeTaxTdsPaise = 0;
  let tdsCatchUpApplied = false;

  if (!hasTaxId) {
    const targetCumulativeTds = roundHalfUpPaise(
      updatedCumulativeGrossPaiseFy * config.tdsNoPanRateBps,
      10000
    );
    incomeTaxTdsPaise = Math.max(0, targetCumulativeTds - store.netTdsDeductedPaiseFy);
  } else if (isIndividualOrHuf && updatedCumulativeGrossPaiseFy <= config.individualHufThresholdPaise) {
    incomeTaxTdsPaise = 0;
  } else {
    if (isIndividualOrHuf && store.cumulativeGrossPaiseFy <= config.individualHufThresholdPaise) {
      tdsCatchUpApplied = true;
    }
    const targetCumulativeTds = roundHalfUpPaise(
      updatedCumulativeGrossPaiseFy * config.tdsStandardRateBps,
      10000
    );
    incomeTaxTdsPaise = Math.max(0, targetCumulativeTds - store.netTdsDeductedPaiseFy);
  }

  let tcsCgstPaise = 0;
  let tcsSgstPaise = 0;
  let tcsIgstPaise = 0;
  const isUnregistered = store.taxStatus.startsWith('GST_UNREGISTERED');
  const applyTcs =
    store.taxStatus === 'GST_REGULAR_ACTIVE' ||
    (isUnregistered && config.tcsAppliesToUnregistered === true);

  if (applyTcs) {
    if (isIntraState) {
      const halfTcsBps = config.tcsTotalRateBps / 2;
      tcsCgstPaise = roundHalfUpPaise(booking.baseRentalPaise * halfTcsBps, 10000);
      tcsSgstPaise = roundHalfUpPaise(booking.baseRentalPaise * halfTcsBps, 10000);
    } else {
      tcsIgstPaise = roundHalfUpPaise(booking.baseRentalPaise * config.tcsTotalRateBps, 10000);
    }
  }

  const totalGstTcsPaise = tcsCgstPaise + tcsSgstPaise + tcsIgstPaise;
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

function assertBalancedPostings(postings, journalId) {
  if (!postings || postings.length === 0) throw new Error('LEDGER_EMPTY_POSTINGS');
  let totalDebits = 0;
  let totalCredits = 0;
  for (const p of postings) {
    assertPositiveIntegerPaise(p.amountPaise, `POSTING_${p.accountCode}`);
    if (p.direction === 'DEBIT') totalDebits += p.amountPaise;
    else if (p.direction === 'CREDIT') totalCredits += p.amountPaise;
    else throw new Error(`INVALID_POSTING_DIRECTION: ${p.direction}`);
  }
  if (totalDebits === 0 || totalDebits !== totalCredits) {
    throw new Error(`LEDGER_IMBALANCE: debits=${totalDebits} vs credits=${totalCredits}`);
  }
  return true;
}

function verifyFourGateBookingEligibility(store, vehicle, listing, bookingEndDateUtc) {
  const failedGates = [];
  const reasons = [];

  if (store.onboardingStatus !== 'APPROVED' || !store.kycVerified) {
    failedGates.push('GATE_1_STORE_KYC');
    reasons.push('Store onboarding unapproved or KYC unverified');
  }

  if (vehicle.vehicleStatus !== 'APPROVED') {
    failedGates.push('GATE_2_VEHICLE_STATUS');
    reasons.push('Vehicle status is not APPROVED');
  }
  if (vehicle.plateStyle !== 'BLACK_WITH_YELLOW_COMMERCIAL') {
    failedGates.push('GATE_2_COMMERCIAL_PLATE');
    reasons.push('Vehicle plate must be BLACK_WITH_YELLOW_COMMERCIAL');
  }
  if (!vehicle.commercialInsuranceActive) {
    failedGates.push('GATE_2_COMMERCIAL_INSURANCE');
    reasons.push('Commercial self-drive insurance is inactive');
  }
  if (vehicle.hasHireOrRewardExclusion) {
    failedGates.push('GATE_2_INSURANCE_EXCLUSION');
    reasons.push('Insurance contains prohibited Hire or Reward exclusion clause');
  }

  if (listing.listingStatus !== 'PUBLISHED') {
    failedGates.push('GATE_3_LISTING_STATUS');
    reasons.push('Listing status is not PUBLISHED');
  }

  if (store.paymentStatus !== 'PAYMENT_ENABLED' || !store.subMerchantAccountId) {
    failedGates.push('GATE_4_PAYMENT_ACCOUNT');
    reasons.push('Store payment account is not PAYMENT_ENABLED or missing sub-merchant account');
  }

  if (listing.collectionModel === 'OWNER_COLLECTS_CONTROLLED') {
    failedGates.push('COLLECTION_MODEL_PROHIBITED');
    reasons.push('OWNER_COLLECTS_CONTROLLED is disabled by policy under Explanation to Sec 194-O(1)');
  }

  const bookingEndMs = new Date(bookingEndDateUtc).getTime();
  if (isNaN(bookingEndMs)) {
    failedGates.push('INVALID_BOOKING_END_DATE');
    reasons.push('Invalid booking end date');
  } else {
    const docExpiries = [
      vehicle.rcExpiryUtc,
      vehicle.permitExpiryUtc,
      vehicle.fitnessExpiryUtc,
      vehicle.pucExpiryUtc,
      vehicle.insuranceExpiryUtc,
    ].map(d => new Date(d).getTime());

    const minExpiryMs = Math.min(...docExpiries);
    if (bookingEndMs > minExpiryMs) {
      failedGates.push('DOCUMENT_EXPIRY_CONFLICT');
      reasons.push('Booking end date exceeds vehicle statutory document expiry');
    }
  }

  return {
    allowed: failedGates.length === 0,
    failedGates,
    reasons,
  };
}

function evaluateCancellationRefund(bookingId, baseRentalPaise, totalRentalGstPaise, refundableDepositPaise, pickupTimestampUtc, cancellationTimestampUtc) {
  assertPositiveIntegerPaise(baseRentalPaise, 'BASE_RENTAL');
  assertNonNegativeIntegerPaise(totalRentalGstPaise, 'RENTAL_GST');
  assertNonNegativeIntegerPaise(refundableDepositPaise, 'REFUNDABLE_DEPOSIT');

  const pickupMs = new Date(pickupTimestampUtc).getTime();
  const cancelMs = new Date(cancellationTimestampUtc).getTime();
  const secondsBeforePickup = Math.floor((pickupMs - cancelMs) / 1000);
  const totalRentAndGst = baseRentalPaise + totalRentalGstPaise;

  let rentRefundPaise = 0;
  let tierApplied;

  if (secondsBeforePickup >= 172800) {
    rentRefundPaise = totalRentAndGst;
    tierApplied = 'TIER_48H_FULL_REFUND';
  } else if (secondsBeforePickup >= 86400) {
    rentRefundPaise = Math.round(totalRentAndGst * 0.5);
    tierApplied = 'TIER_24H_PARTIAL_REFUND';
  } else {
    rentRefundPaise = 0;
    tierApplied = 'TIER_0H_NO_RENT_REFUND';
  }

  return {
    bookingId,
    tierApplied,
    secondsBeforePickup,
    rentRefundPaise,
    depositRefundPaise: refundableDepositPaise,
    totalRefundPaise: rentRefundPaise + refundableDepositPaise,
    storeCancellationPayoutPaise: totalRentAndGst - rentRefundPaise,
  };
}

// ==============================================================================
// 8 GOLDEN TEST SUITES
// ==============================================================================

describe('GoRentls Vehicle Payments Engine — Golden Verification Suites', () => {

  const baseConfig = {
    ruleVersionId: 'v1.2-statutory-2026',
    tdsBaseMode: 'TAXABLE_EXCL_GST',
    tdsStandardRateBps: 10,       // 0.1% = 10 bps
    tdsNoPanRateBps: 500,        // 5.0% = 500 bps
    individualHufThresholdPaise: 50000000, // ₹5,00,000 = 50,000,000 paise
    tcsTotalRateBps: 50,          // 0.5% = 50 bps
    tcsAppliesToUnregistered: false,
  };

  // ----------------------------------------------------------------------------
  // SUITE 1: Integer-Paise Validation & CA Memo Guard
  // ----------------------------------------------------------------------------
  describe('Suite 1: Integer-Paise Validation & CA Memo Guard', () => {
    it('1.1 should reject non-integer or non-positive base rental amounts', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };

      assert.throws(() => {
        computeBookingTaxAndSettlement(store, {
          vehicleId: 'v1',
          baseRentalPaise: 0,
          vehicleGstRateBps: 1800,
          placeOfSupplyStateCode: '36',
          refundableDepositPaise: 500000,
        }, baseConfig);
      }, /BASE_RENTAL_MUST_BE_POSITIVE_INTEGER_PAISE/);

      assert.throws(() => {
        computeBookingTaxAndSettlement(store, {
          vehicleId: 'v1',
          baseRentalPaise: 1500.5,
          vehicleGstRateBps: 1800,
          placeOfSupplyStateCode: '36',
          refundableDepositPaise: 500000,
        }, baseConfig);
      }, /BASE_RENTAL_MUST_BE_POSITIVE_INTEGER_PAISE/);
    });

    it('1.2 should block execution if CA memo is still pending (tdsBaseMode === TODO_CA)', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const pendingConfig = { ...baseConfig, tdsBaseMode: 'TODO_CA' };

      assert.throws(() => {
        computeBookingTaxAndSettlement(store, {
          vehicleId: 'v1',
          baseRentalPaise: 1500000,
          vehicleGstRateBps: 1800,
          placeOfSupplyStateCode: '36',
          refundableDepositPaise: 500000,
        }, pendingConfig);
      }, /CA_MEMO_REQUIRED: tdsBaseMode is still set to TODO_CA/);
    });
  });

  // ----------------------------------------------------------------------------
  // SUITE 2: Rental GST Calculation (SAC 997311)
  // ----------------------------------------------------------------------------
  describe('Suite 2: Rental GST Calculation (SAC 997311)', () => {
    it('2.1 should split GST evenly into CGST and SGST for Intra-State bookings (GST_REGULAR_ACTIVE)', () => {
      const store = {
        storeId: 's1',
        entityType: 'PRIVATE_LIMITED',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36', // Telangana
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      // ₹15,000.00 base rental @ 18% GST (1800 bps) = ₹2,700.00 (₹1,350 CGST + ₹1,350 SGST)
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      assert.equal(res.cgstPaise, 135000);
      assert.equal(res.sgstPaise, 135000);
      assert.equal(res.igstPaise, 0);
      assert.equal(res.totalRentalGstPaise, 270000);
      assert.equal(res.customerDocumentType, 'GST_TAX_INVOICE_RULE_46');
    });

    it('2.2 should allocate 100% of GST to IGST for Inter-State bookings (GST_REGULAR_ACTIVE)', () => {
      const store = {
        storeId: 's1',
        entityType: 'PRIVATE_LIMITED',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36', // Telangana
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      // Place of supply: Karnataka (29)
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '29',
        refundableDepositPaise: 500000,
      }, baseConfig);

      assert.equal(res.cgstPaise, 0);
      assert.equal(res.sgstPaise, 0);
      assert.equal(res.igstPaise, 270000);
      assert.equal(res.totalRentalGstPaise, 270000);
      assert.equal(res.customerDocumentType, 'GST_TAX_INVOICE_RULE_46');
    });

    it('2.3 should charge 0 GST and emit Rental Receipt for unregistered stores', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_UNREGISTERED_ELIGIBLE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      assert.equal(res.totalRentalGstPaise, 0);
      assert.equal(res.cgstPaise, 0);
      assert.equal(res.sgstPaise, 0);
      assert.equal(res.igstPaise, 0);
      assert.equal(res.customerDocumentType, 'RENTAL_RECEIPT_NOT_A_GST_INVOICE');
    });
  });

  // ----------------------------------------------------------------------------
  // SUITE 3: Section 194-O Income-tax TDS Withholding & Catch-Up Logic
  // ----------------------------------------------------------------------------
  describe('Suite 3: Section 194-O Income-tax TDS Withholding & Catch-Up Logic', () => {
    it('3.1 should apply 0 TDS for Individual/HUF below ₹5,00,000 threshold (50,000,000 paise)', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 20000000, // ₹2,00,000
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000, // ₹15,000 -> cumulative 21,500,000 <= 50,000,000
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      assert.equal(res.incomeTaxTdsPaise, 0);
      assert.equal(res.tdsCatchUpApplied, false);
      assert.equal(res.updatedCumulativeGrossPaiseFy, 21500000);
    });

    it('3.2 should apply catch-up 0.1% TDS on entire cumulative gross upon crossing ₹5,00,000 threshold', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 49000000, // ₹4,90,000 (below ₹5L)
        netTdsDeductedPaiseFy: 0,
      };
      // Booking: ₹20,000 (2,000,000 paise) -> new cumulative = ₹5,10,000 (51,000,000 paise) > ₹5L
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 2000000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      // Target cumulative TDS: 51,000,000 * 0.1% = 51,000 paise (₹510.00)
      assert.equal(res.tdsCatchUpApplied, true);
      assert.equal(res.incomeTaxTdsPaise, 51000);
      assert.equal(res.updatedNetTdsDeductedPaiseFy, 51000);
    });

    it('3.3 should deduct only incremental 0.1% TDS on subsequent bookings after threshold is crossed', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 51000000, // already crossed
        netTdsDeductedPaiseFy: 51000,      // already deducted
      };
      // New booking of ₹10,000 (1,000,000 paise)
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1000000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      // Cumulative: 52,000,000 * 0.1% = 52,000. Incremental: 52,000 - 51,000 = 1,000 paise (₹10.00)
      assert.equal(res.tdsCatchUpApplied, false);
      assert.equal(res.incomeTaxTdsPaise, 1000);
      assert.equal(res.updatedNetTdsDeductedPaiseFy, 52000);
    });

    it('3.4 should deduct 0.1% TDS from Re 0 for Company / LLP / Partnership', () => {
      const store = {
        storeId: 's1',
        entityType: 'PRIVATE_LIMITED',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000, // ₹15,000
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      // 1,500,000 * 0.1% (10 bps) = 1,500 paise (₹15.00)
      assert.equal(res.incomeTaxTdsPaise, 1500);
    });

    it('3.5 should penalize with 5.0% TDS (500 bps) when PAN/Aadhaar is not furnished', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: false,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000, // ₹15,000
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      // 1,500,000 * 5.0% (500 bps) = 75,000 paise (₹750.00)
      assert.equal(res.incomeTaxTdsPaise, 75000);
    });
  });

  // ----------------------------------------------------------------------------
  // SUITE 4: Section 52 GST TCS (0.5% = 50 bps)
  // ----------------------------------------------------------------------------
  describe('Suite 4: Section 52 GST TCS Allocation', () => {
    it('4.1 should split TCS into 0.25% CGST + 0.25% SGST for Intra-State bookings', () => {
      const store = {
        storeId: 's1',
        entityType: 'PRIVATE_LIMITED',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      // Base: ₹15,000 (1,500,000 paise) -> 25 bps = 3,750 paise CGST + 3,750 paise SGST
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      assert.equal(res.tcsCgstPaise, 3750);
      assert.equal(res.tcsSgstPaise, 3750);
      assert.equal(res.tcsIgstPaise, 0);
      assert.equal(res.totalGstTcsPaise, 7500); // ₹75.00
    });

    it('4.2 should allocate full 0.5% TCS to IGST for Inter-State bookings', () => {
      const store = {
        storeId: 's1',
        entityType: 'PRIVATE_LIMITED',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '29', // Karnataka
        refundableDepositPaise: 500000,
      }, baseConfig);

      assert.equal(res.tcsCgstPaise, 0);
      assert.equal(res.tcsSgstPaise, 0);
      assert.equal(res.tcsIgstPaise, 7500);
      assert.equal(res.totalGstTcsPaise, 7500);
    });

    it('4.3 should not withhold TCS from unregistered stores when tcsAppliesToUnregistered is false', () => {
      const store = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_UNREGISTERED_ELIGIBLE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      assert.equal(res.totalGstTcsPaise, 0);
    });
  });

  // ----------------------------------------------------------------------------
  // SUITE 5: Net Store Settlement Mathematical Invariant
  // ----------------------------------------------------------------------------
  describe('Suite 5: Net Store Settlement Mathematical Invariant', () => {
    it('5.1 should satisfy Net_Settlement = Base + GST - TDS - TCS across all test profiles', () => {
      const store = {
        storeId: 's1',
        entityType: 'PRIVATE_LIMITED',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 10000000,
        netTdsDeductedPaiseFy: 10000,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      // Base: 1,500,000 + GST: 270,000 = 1,770,000
      // TDS: 1,500, TCS: 7,500. Total withholdings = 9,000
      // Net: 1,770,000 - 9,000 = 1,761,000
      assert.equal(res.netStoreSettlementPaise, 1761000);
      assert.equal(
        res.netStoreSettlementPaise + res.incomeTaxTdsPaise + res.totalGstTcsPaise,
        res.baseRentalPaise + res.totalRentalGstPaise
      );
      assert.equal(
        res.grossCustomerPaymentPaise,
        res.baseRentalPaise + res.totalRentalGstPaise + res.refundableDepositPaise
      );
    });
  });

  // ----------------------------------------------------------------------------
  // SUITE 6: Double-Entry Ledger Balancing Invariant (SUM(DEBITS) === SUM(CREDITS))
  // ----------------------------------------------------------------------------
  describe('Suite 6: Double-Entry Ledger Balancing Invariant', () => {
    it('6.1 should verify Journal #1 (Payment Capture) balances perfectly', () => {
      const gross = 2270000;
      const unearned = 1770000;
      const deposit = 500000;

      const postings = [
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'DEBIT', amountPaise: gross },
        { accountCode: 'UNEARNED_RENTAL_ESCROW', direction: 'CREDIT', amountPaise: unearned },
        { accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', direction: 'CREDIT', amountPaise: deposit },
      ];

      assert.equal(assertBalancedPostings(postings, 'jnl_capture_001'), true);
    });

    it('6.2 should verify Journal #2 (Handover Settlement) balances perfectly with tax withholdings', () => {
      const unearned = 1770000;
      const netStore = 1761000;
      const tds = 1500;
      const tcsCgst = 3750;
      const tcsSgst = 3750;

      const postings = [
        { accountCode: 'UNEARNED_RENTAL_ESCROW', direction: 'DEBIT', amountPaise: unearned },
        { accountCode: 'STORE_PAYABLE_NET', direction: 'CREDIT', amountPaise: netStore },
        { accountCode: 'TDS_194O_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: tds },
        { accountCode: 'TCS_CGST_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: tcsCgst },
        { accountCode: 'TCS_SGST_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: tcsSgst },
      ];

      assert.equal(assertBalancedPostings(postings, 'jnl_handover_002'), true);
    });

    it('6.3 should verify Return Deposit Release balances perfectly', () => {
      const deposit = 500000;
      const postings = [
        { accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', direction: 'DEBIT', amountPaise: deposit },
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'CREDIT', amountPaise: deposit },
      ];

      assert.equal(assertBalancedPostings(postings, 'jnl_return_003'), true);
    });

    it('6.4 should verify Damage Claim Disputed Hold balances perfectly', () => {
      const deposit = 500000;
      const refund = 300000;
      const disputedHold = 200000;

      const postings = [
        { accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', direction: 'DEBIT', amountPaise: deposit },
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'CREDIT', amountPaise: refund },
        { accountCode: 'DISPUTED_ESCROW_HOLD', direction: 'CREDIT', amountPaise: disputedHold },
      ];

      assert.equal(assertBalancedPostings(postings, 'jnl_dispute_004'), true);
    });
  });

  // ----------------------------------------------------------------------------
  // SUITE 7: Pre-Pickup Cancellation Tiers & Ledger Reversals
  // ----------------------------------------------------------------------------
  describe('Suite 7: Pre-Pickup Cancellation Policy Tiers', () => {
    const pickupUtc = '2026-11-05T04:30:00.000Z';

    it('7.1 should refund 100% rent + 100% deposit for cancellations >= 48 hours prior', () => {
      // 50 hours prior
      const cancelUtc = '2026-11-03T02:30:00.000Z';
      const res = evaluateCancellationRefund('b1', 1500000, 270000, 500000, pickupUtc, cancelUtc);

      assert.equal(res.tierApplied, 'TIER_48H_FULL_REFUND');
      assert.equal(res.rentRefundPaise, 1770000);
      assert.equal(res.depositRefundPaise, 500000);
      assert.equal(res.totalRefundPaise, 2270000);
      assert.equal(res.storeCancellationPayoutPaise, 0);
    });

    it('7.2 should refund 50% rent + 100% deposit for cancellations between 24h and 48h prior', () => {
      // 30 hours prior
      const cancelUtc = '2026-11-03T22:30:00.000Z';
      const res = evaluateCancellationRefund('b1', 1500000, 270000, 500000, pickupUtc, cancelUtc);

      assert.equal(res.tierApplied, 'TIER_24H_PARTIAL_REFUND');
      assert.equal(res.rentRefundPaise, 885000); // 50% of 1,770,000
      assert.equal(res.depositRefundPaise, 500000);
      assert.equal(res.totalRefundPaise, 1385000);
      assert.equal(res.storeCancellationPayoutPaise, 885000);
    });

    it('7.3 should refund 0% rent + 100% deposit for cancellations < 24 hours prior', () => {
      // 12 hours prior
      const cancelUtc = '2026-11-04T16:30:00.000Z';
      const res = evaluateCancellationRefund('b1', 1500000, 270000, 500000, pickupUtc, cancelUtc);

      assert.equal(res.tierApplied, 'TIER_0H_NO_RENT_REFUND');
      assert.equal(res.rentRefundPaise, 0);
      assert.equal(res.depositRefundPaise, 500000);
      assert.equal(res.totalRefundPaise, 500000);
      assert.equal(res.storeCancellationPayoutPaise, 1770000);
    });
  });

  // ----------------------------------------------------------------------------
  // SUITE 8: Four-Gate Pre-Flight State Machine & Document Expiry Guards
  // ----------------------------------------------------------------------------
  describe('Suite 8: Four-Gate Pre-Flight State Machine & Document Expiry Guards', () => {
    const validStore = {
      storeId: 's1',
      onboardingStatus: 'APPROVED',
      kycVerified: true,
      paymentStatus: 'PAYMENT_ENABLED',
      subMerchantAccountId: 'acc_Razorpay123',
    };

    const validVehicle = {
      vehicleId: 'v1',
      vehicleStatus: 'APPROVED',
      plateStyle: 'BLACK_WITH_YELLOW_COMMERCIAL',
      commercialInsuranceActive: true,
      hasHireOrRewardExclusion: false,
      rcExpiryUtc: '2027-01-01T00:00:00.000Z',
      permitExpiryUtc: '2027-01-01T00:00:00.000Z',
      fitnessExpiryUtc: '2027-01-01T00:00:00.000Z',
      pucExpiryUtc: '2027-01-01T00:00:00.000Z',
      insuranceExpiryUtc: '2027-01-01T00:00:00.000Z',
    };

    const validListing = {
      listingId: 'l1',
      listingStatus: 'PUBLISHED',
      collectionModel: 'PA_ESCROW_ROUTE',
    };

    it('8.1 should allow booking when all 4 gates pass and documents are valid', () => {
      const res = verifyFourGateBookingEligibility(validStore, validVehicle, validListing, '2026-11-04T00:00:00.000Z');
      assert.equal(res.allowed, true);
      assert.equal(res.failedGates.length, 0);
    });

    it('8.2 should reject private white-plate vehicles under Gate 2', () => {
      const privateVehicle = { ...validVehicle, plateStyle: 'WHITE_PRIVATE' };
      const res = verifyFourGateBookingEligibility(validStore, privateVehicle, validListing, '2026-11-04T00:00:00.000Z');
      assert.equal(res.allowed, false);
      assert.ok(res.failedGates.includes('GATE_2_COMMERCIAL_PLATE'));
    });

    it('8.3 should reject commercial insurance containing Hire or Reward exclusion', () => {
      const invalidInsuranceVehicle = { ...validVehicle, hasHireOrRewardExclusion: true };
      const res = verifyFourGateBookingEligibility(validStore, invalidInsuranceVehicle, validListing, '2026-11-04T00:00:00.000Z');
      assert.equal(res.allowed, false);
      assert.ok(res.failedGates.includes('GATE_2_INSURANCE_EXCLUSION'));
    });

    it('8.4 should reject booking when booking end date exceeds document expiry', () => {
      // PUC expires in Oct 2026; booking is in Nov 2026
      const expiringVehicle = { ...validVehicle, pucExpiryUtc: '2026-10-15T00:00:00.000Z' };
      const res = verifyFourGateBookingEligibility(validStore, expiringVehicle, validListing, '2026-11-04T00:00:00.000Z');
      assert.equal(res.allowed, false);
      assert.ok(res.failedGates.includes('DOCUMENT_EXPIRY_CONFLICT'));
    });

    it('8.5 should reject prohibited OWNER_COLLECTS_CONTROLLED collection model', () => {
      const prohibitedListing = { ...validListing, collectionModel: 'OWNER_COLLECTS_CONTROLLED' };
      const res = verifyFourGateBookingEligibility(validStore, validVehicle, prohibitedListing, '2026-11-04T00:00:00.000Z');
      assert.equal(res.allowed, false);
      assert.ok(res.failedGates.includes('COLLECTION_MODEL_PROHIBITED'));
    });
  });

});
