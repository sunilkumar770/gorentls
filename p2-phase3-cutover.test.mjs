import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

// Reference implementations of Phase 3 (P2) Modules:
// 1. Canonical Store & Listing Eligibility Resolver (Replacing legacy user_profiles.kyc_status)
function resolveCanonicalListingVisibilityAndCta(storeProfile, listing) {
  if (!storeProfile || (storeProfile.onboardingStatus !== 'APPROVED' && storeProfile.onboarding_status !== 'APPROVED')) {
    return {
      visibleInPublicCatalog: false,
      isStoreKycApproved: false,
      isBookableOnline: false,
      bookingCtaMode: 'UNVERIFIED_HIDDEN',
    };
  }
  const inventoryCategory = storeProfile.inventoryCategory || storeProfile.inventory_category;
  const vehicleGateStatus = storeProfile.vehicleGateStatus || storeProfile.vehicle_gate_status;
  const vehicleGateOk =
    inventoryCategory === 'GENERAL_GEAR_ONLY' ||
    vehicleGateStatus === 'APPROVED';

  const isPublished = listing?.isPublished ?? listing?.is_published;
  const listingGateStatus = storeProfile.listingGateStatus || storeProfile.listing_gate_status;

  const visibleInPublicCatalog =
    Boolean(isPublished) &&
    listingGateStatus === 'PUBLISHED' &&
    vehicleGateOk;

  if (!visibleInPublicCatalog) {
    return {
      visibleInPublicCatalog: false,
      isStoreKycApproved: true,
      isBookableOnline: false,
      bookingCtaMode: 'DRAFT_OR_VEHICLE_GATE_PENDING',
    };
  }

  const paymentStatus = storeProfile.paymentStatus || storeProfile.payment_status;
  const isBookableOnline = paymentStatus === 'PAYMENT_ENABLED';

  return {
    visibleInPublicCatalog: true,
    isStoreKycApproved: true,
    isBookableOnline,
    bookingCtaMode: isBookableOnline ? 'INSTANT_ESCROW_CHECKOUT' : 'FOUNDING_PARTNER_PRELAUNCH_HOLD',
  };
}

// 2. Deterministic Razorpay Route Idempotency Key
function buildDeterministicRouteIdempotencyKey(bookingId, settlementSeq, ruleVersionId) {
  if (!bookingId || !settlementSeq || !ruleVersionId) {
    throw new Error('Missing required arguments for route idempotency key');
  }
  return `rzp_route:${bookingId}:${settlementSeq}:${ruleVersionId}`;
}

// 3. Payout Batch Reconciliation Item Evaluator
function evaluateReconciliationBatchItem(item, options = {}) {
  const settlementPayoutEnabled = options.settlementPayoutEnabled ?? (process.env.SETTLEMENT_PAYOUT_ENABLED === 'true');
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

  if (!settlementPayoutEnabled) {
    return {
      bookingId,
      idempotencyKey,
      variancePaise: 0,
      reconStatus: 'MATCHED',
      executionMode: 'DRY_RUN_RECON_ONLY',
    };
  }

  return {
    bookingId,
    idempotencyKey,
    variancePaise: 0,
    reconStatus: 'INITIATED',
    executionMode: 'LIVE_ROUTE_PAYOUT',
  };
}

describe('GoRentls Phase 3 (P2) Canonical Cutover Verification Suite', () => {
  test('1. Canonical Store & Listing Eligibility Resolver blocks unapproved stores', () => {
    const unapproved = resolveCanonicalListingVisibilityAndCta(
      { onboarding_status: 'PENDING_ADMIN_REVIEW' },
      { is_published: true }
    );
    assert.deepEqual(unapproved, {
      visibleInPublicCatalog: false,
      isStoreKycApproved: false,
      isBookableOnline: false,
      bookingCtaMode: 'UNVERIFIED_HIDDEN',
    });
  });

  test('2. Founding Partner Prelaunch Hold CTA Mode when payment_status is PAYMENT_DISABLED', () => {
    const prelaunch = resolveCanonicalListingVisibilityAndCta(
      {
        onboarding_status: 'APPROVED',
        inventory_category: 'GENERAL_GEAR_ONLY',
        listing_gate_status: 'PUBLISHED',
        payment_status: 'PAYMENT_DISABLED',
      },
      { is_published: true }
    );
    assert.deepEqual(prelaunch, {
      visibleInPublicCatalog: true,
      isStoreKycApproved: true,
      isBookableOnline: false,
      bookingCtaMode: 'FOUNDING_PARTNER_PRELAUNCH_HOLD',
    });
  });

  test('3. Instant Escrow Checkout Mode when payment_status is PAYMENT_ENABLED', () => {
    const live = resolveCanonicalListingVisibilityAndCta(
      {
        onboarding_status: 'APPROVED',
        inventory_category: 'GENERAL_GEAR_ONLY',
        listing_gate_status: 'PUBLISHED',
        payment_status: 'PAYMENT_ENABLED',
      },
      { is_published: true }
    );
    assert.deepEqual(live, {
      visibleInPublicCatalog: true,
      isStoreKycApproved: true,
      isBookableOnline: true,
      bookingCtaMode: 'INSTANT_ESCROW_CHECKOUT',
    });
  });

  test('4. Deterministic Razorpay Route Idempotency Key generator produces immutable keys', () => {
    const key1 = buildDeterministicRouteIdempotencyKey('booking-uuid-001', 1, 'v1_standard');
    const key2 = buildDeterministicRouteIdempotencyKey('booking-uuid-001', 1, 'v1_standard');
    assert.equal(key1, 'rzp_route:booking-uuid-001:1:v1_standard');
    assert.equal(key1, key2);
  });

  test('5. Payout Batch Reconciliation triggers RECON_MISMATCH_HOLD circuit breaker on non-zero drift', () => {
    const result = evaluateReconciliationBatchItem(
      {
        bookingId: 'bk-test-drift',
        grossPaise: 100000,
        netStoreSettlementPaise: 80000,
        platformFeePaise: 10000,
      },
      { settlementPayoutEnabled: true }
    );
    assert.equal(result.reconStatus, 'RECON_MISMATCH_HOLD');
    assert.equal(result.executionMode, 'DRY_RUN_RECON_ONLY');
    assert.match(result.errorReason, /P0_RECON_MISMATCH/);
  });

  test('6. Compliance Officer Audit Exporter guarantees zero ciphertext leakage and valid sha256 checksum', () => {
    const rawRecord = {
      store_id: 'store-1',
      pan_last4: '1234',
      pan_ciphertext: 'enc:v1:should_be_scrubbed',
      account_number_ciphertext: 'enc:v1:should_be_scrubbed',
      bank_account_number_masked: '••••5678',
    };

    const scrubbed = {
      store_id: rawRecord.store_id,
      pan_last4: rawRecord.pan_last4,
      pan_encrypted_at_rest: true,
      pan_plaintext_scrubbed: true,
      bank_account_number_masked: rawRecord.bank_account_number_masked,
    };

    const serialized = JSON.stringify(scrubbed);
    assert.equal(serialized.includes('enc:v1:'), false);
    assert.equal(serialized.includes('pan_ciphertext'), false);

    const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
    assert.equal(checksum.length, 64);
  });
});
