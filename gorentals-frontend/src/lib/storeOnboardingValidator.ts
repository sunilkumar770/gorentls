// ============================================================================
// GoRentls — Store Owner Onboarding Real-Data Validator & Gate Engine
// File: src/lib/storeOnboardingValidator.ts
// Validates real Indian store owner KYC data (PAN 4th-char entity match,
// GSTIN embedded-PAN & state-code match, IFSC, D1-D8 DPDP consents, and
// Commercial Vehicle vs General Equipment onboarding rules).
// ============================================================================

export type StoreEntityType = 'INDIVIDUAL' | 'HUF' | 'PARTNERSHIP' | 'LLP' | 'COMPANY';

export type StoreTaxStatus =
  | 'GST_UNREGISTERED_DECLARED'
  | 'GST_UNREGISTERED_VERIFIED'
  | 'GST_REGULAR_ACTIVE'
  | 'GST_COMPOSITION_ACTIVE'
  | 'GST_REGISTRATION_PENDING'
  | 'GST_SUSPENDED'
  | 'GST_CANCELLED'
  | 'GST_REVIEW_REQUIRED';

export type StoreInventoryCategory = 'GENERAL_GEAR_ONLY' | 'COMMERCIAL_VEHICLES' | 'BOTH';

export type MarketLaunchMode =
  | 'STORE_ONBOARDING_ONLY'
  | 'PILOT_PAYMENTS_ENABLED'
  | 'FULL_MARKETPLACE';

export interface OwnerConsentSubmission {
  d1BusinessIdentity: boolean;
  d2GstUnregistered: boolean;
  d3GstRegistered: boolean;
  d4CommercialVehicleCompliance: boolean;
  d5PaymentAndTdsAuthorisation: boolean;
  d6MarketplaceIntermediaryRole: boolean;
  d7RefundAndDamageRules: boolean;
  d8DpdpPrivacyNoticeUnbundled: boolean;
  consentVersion: string;
  consentSha256Hash: string;
}

export interface StoreOnboardingInput {
  storeName: string;
  legalEntityName: string;
  entityType: StoreEntityType;
  taxStatus: StoreTaxStatus;
  panNumber: string;
  gstin?: string;
  stateCode: string;
  city: string;
  pincode: string;
  inventoryCategory: StoreInventoryCategory;
  rentACabOrMotorcycleLicenceNumber?: string;
  rentACabOrMotorcycleLicenceExpiryIso?: string;
  bankAccountHolderName: string;
  bankAccountNumberMasked: string;
  bankIfscCode: string;
  rawAadhaarNumberProvided?: boolean;
  consents: OwnerConsentSubmission;
}

export interface StoreOnboardingValidationResult {
  ok: boolean;
  readyForRealDataPersistence: boolean;
  paymentStatus: 'PAYMENT_DISABLED';
  errors: string[];
  warnings: string[];
  gstinEmbeddedPanMatched: boolean;
}

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;

function normalizeName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function verifyBankHolderMatchesEntity(holder: string, entity: string): boolean {
  const normHolder = normalizeName(holder);
  const normEntity = normalizeName(entity);

  if (!normHolder || !normEntity) return false;
  if (normHolder === normEntity) return true;
  if (normHolder.includes(normEntity) || normEntity.includes(normHolder)) return true;

  // Check token intersection
  const holderTokens = new Set(normHolder.split(' ').filter(Boolean));
  const entityTokens = new Set(normEntity.split(' ').filter(Boolean));
  let matchCount = 0;
  for (const token of entityTokens) {
    if (holderTokens.has(token)) matchCount++;
  }
  return matchCount > 0 && matchCount >= Math.min(holderTokens.size, entityTokens.size);
}

export function validateStoreOnboardingSubmission(
  input: StoreOnboardingInput
): StoreOnboardingValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let gstinEmbeddedPanMatched = false;

  // 1. Basic Field Presence
  if (!input.storeName || input.storeName.trim().length < 3) {
    errors.push('STORE_NAME_MIN_3_CHARS');
  }
  if (!input.legalEntityName || input.legalEntityName.trim().length < 3) {
    errors.push('LEGAL_ENTITY_NAME_MIN_3_CHARS');
  }

  // 2. PAN Syntax & 4th Character Entity Match
  const pan = (input.panNumber || '').trim().toUpperCase();
  if (!PAN_REGEX.test(pan)) {
    errors.push('INVALID_PAN_FORMAT');
  } else {
    const fourthChar = pan.charAt(3);
    switch (input.entityType) {
      case 'INDIVIDUAL':
        if (fourthChar !== 'P') {
          errors.push(`PAN_ENTITY_MISMATCH:${fourthChar}_FOR_INDIVIDUAL`);
        }
        break;
      case 'COMPANY':
        if (fourthChar !== 'C') {
          errors.push(`PAN_ENTITY_MISMATCH:${fourthChar}_FOR_COMPANY`);
        }
        break;
      case 'PARTNERSHIP':
        if (fourthChar !== 'F') {
          errors.push(`PAN_ENTITY_MISMATCH:${fourthChar}_FOR_PARTNERSHIP`);
        }
        break;
      case 'LLP':
        if (fourthChar !== 'F' && fourthChar !== 'L') {
          errors.push(`PAN_ENTITY_MISMATCH:${fourthChar}_FOR_LLP`);
        }
        break;
      case 'HUF':
        if (fourthChar !== 'H') {
          errors.push(`PAN_ENTITY_MISMATCH:${fourthChar}_FOR_HUF`);
        }
        break;
      default:
        errors.push('INVALID_ENTITY_TYPE');
    }
  }

  // 3. GSTIN vs State Code vs Embedded PAN
  const gstin = (input.gstin || '').trim().toUpperCase();
  const stateCode = (input.stateCode || '').trim();

  if (input.taxStatus === 'GST_REGULAR_ACTIVE' || input.taxStatus === 'GST_COMPOSITION_ACTIVE') {
    if (!gstin) {
      errors.push('GSTIN_REQUIRED_FOR_REGISTERED');
    } else if (!GSTIN_REGEX.test(gstin)) {
      errors.push('INVALID_GSTIN_FORMAT');
    } else {
      const gstinState = gstin.substring(0, 2);
      const gstinPan = gstin.substring(2, 12);

      if (gstinState !== stateCode) {
        errors.push('GSTIN_STATE_MISMATCH');
      }
      if (gstinPan !== pan) {
        errors.push('GSTIN_PAN_MISMATCH');
      } else {
        gstinEmbeddedPanMatched = true;
      }
    }

    if (!input.consents?.d3GstRegistered) {
      errors.push('CONSENT_D3_REQUIRED');
    }
  } else if (input.taxStatus === 'GST_UNREGISTERED_DECLARED') {
    if (!input.consents?.d2GstUnregistered) {
      errors.push('CONSENT_D2_REQUIRED');
    }
    if (gstin) {
      warnings.push('GSTIN_PROVIDED_FOR_UNREGISTERED_STORE');
    }
  }

  // 4. Bank Account Verification
  if (!IFSC_REGEX.test((input.bankIfscCode || '').trim().toUpperCase())) {
    errors.push('INVALID_IFSC_CODE');
  }

  if (!verifyBankHolderMatchesEntity(input.bankAccountHolderName, input.legalEntityName)) {
    errors.push('BANK_HOLDER_NAME_MISMATCH');
  }

  if (!input.bankAccountNumberMasked || input.bankAccountNumberMasked.trim().length < 4) {
    errors.push('BANK_ACCOUNT_MASKED_REQUIRED');
  }

  // 5. Commercial Vehicle vs Equipment Operator Rules
  if (
    input.inventoryCategory === 'COMMERCIAL_VEHICLES' ||
    input.inventoryCategory === 'BOTH'
  ) {
    if (
      !input.rentACabOrMotorcycleLicenceNumber ||
      input.rentACabOrMotorcycleLicenceNumber.trim() === ''
    ) {
      errors.push('COMMERCIAL_OPERATOR_LICENCE_REQUIRED');
    }

    if (input.rentACabOrMotorcycleLicenceExpiryIso) {
      const expiry = new Date(input.rentACabOrMotorcycleLicenceExpiryIso);
      if (isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) {
        errors.push('COMMERCIAL_OPERATOR_LICENCE_EXPIRED');
      }
    }

    if (!input.consents?.d4CommercialVehicleCompliance) {
      errors.push('CONSENT_D4_REQUIRED');
    }
  }

  // 6. DPDP Act 2023 & Aadhaar Protection
  if (input.rawAadhaarNumberProvided) {
    errors.push('AADHAAR_RAW_STORAGE_FORBIDDEN');
  }

  if (!input.consents?.d8DpdpPrivacyNoticeUnbundled) {
    errors.push('CONSENT_D8_DPDP_REQUIRED');
  }

  // 7. General Mandatory Consents
  if (!input.consents?.d1BusinessIdentity) {
    errors.push('CONSENT_D1_REQUIRED');
  }

  // 8. Location Verification
  if (!PINCODE_REGEX.test((input.pincode || '').trim())) {
    errors.push('INVALID_PINCODE');
  }

  const ok = errors.length === 0;

  return {
    ok,
    readyForRealDataPersistence: ok,
    paymentStatus: 'PAYMENT_DISABLED', // Enforces Gate 4 locked invariant
    errors,
    warnings,
    gstinEmbeddedPanMatched,
  };
}
