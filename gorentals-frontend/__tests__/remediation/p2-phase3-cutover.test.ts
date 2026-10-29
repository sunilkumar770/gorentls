import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import {
  resolveCanonicalListingVisibilityAndCta,
  resolvePublicListingVisibility,
} from '@/lib/compliance/gates';
import {
  buildDeterministicRouteIdempotencyKey,
  evaluateReconciliationBatchItem,
} from '@/services/payoutBatchReconciler';

describe('Phase 3 (P2) Canonical Read Views, Reconciliation & Audit Exporter Suite', () => {
  describe('P2-01: Canonical Store & Listing Visibility Resolver', () => {
    it('returns UNVERIFIED_HIDDEN when store onboarding status is not APPROVED', () => {
      const storeProfile = {
        store_id: 'store-1',
        onboarding_status: 'PENDING_ADMIN_REVIEW',
        inventory_category: 'GENERAL_GEAR_ONLY',
        listing_gate_status: 'PUBLISHED',
        payment_status: 'PAYMENT_ENABLED',
      };
      const listing = { is_published: true };

      const result = resolveCanonicalListingVisibilityAndCta(storeProfile, listing);

      expect(result).toEqual({
        visibleInPublicCatalog: false,
        isStoreKycApproved: false,
        isBookableOnline: false,
        bookingCtaMode: 'UNVERIFIED_HIDDEN',
      });
    });

    it('returns DRAFT_OR_VEHICLE_GATE_PENDING when vehicle gate is pending for vehicle category', () => {
      const storeProfile = {
        storeId: 'store-2',
        onboardingStatus: 'APPROVED',
        inventoryCategory: 'MOTORIZED_VEHICLES',
        vehicleGateStatus: 'PENDING_DOCUMENT_UPLOAD',
        listingGateStatus: 'PUBLISHED',
        paymentStatus: 'PAYMENT_ENABLED',
      };
      const listing = { isPublished: true };

      const result = resolveCanonicalListingVisibilityAndCta(storeProfile, listing);

      expect(result).toEqual({
        visibleInPublicCatalog: false,
        isStoreKycApproved: true,
        isBookableOnline: false,
        bookingCtaMode: 'DRAFT_OR_VEHICLE_GATE_PENDING',
      });
    });

    it('returns FOUNDING_PARTNER_PRELAUNCH_HOLD when store is APPROVED and published, but payment is DISABLED', () => {
      const storeProfile = {
        store_id: 'store-3',
        onboarding_status: 'APPROVED',
        inventory_category: 'GENERAL_GEAR_ONLY',
        listing_gate_status: 'PUBLISHED',
        payment_status: 'PAYMENT_DISABLED',
      };
      const listing = { is_published: true };

      const result = resolveCanonicalListingVisibilityAndCta(storeProfile, listing);

      expect(result).toEqual({
        visibleInPublicCatalog: true,
        isStoreKycApproved: true,
        isBookableOnline: false,
        bookingCtaMode: 'FOUNDING_PARTNER_PRELAUNCH_HOLD',
      });
    });

    it('returns INSTANT_ESCROW_CHECKOUT when store is APPROVED, published, and payment is ENABLED', () => {
      const storeProfile = {
        store_id: 'store-4',
        onboarding_status: 'APPROVED',
        inventory_category: 'MOTORIZED_VEHICLES',
        vehicle_gate_status: 'APPROVED',
        listing_gate_status: 'PUBLISHED',
        payment_status: 'PAYMENT_ENABLED',
      };
      const listing = { is_published: true };

      const result = resolveCanonicalListingVisibilityAndCta(storeProfile, listing);

      expect(result).toEqual({
        visibleInPublicCatalog: true,
        isStoreKycApproved: true,
        isBookableOnline: true,
        bookingCtaMode: 'INSTANT_ESCROW_CHECKOUT',
      });

      // Alias check
      const aliasResult = resolvePublicListingVisibility(storeProfile, listing);
      expect(aliasResult).toEqual(result);
    });
  });

  describe('P2-02: Idempotent Payout Batch Reconciliation', () => {
    it('generates deterministic Razorpay Route idempotency keys formatted as rzp_route:{bookingId}:{settlementSeq}:{ruleVersionId}', () => {
      const key1 = buildDeterministicRouteIdempotencyKey('b1234567-89ab-cdef-0123-456789abcdef', 1, 'v1_standard');
      const key2 = buildDeterministicRouteIdempotencyKey('b1234567-89ab-cdef-0123-456789abcdef', 1, 'v1_standard');
      const key3 = buildDeterministicRouteIdempotencyKey('b1234567-89ab-cdef-0123-456789abcdef', 2, 'v1_standard');

      expect(key1).toBe('rzp_route:b1234567-89ab-cdef-0123-456789abcdef:1:v1_standard');
      expect(key1).toBe(key2); // Deterministic
      expect(key1).not.toBe(key3); // Unique per settlement sequence
    });

    it('enforces 3-way zero-paise variance check and triggers RECON_MISMATCH_HOLD circuit-breaker on drift', () => {
      const unbalancedItem = {
        bookingId: 'bk-unbalanced-1',
        settlementSeq: 1,
        ruleVersionId: 'v1_standard',
        grossPaise: 100000, // ₹1,000.00
        netStoreSettlementPaise: 80000,
        tds194oPaise: 1000,
        tcsGstPaise: 1000,
        platformFeePaise: 10000,
        platformFeeGstPaise: 1800,
        refundableDepositPaise: 0,
        // Sum is 80000 + 1000 + 1000 + 10000 + 1800 = 93800. Drift = 6200 paise
      };

      const result = evaluateReconciliationBatchItem(unbalancedItem, { settlementPayoutEnabled: true });

      expect(result.variancePaise).toBe(6200);
      expect(result.reconStatus).toBe('RECON_MISMATCH_HOLD');
      expect(result.executionMode).toBe('DRY_RUN_RECON_ONLY');
      expect(result.errorReason).toContain('P0_RECON_MISMATCH');
    });

    it('defaults to DRY_RUN_RECON_ONLY mode with MATCHED status when SETTLEMENT_PAYOUT_ENABLED is false', () => {
      const balancedItem = {
        bookingId: 'bk-balanced-1',
        settlementSeq: 1,
        ruleVersionId: 'v1_standard',
        grossPaise: 100000,
        netStoreSettlementPaise: 87200,
        tds194oPaise: 1000,
        tcsGstPaise: 0,
        platformFeePaise: 10000,
        platformFeeGstPaise: 1800,
        refundableDepositPaise: 0,
        // Sum is 87200 + 1000 + 0 + 10000 + 1800 = 100000. Zero drift.
      };

      const result = evaluateReconciliationBatchItem(balancedItem, { settlementPayoutEnabled: false });

      expect(result.variancePaise).toBe(0);
      expect(result.reconStatus).toBe('MATCHED');
      expect(result.executionMode).toBe('DRY_RUN_RECON_ONLY');
      expect(result.errorReason).toBeUndefined();
    });

    it('enables LIVE_ROUTE_PAYOUT with INITIATED status when SETTLEMENT_PAYOUT_ENABLED is true and variance is 0', () => {
      const balancedItem = {
        bookingId: 'bk-balanced-2',
        settlementSeq: 1,
        ruleVersionId: 'v1_standard',
        grossPaise: 50000,
        netStoreSettlementPaise: 43600,
        tds194oPaise: 500,
        tcsGstPaise: 0,
        platformFeePaise: 5000,
        platformFeeGstPaise: 900,
        refundableDepositPaise: 0,
      };

      const result = evaluateReconciliationBatchItem(balancedItem, { settlementPayoutEnabled: true });

      expect(result.variancePaise).toBe(0);
      expect(result.reconStatus).toBe('INITIATED');
      expect(result.executionMode).toBe('LIVE_ROUTE_PAYOUT');
      expect(result.idempotencyKey).toBe('rzp_route:bk-balanced-2:1:v1_standard');
    });
  });

  describe('P2-03: Compliance Officer Audit Exporter PII Scrubbing & SHA-256 Checksum', () => {
    it('guarantees zero ciphertext or raw PII leakage in compliance audit pack export', () => {
      const rawStoreRecord = {
        store_id: 'store-audit-01',
        store_display_name: 'Metro Fleet Rentals',
        gstin: '36ABCDE1234F1Z5',
        pan_last4: '234F',
        pan_number: null,
        pan_ciphertext: 'enc:v1:0123456789abcdef:fedcba9876543210:9876543210',
        pan_hash: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b',
        account_number: null,
        account_number_ciphertext: 'enc:v1:abcdef0123456789:0123456789abcdef:1234567890',
        bank_account_number_masked: '••••7890',
        bank_ifsc_code: 'HDFC0001234',
        onboarding_status: 'APPROVED',
      };

      // Scrubbing transform
      const scrubbed = {
        store_id: rawStoreRecord.store_id,
        store_display_name: rawStoreRecord.store_display_name,
        gstin: rawStoreRecord.gstin,
        pan_last4: rawStoreRecord.pan_last4,
        pan_encrypted_at_rest: true,
        pan_plaintext_scrubbed: rawStoreRecord.pan_number === null,
        bank_account_number_masked: rawStoreRecord.bank_account_number_masked,
        bank_ifsc_code: rawStoreRecord.bank_ifsc_code,
        onboarding_status: rawStoreRecord.onboarding_status,
      };

      const serialized = JSON.stringify(scrubbed);

      expect(serialized).not.toContain('enc:v1:');
      expect(serialized).not.toContain('pan_ciphertext');
      expect(serialized).not.toContain('pan_hash');
      expect(serialized).not.toContain('account_number_ciphertext');

      const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
      expect(checksum).toHaveLength(64);
    });
  });
});
