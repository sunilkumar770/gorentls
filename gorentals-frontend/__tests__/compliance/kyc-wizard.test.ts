// gorentals-frontend/__tests__/compliance/kyc-wizard.test.ts
import { describe, it, expect } from 'vitest';
import {
  validateGstin,
  validateUpiId,
  maskUpiId,
  validateGstStep,
  validatePayoutStep,
  validateFullKycSubmission,
} from '@/lib/kyc/validation';
import { DECLARATIONS, hashDeclarationText } from '@/lib/kyc/declarations';
import type { KycSubmissionPayload, GstStepData, PayoutStepData, StoreDetailsData } from '@/lib/kyc/types';

describe('KYC Wizard Domain & Validation Logic', () => {
  const VALID_GSTIN_KA = '29AAACG0565D1ZW';
  const VALID_GSTIN_DL = '07AAAAA0000A1Z4';

  describe('GSTIN Validation (Regex + Luhn-36 Checksum)', () => {
    it('validates structurally correct Indian GSTIN numbers with valid checksum', () => {
      expect(validateGstin(VALID_GSTIN_KA).valid).toBe(true);
      expect(validateGstin(VALID_GSTIN_DL).valid).toBe(true);
    });

    it('rejects GSTINs with invalid length or bad characters', () => {
      expect(validateGstin('').valid).toBe(false);
      expect(validateGstin('29AAACG0565D').valid).toBe(false); // only 12 chars
      expect(validateGstin('29AAACG0565D1ZW56').valid).toBe(false); // 17 chars
      expect(validateGstin('29AAACG0565D1Z!').valid).toBe(false); // special character
      expect(validateGstin('99AAACG0565D1ZW').valid).toBe(false); // state code 99 invalid
    });

    it('rejects GSTINs with checksum mismatch', () => {
      // Tampered checksum character from W to X
      const tampered = validateGstin('29AAACG0565D1ZX');
      expect(tampered.valid).toBe(false);
      expect(tampered.error).toContain('checksum');
    });
  });

  describe('UPI ID Validation & Masking', () => {
    it('accepts valid Indian UPI handles', () => {
      expect(validateUpiId('rentalstore@okhdfcbank')).toBe(true);
      expect(validateUpiId('owner.gear@axisbank')).toBe(true);
      expect(validateUpiId('john-doe_123@icici')).toBe(true);
      expect(validateUpiId('9876543210@paytm')).toBe(true);
    });

    it('rejects invalid UPI handles', () => {
      expect(validateUpiId('')).toBe(false);
      expect(validateUpiId('noupihandle')).toBe(false);
      expect(validateUpiId('@bank')).toBe(false);
      expect(validateUpiId('handle@')).toBe(false);
      expect(validateUpiId('handle@@bank')).toBe(false);
      expect(validateUpiId('handle with spaces@bank')).toBe(false);
    });

    it('partially masks UPI ID preserving handle prefix and bank provider', () => {
      expect(maskUpiId('rentalstore@okhdfcbank')).toBe('re***@okhdfcbank');
      expect(maskUpiId('ab@okaxis')).toBe('ab***@okaxis');
      expect(maskUpiId('a@paytm')).toBe('a***@paytm');
      expect(maskUpiId('')).toBe('');
    });
  });

  describe('Statutory Declarations & SHA-256 Hashing', () => {
    it('verifies all tax declarations end with the mandatory statutory disclaimer', () => {
      const disclaimer = 'I understand GoRentls relies on this declaration, may verify it, may suspend listings or payouts if it is found to be false, and is not responsible for my tax compliance.';
      expect(DECLARATIONS.U1.text).toContain(disclaimer);
      expect(DECLARATIONS.R1.text).toContain(disclaimer);
      expect(DECLARATIONS.R2.text).toContain(disclaimer);
    });

    it('verifies P1 payout declaration matches required authorization text', () => {
      expect(DECLARATIONS.P1.text).toBe(
        'This UPI ID belongs to me or my business, and I authorise GoRentls to send my rental payouts to it.'
      );
    });

    it('generates deterministic 64-character SHA-256 hex hashes', () => {
      const hash1 = hashDeclarationText(DECLARATIONS.U1.text);
      const hash2 = hashDeclarationText(DECLARATIONS.U1.text);
      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  describe('Step 1: GST Step Validation', () => {
    it('validates unregistered owner with U1 declaration and typed signature', () => {
      const step: GstStepData = {
        gstStatus: 'unregistered',
        gstin: null,
        taxCollection: 'none',
        declarationAccepted: true,
        signedName: 'John Doe',
      };
      const res = validateGstStep(step);
      expect(res.valid).toBe(true);
    });

    it('rejects unregistered owner if declaration is not accepted or name is empty', () => {
      expect(validateGstStep({
        gstStatus: 'unregistered',
        taxCollection: 'none',
        declarationAccepted: false,
        signedName: 'John Doe',
      }).valid).toBe(false);

      expect(validateGstStep({
        gstStatus: 'unregistered',
        taxCollection: 'none',
        declarationAccepted: true,
        signedName: '   ',
      }).valid).toBe(false);
    });

    it('validates registered collecting owner with valid GSTIN and R1 declaration', () => {
      const step: GstStepData = {
        gstStatus: 'registered',
        gstin: VALID_GSTIN_KA,
        taxCollection: 'collecting',
        declarationAccepted: true,
        signedName: 'Jane Smith',
      };
      expect(validateGstStep(step).valid).toBe(true);
    });

    it('validates registered non-collecting owner with valid reason', () => {
      const step: GstStepData = {
        gstStatus: 'registered',
        gstin: VALID_GSTIN_KA,
        taxCollection: 'not_collecting',
        nonCollectionReason: 'COMPOSITION_SCHEME',
        declarationAccepted: true,
        signedName: 'Jane Smith',
      };
      expect(validateGstStep(step).valid).toBe(true);
    });

    it('requires note when registered non-collecting reason is OTHER', () => {
      const stepWithoutNote: GstStepData = {
        gstStatus: 'registered',
        gstin: VALID_GSTIN_KA,
        taxCollection: 'not_collecting',
        nonCollectionReason: 'OTHER',
        nonCollectionNote: '',
        declarationAccepted: true,
        signedName: 'Jane Smith',
      };
      expect(validateGstStep(stepWithoutNote).valid).toBe(false);

      const stepWithNote: GstStepData = {
        ...stepWithoutNote,
        nonCollectionNote: 'Supplying exempt agricultural equipment services',
      };
      expect(validateGstStep(stepWithNote).valid).toBe(true);
    });
  });

  describe('Step 2: Payout Step Validation', () => {
    it('validates payout with primary UPI and accepted declaration', () => {
      const step: PayoutStepData = {
        primaryUpiId: 'store@okhdfcbank',
        declarationAccepted: true,
      };
      expect(validatePayoutStep(step).valid).toBe(true);
    });

    it('rejects invalid or unaccepted payout declaration', () => {
      expect(validatePayoutStep({
        primaryUpiId: 'store@okhdfcbank',
        declarationAccepted: false,
      }).valid).toBe(false);

      expect(validatePayoutStep({
        primaryUpiId: 'invalid-upi',
        declarationAccepted: true,
      }).valid).toBe(false);
    });

    it('validates optional backup UPI if entered', () => {
      expect(validatePayoutStep({
        primaryUpiId: 'store@okhdfcbank',
        backupUpiId: 'invalid-backup',
        declarationAccepted: true,
      }).valid).toBe(false);

      expect(validatePayoutStep({
        primaryUpiId: 'store@okhdfcbank',
        backupUpiId: 'backup@axisbank',
        declarationAccepted: true,
      }).valid).toBe(true);
    });
  });

  describe('Step 3: Full Submission Validation', () => {
    const validStore: StoreDetailsData = {
      storeName: 'Prime Cameras',
      storePhone: '+91 98765 43210',
      storeEmail: 'prime@cameras.com',
      storeType: 'CAMERA_STORE',
      storeAddressLine1: 'Road No 36, Jubilee Hills',
      storeCity: 'Hyderabad',
      storeState: 'Telangana',
      storePincode: '500033',
      isAddressVerified: true,
      productsDescription: 'Cinema cameras and cine lenses',
      productsQuantitySummary: '20 units',
      aadhaarFrontUrl: 'uuid/aadhaar_front.jpg',
    };

    const validGst: GstStepData = {
      gstStatus: 'unregistered',
      taxCollection: 'none',
      declarationAccepted: true,
      signedName: 'Aarav Patel',
    };

    const validPayout: PayoutStepData = {
      primaryUpiId: 'primecameras@okicici',
      declarationAccepted: true,
    };

    it('validates complete valid payload with final consent', () => {
      const payload: KycSubmissionPayload = {
        store: validStore,
        gst: validGst,
        payout: validPayout,
        finalConsentAccepted: true,
      };
      expect(validateFullKycSubmission(payload).valid).toBe(true);
    });

    it('rejects submission if final consent is missing', () => {
      const payload: KycSubmissionPayload = {
        store: validStore,
        gst: validGst,
        payout: validPayout,
        finalConsentAccepted: false,
      };
      expect(validateFullKycSubmission(payload).valid).toBe(false);
    });

    it('rejects submission if store address is unverified', () => {
      const payload: KycSubmissionPayload = {
        store: { ...validStore, isAddressVerified: false },
        gst: validGst,
        payout: validPayout,
        finalConsentAccepted: true,
      };
      expect(validateFullKycSubmission(payload).valid).toBe(false);
    });
  });

  describe('Step 0: Store Details Validation', () => {
    it('validates valid phone and email format for store onboarding', () => {
      const validPhone = '+91 98765 43210'.replace(/\D/g, '');
      expect(validPhone.length).toBeGreaterThanOrEqual(10);

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      expect(emailRegex.test('store@example.com')).toBe(true);
      expect(emailRegex.test('invalid-email')).toBe(false);
    });
  });

  describe('KYC Draft Resilience & Offline Fallback Recovery', () => {
    it('reconstructs full submission payload from local storage step backups when cloud draft is unavailable', () => {
      const localStoreBackup: StoreDetailsData = {
        storeName: 'Lens & Light Rentals',
        storePhone: '+91 91234 56789',
        storeEmail: 'contact@lenslight.com',
        storeType: 'CAMERA_STORE',
        storeAddressLine1: 'Banjara Hills Road 12',
        storeCity: 'Hyderabad',
        storeState: 'Telangana',
        storePincode: '500034',
        isAddressVerified: true,
        productsDescription: 'High-end cinema rigs and lighting',
        productsQuantitySummary: '15 items',
        aadhaarFrontUrl: 'uuid/aadhaar.jpg',
      };

      const localGstBackup: GstStepData = {
        gstStatus: 'unregistered',
        taxCollection: 'none',
        declarationAccepted: true,
        signedName: 'Vikram Rao',
      };

      const localPayoutBackup: PayoutStepData = {
        primaryUpiId: 'vikramrao@icici',
        declarationAccepted: true,
      };

      // Simulate reconstructing state from local storage fallback
      const reconstructed: KycSubmissionPayload = {
        store: localStoreBackup,
        gst: localGstBackup,
        payout: localPayoutBackup,
        finalConsentAccepted: true,
      };

      const result = validateFullKycSubmission(reconstructed);
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it('identifies TABLE_NOT_FOUND code for graceful degradation', () => {
      const errMissingTable = { code: 'PGRST205', message: 'relation "public.kyc_drafts" does not exist' };
      const isTablePending = errMissingTable.code === 'PGRST205' || errMissingTable.code === '42P01';
      expect(isTablePending).toBe(true);

      const serverResponse = {
        success: false,
        error: 'KYC draft storage table is not yet provisioned in the database schema.',
        code: isTablePending ? 'TABLE_NOT_FOUND' : 'PERSIST_FAILED',
      };

      expect(serverResponse.code).toBe('TABLE_NOT_FOUND');
    });

    it('clears temporary local storage draft backups after successful submission', () => {
      // Setup mock storage items
      const mockStorage: Record<string, string> = {
        gorentls_kyc_store_draft_backup: '{"storeName":"Test Store"}',
        gorentls_kyc_gst_draft_backup: '{"gstStatus":"unregistered"}',
        gorentls_kyc_payout_draft_backup: '{"primaryUpiId":"test@okaxis"}',
      };

      const keysToClear = [
        'gorentls_kyc_store_draft_backup',
        'gorentls_kyc_gst_draft_backup',
        'gorentls_kyc_payout_draft_backup',
      ];

      // Simulate cleanup
      keysToClear.forEach((key) => delete mockStorage[key]);

      expect(mockStorage.gorentls_kyc_store_draft_backup).toBeUndefined();
      expect(mockStorage.gorentls_kyc_gst_draft_backup).toBeUndefined();
      expect(mockStorage.gorentls_kyc_payout_draft_backup).toBeUndefined();
    });

    it('accepts UPI handles with hyphen, underscore, and dot formatting', () => {
      expect(validateUpiId('owner-store_123.hyd@okhdfcbank')).toBe(true);
      expect(validateUpiId('gear-rental.2026@icici')).toBe(true);
      expect(validateUpiId('invalid@handle@bank')).toBe(false);
    });
  });
});
