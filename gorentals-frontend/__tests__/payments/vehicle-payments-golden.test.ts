import { describe, it, expect } from 'vitest';
import { computeBookingTaxAndSettlement, verifyFourGateBookingEligibility } from '@/lib/payments/vehiclePaymentsEngine';
import { evaluateCancellationRefund, buildCancellationLedgerPostings } from '@/lib/payments/cancellation';
import { assertBalancedPostings, LedgerPosting } from '@/lib/payments/money';
import { EffectiveTaxConfig, StoreTaxProfile } from '@/lib/payments/types';

describe('GoRentls Vehicle Payments Engine — Vitest Golden Suite', () => {
  const baseConfig: EffectiveTaxConfig = {
    ruleVersionId: 'v1.2-statutory-2026',
    tdsBaseMode: 'TAXABLE_EXCL_GST',
    tdsStandardRateBps: 10,
    tdsNoPanRateBps: 500,
    individualHufThresholdPaise: 50000000,
    tcsTotalRateBps: 50,
    tcsAppliesToUnregistered: false,
  };

  describe('Suite 1: Integer-Paise Validation & CA Memo Guard', () => {
    it('1.1 rejects non-positive or non-integer base rental', () => {
      const store: StoreTaxProfile = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };

      expect(() => {
        computeBookingTaxAndSettlement(store, {
          vehicleId: 'v1',
          baseRentalPaise: -100,
          vehicleGstRateBps: 1800,
          placeOfSupplyStateCode: '36',
          refundableDepositPaise: 500000,
        }, baseConfig);
      }).toThrowError(/BASE_RENTAL_MUST_BE_POSITIVE_INTEGER_PAISE/);
    });

    it('1.2 throws CA_MEMO_REQUIRED when tdsBaseMode is TODO_CA', () => {
      const store: StoreTaxProfile = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const pendingConfig: EffectiveTaxConfig = { ...baseConfig, tdsBaseMode: 'TODO_CA' };

      expect(() => {
        computeBookingTaxAndSettlement(store, {
          vehicleId: 'v1',
          baseRentalPaise: 1500000,
          vehicleGstRateBps: 1800,
          placeOfSupplyStateCode: '36',
          refundableDepositPaise: 500000,
        }, pendingConfig);
      }).toThrowError(/CA_MEMO_REQUIRED: tdsBaseMode is still set to TODO_CA/);
    });
  });

  describe('Suite 2: Rental GST Calculation (SAC 997311)', () => {
    it('2.1 intra-state split (CGST + SGST)', () => {
      const store: StoreTaxProfile = {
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
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.cgstPaise).toBe(135000);
      expect(res.sgstPaise).toBe(135000);
      expect(res.igstPaise).toBe(0);
      expect(res.totalRentalGstPaise).toBe(270000);
      expect(res.customerDocumentType).toBe('GST_TAX_INVOICE_RULE_46');
    });

    it('2.2 inter-state 100% IGST', () => {
      const store: StoreTaxProfile = {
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
        placeOfSupplyStateCode: '29',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.cgstPaise).toBe(0);
      expect(res.sgstPaise).toBe(0);
      expect(res.igstPaise).toBe(270000);
      expect(res.totalRentalGstPaise).toBe(270000);
    });

    it('2.3 unregistered store 0 GST', () => {
      const store: StoreTaxProfile = {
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

      expect(res.totalRentalGstPaise).toBe(0);
      expect(res.customerDocumentType).toBe('RENTAL_RECEIPT_NOT_A_GST_INVOICE');
    });
  });

  describe('Suite 3: Section 194-O Income-tax TDS Withholding & Catch-Up Logic', () => {
    it('3.1 Individual below 50,000,000 paise threshold incurs 0 TDS', () => {
      const store: StoreTaxProfile = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 20000000,
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.incomeTaxTdsPaise).toBe(0);
      expect(res.tdsCatchUpApplied).toBe(false);
    });

    it('3.2 Threshold-crossing booking applies 0.1% catch-up on full cumulative gross', () => {
      const store: StoreTaxProfile = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 49000000,
        netTdsDeductedPaiseFy: 0,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 2000000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.tdsCatchUpApplied).toBe(true);
      expect(res.incomeTaxTdsPaise).toBe(51000);
    });

    it('3.3 Subsequent bookings deduct only incremental 0.1% TDS', () => {
      const store: StoreTaxProfile = {
        storeId: 's1',
        entityType: 'INDIVIDUAL',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 51000000,
        netTdsDeductedPaiseFy: 51000,
      };
      const res = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1000000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.tdsCatchUpApplied).toBe(false);
      expect(res.incomeTaxTdsPaise).toBe(1000);
    });

    it('3.4 Private Limited deducts 0.1% from Re 0', () => {
      const store: StoreTaxProfile = {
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
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.incomeTaxTdsPaise).toBe(1500);
    });

    it('3.5 Missing PAN triggers 5.0% TDS penalty', () => {
      const store: StoreTaxProfile = {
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
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.incomeTaxTdsPaise).toBe(75000);
    });
  });

  describe('Suite 4: Section 52 GST TCS Allocation', () => {
    it('4.1 intra-state 0.25% CGST + 0.25% SGST', () => {
      const store: StoreTaxProfile = {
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
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      expect(res.tcsCgstPaise).toBe(3750);
      expect(res.tcsSgstPaise).toBe(3750);
      expect(res.tcsIgstPaise).toBe(0);
      expect(res.totalGstTcsPaise).toBe(7500);
    });
  });

  describe('Suite 5: Net Store Settlement Mathematical Invariant', () => {
    it('5.1 verifies net store settlement equation holds strictly', () => {
      const store: StoreTaxProfile = {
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

      expect(res.netStoreSettlementPaise).toBe(1761000);
      expect(res.netStoreSettlementPaise + res.incomeTaxTdsPaise + res.totalGstTcsPaise).toBe(
        res.baseRentalPaise + res.totalRentalGstPaise
      );
    });
  });

  describe('Suite 6: Double-Entry Ledger Balancing Invariant', () => {
    it('6.1 balances Journal #1 (Payment Capture)', () => {
      const postings: LedgerPosting[] = [
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'DEBIT', amountPaise: 2270000 },
        { accountCode: 'UNEARNED_RENTAL_ESCROW', direction: 'CREDIT', amountPaise: 1770000 },
        { accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', direction: 'CREDIT', amountPaise: 500000 },
      ];
      expect(assertBalancedPostings(postings, 'jnl_1')).toBe(true);
    });

    it('6.2 balances Journal #2 (Handover Settlement)', () => {
      const postings: LedgerPosting[] = [
        { accountCode: 'UNEARNED_RENTAL_ESCROW', direction: 'DEBIT', amountPaise: 1770000 },
        { accountCode: 'STORE_PAYABLE_NET', direction: 'CREDIT', amountPaise: 1761000 },
        { accountCode: 'TDS_194O_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: 1500 },
        { accountCode: 'TCS_CGST_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: 3750 },
        { accountCode: 'TCS_SGST_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: 3750 },
      ];
      expect(assertBalancedPostings(postings, 'jnl_2')).toBe(true);
    });

    it('6.3 balances cancellation postings via buildCancellationLedgerPostings', () => {
      const store: StoreTaxProfile = {
        storeId: 's1',
        entityType: 'PRIVATE_LIMITED',
        taxStatus: 'GST_REGULAR_ACTIVE',
        stateCode: '36',
        panFurnished: true,
        aadhaarFurnished: false,
        cumulativeGrossPaiseFy: 0,
        netTdsDeductedPaiseFy: 0,
      };
      const comp = computeBookingTaxAndSettlement(store, {
        vehicleId: 'v1',
        baseRentalPaise: 1500000,
        vehicleGstRateBps: 1800,
        placeOfSupplyStateCode: '36',
        refundableDepositPaise: 500000,
      }, baseConfig);

      const cancelRes = evaluateCancellationRefund(
        'b1',
        comp.baseRentalPaise,
        comp.totalRentalGstPaise,
        comp.refundableDepositPaise,
        '2026-11-05T04:30:00.000Z',
        '2026-11-04T00:00:00.000Z' // 28.5 hours -> 50%
      );

      const postings = buildCancellationLedgerPostings('jnl_cancel', comp, cancelRes);
      expect(assertBalancedPostings(postings, 'jnl_cancel')).toBe(true);
    });
  });

  describe('Suite 7: Pre-Pickup Cancellation Policy Tiers', () => {
    const pickupUtc = '2026-11-05T04:30:00.000Z';

    it('7.1 >= 48h -> 100% rent refund', () => {
      const res = evaluateCancellationRefund('b1', 1500000, 270000, 500000, pickupUtc, '2026-11-03T00:00:00.000Z');
      expect(res.tierApplied).toBe('TIER_48H_FULL_REFUND');
      expect(res.rentRefundPaise).toBe(1770000);
      expect(res.totalRefundPaise).toBe(2270000);
    });

    it('7.2 24h-48h -> 50% rent refund', () => {
      const res = evaluateCancellationRefund('b1', 1500000, 270000, 500000, pickupUtc, '2026-11-04T00:00:00.000Z');
      expect(res.tierApplied).toBe('TIER_24H_PARTIAL_REFUND');
      expect(res.rentRefundPaise).toBe(885000);
    });

    it('7.3 < 24h -> 0% rent refund', () => {
      const res = evaluateCancellationRefund('b1', 1500000, 270000, 500000, pickupUtc, '2026-11-05T00:00:00.000Z');
      expect(res.tierApplied).toBe('TIER_0H_NO_RENT_REFUND');
      expect(res.rentRefundPaise).toBe(0);
      expect(res.totalRefundPaise).toBe(500000);
    });
  });

  describe('Suite 8: Four-Gate Pre-Flight State Machine & Document Expiry Guards', () => {
    const validStore = {
      storeId: 's1',
      onboardingStatus: 'APPROVED' as const,
      kycVerified: true,
      paymentStatus: 'PAYMENT_ENABLED' as const,
      subMerchantAccountId: 'acc_123',
    };

    const validVehicle = {
      vehicleId: 'v1',
      vehicleStatus: 'APPROVED' as const,
      plateStyle: 'BLACK_WITH_YELLOW_COMMERCIAL' as const,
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
      listingStatus: 'PUBLISHED' as const,
      collectionModel: 'PA_ESCROW_ROUTE' as const,
    };

    it('8.1 allows valid booking', () => {
      const res = verifyFourGateBookingEligibility(validStore, validVehicle, validListing, '2026-11-04T00:00:00.000Z');
      expect(res.allowed).toBe(true);
    });

    it('8.2 rejects white private plates', () => {
      const privateVehicle = { ...validVehicle, plateStyle: 'WHITE_PRIVATE' as const };
      const res = verifyFourGateBookingEligibility(validStore, privateVehicle, validListing, '2026-11-04T00:00:00.000Z');
      expect(res.allowed).toBe(false);
      expect(res.failedGates).toContain('GATE_2_COMMERCIAL_PLATE');
    });

    it('8.3 rejects expired vehicle documents', () => {
      const expiredVehicle = { ...validVehicle, pucExpiryUtc: '2026-10-01T00:00:00.000Z' };
      const res = verifyFourGateBookingEligibility(validStore, expiredVehicle, validListing, '2026-11-04T00:00:00.000Z');
      expect(res.allowed).toBe(false);
      expect(res.failedGates).toContain('DOCUMENT_EXPIRY_CONFLICT');
    });
  });
});
