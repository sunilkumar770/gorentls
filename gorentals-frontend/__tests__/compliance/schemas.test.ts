// __tests__/compliance/schemas.test.ts
import { describe, it, expect } from 'vitest';
import {
  VerifyGstinPayloadSchema,
  VerifyBankPayloadSchema,
  SignDocumentUploadPayloadSchema,
  SubmitOnboardingPayloadSchema,
  OnboardingDraftPayloadSchema,
} from '@/lib/compliance/schemas';

describe('Zod Validation Schemas for Owner Compliance', () => {
  const validGstin = '29AAACG0565D1ZW';

  describe('VerifyGstinPayloadSchema', () => {
    it('accepts valid GSTIN and matching state code', () => {
      const result = VerifyGstinPayloadSchema.safeParse({
        gstin: validGstin,
        stateCode: 'KA',
        tradeName: 'Google India Pvt Ltd',
      });
      expect(result.success).toBe(true);
    });

    it('rejects GSTIN with state code mismatch', () => {
      const result = VerifyGstinPayloadSchema.safeParse({
        gstin: validGstin, // state 29 (KA)
        stateCode: 'TS', // Telangana (36)
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('state code prefix does not match');
      }
    });

    it('rejects invalid GSTIN checksum', () => {
      const result = VerifyGstinPayloadSchema.safeParse({
        gstin: validGstin.slice(0, 14) + '0',
        stateCode: 'KA',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('checksum');
      }
    });
  });

  describe('VerifyBankPayloadSchema', () => {
    const validBank = {
      accountNumber: '123456789012',
      confirmAccountNumber: '123456789012',
      ifsc: 'HDFC0000001',
      accountHolderName: 'Rahul Sharma',
      bankName: 'HDFC Bank',
    };

    it('accepts valid bank payload with matching account numbers', () => {
      const result = VerifyBankPayloadSchema.safeParse(validBank);
      expect(result.success).toBe(true);
    });

    it('rejects payload when confirmation account number does not match', () => {
      const result = VerifyBankPayloadSchema.safeParse({
        ...validBank,
        confirmAccountNumber: '123456789013',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('do not match');
      }
    });

    it('rejects invalid IFSC code format', () => {
      const result = VerifyBankPayloadSchema.safeParse({
        ...validBank,
        ifsc: 'HDFC1234567', // 5th character must be '0'
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('IFSC');
      }
    });

    it('rejects non-numeric account numbers', () => {
      const result = VerifyBankPayloadSchema.safeParse({
        ...validBank,
        accountNumber: '12345ABC9012',
        confirmAccountNumber: '12345ABC9012',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('SignDocumentUploadPayloadSchema', () => {
    it('accepts valid PDF under 10MB', () => {
      const result = SignDocumentUploadPayloadSchema.safeParse({
        documentType: 'GST_CERTIFICATE',
        fileName: 'gst_certificate.pdf',
        fileSizeBytes: 2 * 1024 * 1024, // 2MB
        mimeType: 'application/pdf',
      });
      expect(result.success).toBe(true);
    });

    it('rejects files exceeding 10MB limit', () => {
      const result = SignDocumentUploadPayloadSchema.safeParse({
        documentType: 'PAN_CARD',
        fileName: 'pan.png',
        fileSizeBytes: 11 * 1024 * 1024, // 11MB
        mimeType: 'image/png',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('10MB');
      }
    });

    it('rejects disallowed MIME types (e.g. executable or zip)', () => {
      const result = SignDocumentUploadPayloadSchema.safeParse({
        documentType: 'OTHER',
        fileName: 'archive.zip',
        fileSizeBytes: 1024,
        mimeType: 'application/zip' as any,
      });
      expect(result.success).toBe(false);
    });
  });

  describe('SubmitOnboardingPayloadSchema', () => {
    const validSubmit = {
      draftRevision: 2,
      idempotencyKey: 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d',
      consentIds: ['a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8e'],
      facts: {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'REGISTERED',
        pan: 'ABCDE1234F',
        panHolderName: 'Rahul Sharma',
        gstRegistrations: [
          {
            gstin: validGstin,
            stateCode: 'KA',
            isPrimaryForState: true,
          },
        ],
        requestedPaymentModel: 'OWNER_COLLECTS',
      },
    };

    it('accepts complete, valid atomic submission payload', () => {
      const result = SubmitOnboardingPayloadSchema.safeParse(validSubmit);
      expect(result.success).toBe(true);
    });

    it('rejects non-UUID idempotency key', () => {
      const result = SubmitOnboardingPayloadSchema.safeParse({
        ...validSubmit,
        idempotencyKey: 'non-uuid-key-string',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('UUID');
      }
    });

    it('rejects submission with empty consentIds array', () => {
      const result = SubmitOnboardingPayloadSchema.safeParse({
        ...validSubmit,
        consentIds: [],
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('consent');
      }
    });

    it('rejects negative draftRevision', () => {
      const result = SubmitOnboardingPayloadSchema.safeParse({
        ...validSubmit,
        draftRevision: -1,
      });
      expect(result.success).toBe(false);
    });
  });

  describe('OnboardingDraftPayloadSchema', () => {
    it('accepts draft payload with non-negative revision and JSON data', () => {
      const result = OnboardingDraftPayloadSchema.safeParse({
        draftRevision: 0,
        stepIndex: 1,
        data: {
          legalEntityType: 'INDIVIDUAL_PROPRIETOR',
          declaredGstStatus: 'UNREGISTERED',
        },
      });
      expect(result.success).toBe(true);
    });
  });
});
