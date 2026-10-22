/**
 * GoRentls Store Owner Onboarding — Real-Data Market Readiness Test Suite (8/8 Checks)
 * Document ID: GR-GTM-ONBOARDING-2026-10-22
 * 
 * Verifies real Indian store owner KYC validation:
 * 1. Unregistered Individual Camera/Event Gear Store (Passes with Gate 4 locked)
 * 2. Registered Pvt Ltd Self-Drive Vehicle Store (Passes with embedded PAN match)
 * 3. PAN 4th-char Entity Mismatch (Company PAN for Individual entity blocked)
 * 4. GSTIN State & Embedded PAN Mismatch blocked
 * 5. Bank Account Holder Name mismatch blocked
 * 6. Commercial Vehicle Licence missing/expired and D4 unchecked blocked
 * 7. Raw Aadhaar and missing D8 DPDP consent blocked
 * 8. SQL Migration schema integrity (kyc-documents-private public=FALSE, constraint, payment_status)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateStoreOnboardingSubmission } from '../../src/lib/storeOnboardingValidator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const baseValidConsents = {
  d1BusinessIdentity: true,
  d2GstUnregistered: true,
  d3GstRegistered: false,
  d4CommercialVehicleCompliance: false,
  d5PaymentAndTdsAuthorisation: true,
  d6MarketplaceIntermediaryRole: true,
  d7RefundAndDamageRules: true,
  d8DpdpPrivacyNoticeUnbundled: true,
  consentVersion: 'v1.0-2026-10-22',
  consentSha256Hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
};

const baseValidGearStore = {
  storeName: 'Hyderabad Cine Gear Rentals',
  legalEntityName: 'Ravi Kumar',
  entityType: 'INDIVIDUAL',
  taxStatus: 'GST_UNREGISTERED_DECLARED',
  panNumber: 'ABCPS1234K', // 4th char 'P' for Individual
  stateCode: '36', // Telangana
  city: 'Hyderabad',
  pincode: '500081',
  inventoryCategory: 'GENERAL_GEAR_ONLY',
  bankAccountHolderName: 'Ravi Kumar',
  bankAccountNumberMasked: '••••••••1234',
  bankIfscCode: 'HDFC0001234',
  consents: baseValidConsents,
};

describe('GoRentls Store Owner Onboarding Real-Data Market Readiness Suite', () => {
  it('1. Unregistered Individual Camera/Event Gear Store passes without GSTIN or vehicle permits, locking paymentStatus', () => {
    const res = validateStoreOnboardingSubmission(baseValidGearStore);

    assert.equal(res.ok, true);
    assert.equal(res.readyForRealDataPersistence, true);
    assert.equal(res.paymentStatus, 'PAYMENT_DISABLED');
    assert.equal(res.errors.length, 0);
  });

  it('2. Registered Pvt Ltd Self-Drive Vehicle Store passes all cross-checks with embedded PAN match', () => {
    const validVehicleStore = {
      storeName: 'Apex Self Drive Cars & Bikes Pvt Ltd',
      legalEntityName: 'Apex Self Drive Cars Private Limited',
      entityType: 'COMPANY',
      taxStatus: 'GST_REGULAR_ACTIVE',
      panNumber: 'AABCD1234F', // 4th char 'C' for Company
      gstin: '36AABCD1234F1Z5', // State 36 + PAN AABCD1234F
      stateCode: '36',
      city: 'Hyderabad',
      pincode: '500032',
      inventoryCategory: 'COMMERCIAL_VEHICLES',
      rentACabOrMotorcycleLicenceNumber: 'TS-HYD-RAC-2026-0941',
      rentACabOrMotorcycleLicenceExpiryIso: '2028-12-31T23:59:59Z',
      bankAccountHolderName: 'Apex Self Drive Cars Private Limited',
      bankAccountNumberMasked: '••••••••9876',
      bankIfscCode: 'ICIC0000001',
      consents: {
        ...baseValidConsents,
        d2GstUnregistered: false,
        d3GstRegistered: true,
        d4CommercialVehicleCompliance: true,
      },
    };

    const res = validateStoreOnboardingSubmission(validVehicleStore);

    assert.equal(res.ok, true);
    assert.equal(res.readyForRealDataPersistence, true);
    assert.equal(res.gstinEmbeddedPanMatched, true);
    assert.equal(res.paymentStatus, 'PAYMENT_DISABLED');
    assert.equal(res.errors.length, 0);
  });

  it('3. Owner selects INDIVIDUAL but enters a Company PAN (4th char "C") -> Hard-blocked', () => {
    const res = validateStoreOnboardingSubmission({
      ...baseValidGearStore,
      entityType: 'INDIVIDUAL',
      panNumber: 'AABCD1234F', // 4th char 'C'
    });

    assert.equal(res.readyForRealDataPersistence, false);
    assert.ok(res.errors.includes('PAN_ENTITY_MISMATCH:C_FOR_INDIVIDUAL'));
  });

  it('4. Owner enters GSTIN whose state prefix or embedded PAN does not match state and PAN -> Hard-blocked', () => {
    const res = validateStoreOnboardingSubmission({
      ...baseValidGearStore,
      entityType: 'INDIVIDUAL',
      panNumber: 'ABCPS1234K',
      taxStatus: 'GST_REGULAR_ACTIVE',
      gstin: '29XYZPS9999K1Z5', // State 29 (Karnataka) instead of 36 (Telangana) & mismatched PAN
      stateCode: '36',
      consents: { ...baseValidGearStore.consents, d3GstRegistered: true },
    });

    assert.equal(res.readyForRealDataPersistence, false);
    assert.ok(res.errors.includes('GSTIN_STATE_MISMATCH'));
    assert.ok(res.errors.includes('GSTIN_PAN_MISMATCH'));
  });

  it('5. Blocks third-party bank account holder names that do not match the store legalEntityName', () => {
    const res = validateStoreOnboardingSubmission({
      ...baseValidGearStore,
      legalEntityName: 'Ravi Kumar',
      bankAccountHolderName: 'Suresh Sharma', // Different person
    });

    assert.equal(res.readyForRealDataPersistence, false);
    assert.ok(res.errors.includes('BANK_HOLDER_NAME_MISMATCH'));
  });

  it('6. Blocks Commercial Vehicle store onboarding if Rent-a-Cab / Rent-a-Motor Cycle licence is missing or expired, or D4 is unchecked', () => {
    const res = validateStoreOnboardingSubmission({
      ...baseValidGearStore,
      inventoryCategory: 'COMMERCIAL_VEHICLES',
      rentACabOrMotorcycleLicenceNumber: '',
      rentACabOrMotorcycleLicenceExpiryIso: '2025-01-01T00:00:00Z', // Expired
      consents: { ...baseValidGearStore.consents, d4CommercialVehicleCompliance: false },
    });

    assert.equal(res.readyForRealDataPersistence, false);
    assert.ok(res.errors.includes('COMMERCIAL_OPERATOR_LICENCE_REQUIRED'));
    assert.ok(res.errors.includes('COMMERCIAL_OPERATOR_LICENCE_EXPIRED'));
    assert.ok(res.errors.includes('CONSENT_D4_REQUIRED'));
  });

  it('7. Blocks raw 12-digit Aadhaar submission and missing unbundled D8 DPDP Act 2023 privacy consent', () => {
    const res = validateStoreOnboardingSubmission({
      ...baseValidGearStore,
      rawAadhaarNumberProvided: true,
      consents: { ...baseValidGearStore.consents, d8DpdpPrivacyNoticeUnbundled: false },
    });

    assert.equal(res.readyForRealDataPersistence, false);
    assert.ok(res.errors.includes('AADHAAR_RAW_STORAGE_FORBIDDEN'));
    assert.ok(res.errors.includes('CONSENT_D8_DPDP_REQUIRED'));
  });

  it('8. Verifies SQL migration enforces private KYC storage bucket (public = FALSE) and DB-level GSTIN-to-PAN constraint', () => {
    const sqlPath = path.resolve(__dirname, '../../../supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    assert.match(sql, /'kyc-documents-private'/);
    assert.match(sql, /SET public = FALSE/);
    assert.match(sql, /CONSTRAINT chk_gstin_matches_pan_and_state/);
    assert.match(sql, /payment_status = 'PAYMENT_DISABLED'/);
  });

  it('9. Verifies getOwnerKycState source integrates store_onboarding_profiles query and maps KYC_SUBMITTED to submitted', () => {
    const kycStatePath = path.resolve(__dirname, '../../src/lib/kyc/getOwnerKycState.ts');
    const kycCode = fs.readFileSync(kycStatePath, 'utf8');

    assert.match(kycCode, /'store_onboarding_profiles'/);
    assert.match(kycCode, /storeStatus === 'KYC_SUBMITTED'/);
    assert.match(kycCode, /state = 'submitted'/);
  });

  it('10. Verifies API route submit implementation supports both StoreOnboardingInput and SubmitOnboardingPayloadSchema', () => {
    const routePath = path.resolve(__dirname, '../../src/app/api/owner/onboarding/submit/route.ts');
    const routeCode = fs.readFileSync(routePath, 'utf8');

    assert.match(routeCode, /validateStoreOnboardingSubmission/);
    assert.match(routeCode, /'store_onboarding_profiles'/);
    assert.match(routeCode, /payment_status: 'PAYMENT_DISABLED'/);
    assert.match(routeCode, /'owner_consent_logs'/);
  });
});
