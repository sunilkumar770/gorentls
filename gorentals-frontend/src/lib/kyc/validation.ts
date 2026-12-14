// src/lib/kyc/validation.ts
import { validateGstinChecksum } from '@/lib/compliance/gstin';
import type { StoreDetailsData, GstStepData, PayoutStepData, KycSubmissionPayload } from './types';

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const UPI_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9]{2,64}$/;

/**
 * Validates UPI ID format (handle@bank)
 */
export function validateUpiId(upi: string): boolean {
  if (!upi || typeof upi !== 'string') return false;
  return UPI_REGEX.test(upi.trim());
}

/**
 * Partially masks a UPI ID for review screens (e.g. ab***@okaxis)
 */
export function maskUpiId(upi: string): string {
  if (!upi || !upi.includes('@')) return upi || '';
  const [handle, bank] = upi.trim().split('@');
  if (handle.length <= 2) {
    return `${handle}***@${bank}`;
  }
  return `${handle.slice(0, 2)}***@${bank}`;
}

/**
 * Validates 15-character GSTIN with regex pattern and Luhn-mod-36 checksum
 */
export function validateGstin(gstin: string): { valid: boolean; error?: string } {
  if (!gstin) {
    return { valid: false, error: 'GSTIN is required for registered owners.' };
  }
  const clean = gstin.trim().toUpperCase();
  if (clean.length !== 15) {
    return { valid: false, error: 'GSTIN must be exactly 15 characters long.' };
  }
  if (!GSTIN_REGEX.test(clean)) {
    return { valid: false, error: 'Invalid GSTIN format pattern (e.g., 36AAACH7409R1ZZ).' };
  }
  if (!validateGstinChecksum(clean)) {
    return { valid: false, error: 'Invalid GSTIN checksum digit. Please verify your number.' };
  }
  return { valid: true };
}

/**
 * Validates Store & Location Step (Step 0)
 */
export function validateStoreStep(store: Partial<StoreDetailsData>): { valid: boolean; error?: string } {
  if (!store.storeName?.trim()) return { valid: false, error: 'Store Name is required.' };
  if (!store.storePhone?.trim()) return { valid: false, error: 'Store Contact Phone is required.' };
  if (!store.storeEmail?.trim()) return { valid: false, error: 'Store Email Address is required.' };
  if (!store.storeAddressLine1?.trim() && !store.formattedAddress?.trim()) {
    return { valid: false, error: 'Store Address / Verified Location is required.' };
  }
  if (store.isAddressVerified !== true) {
    return { valid: false, error: 'Physical store address must be verified on Google Maps.' };
  }
  if (!store.productsDescription?.trim()) {
    return { valid: false, error: 'Description of items you rent out is required.' };
  }
  if (!store.productsQuantitySummary?.trim()) {
    return { valid: false, error: 'Inventory units summary is required.' };
  }
  if (!store.aadhaarFrontUrl?.trim()) {
    return { valid: false, error: 'Aadhaar Card Front document upload is required.' };
  }
  return { valid: true };
}

/**
 * Validates GST Registration & Declaration Step (Step 1)
 */
export function validateGstStep(gst: Partial<GstStepData>): { valid: boolean; error?: string } {
  if (!gst.gstStatus || !['registered', 'unregistered'].includes(gst.gstStatus)) {
    return { valid: false, error: 'Please select whether you are GST registered.' };
  }

  if (gst.gstStatus === 'registered') {
    const gstinCheck = validateGstin(gst.gstin || '');
    if (!gstinCheck.valid) return gstinCheck;

    if (!gst.taxCollection || !['collecting', 'not_collecting'].includes(gst.taxCollection)) {
      return { valid: false, error: 'Please answer whether you are eligible and willing to collect GST.' };
    }

    if (gst.taxCollection === 'not_collecting') {
      if (!gst.nonCollectionReason) {
        return { valid: false, error: 'Please select a reason for not collecting GST.' };
      }
      if (gst.nonCollectionReason === 'OTHER' && !gst.nonCollectionNote?.trim()) {
        return { valid: false, error: 'Please provide a short explanation note for non-collection.' };
      }
    }
  }

  if (!gst.declarationAccepted) {
    return { valid: false, error: 'You must accept and check the statutory declaration.' };
  }

  if (!gst.signedName?.trim()) {
    return { valid: false, error: 'Please type your full legal name to sign the declaration.' };
  }

  return { valid: true };
}

/**
 * Validates Payout / Settlement Step (Step 2)
 */
export function validatePayoutStep(payout: Partial<PayoutStepData>): { valid: boolean; error?: string } {
  if (!payout.primaryUpiId?.trim()) {
    return { valid: false, error: 'Primary UPI ID is required.' };
  }

  if (!validateUpiId(payout.primaryUpiId)) {
    return { valid: false, error: 'Invalid UPI ID format. Expected format: username@bank (e.g., name@okaxis).' };
  }

  if (payout.backupUpiId?.trim() && !validateUpiId(payout.backupUpiId)) {
    return { valid: false, error: 'Invalid backup UPI ID format. Expected format: username@bank.' };
  }

  if (!payout.declarationAccepted) {
    return { valid: false, error: 'Please check the authorization declaration for payout settlement.' };
  }

  return { valid: true };
}

/**
 * Validates Full KYC Submission (Step 3)
 */
export function validateFullKycSubmission(payload: KycSubmissionPayload): { valid: boolean; error?: string } {
  const storeRes = validateStoreStep(payload.store);
  if (!storeRes.valid) return { valid: false, error: `Store Details: ${storeRes.error}` };

  const gstRes = validateGstStep(payload.gst);
  if (!gstRes.valid) return { valid: false, error: `GST Declaration: ${gstRes.error}` };

  const payoutRes = validatePayoutStep(payload.payout);
  if (!payoutRes.valid) return { valid: false, error: `Payout Settlement: ${payoutRes.error}` };

  if (!payload.finalConsentAccepted) {
    return { valid: false, error: 'Please confirm that all provided information is accurate and complete.' };
  }

  return { valid: true };
}
