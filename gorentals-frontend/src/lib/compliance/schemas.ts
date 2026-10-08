// src/lib/compliance/schemas.ts
// Zod Validation Schemas for Server-Verified Owner Compliance System

import { z } from 'zod';
import { validateGstinChecksum, validateGstinState } from './gstin';

export const LegalEntityTypeSchema = z.enum([
  'INDIVIDUAL_PROPRIETOR',
  'PARTNERSHIP',
  'LLP',
  'PRIVATE_LIMITED',
  'PUBLIC_LIMITED',
  'HUF',
  'TRUST_SOCIETY',
  'OTHER',
]);

export const DeclaredGstStatusSchema = z.enum([
  'REGISTERED',
  'UNREGISTERED',
  'REGISTRATION_PENDING',
  'UNSURE',
]);

export const RequestedPaymentModelSchema = z.enum([
  'OWNER_COLLECTS',
  'GORENTLS_COLLECTS',
]);

export const IndianStateCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(3)
  .transform((val) => val.toUpperCase());

/**
 * IFSC validation: 4 uppercase letters, '0', 6 alphanumeric characters
 */
export const IfscSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid Indian Financial System Code (IFSC) format');

/**
 * Indian PAN validation: 5 uppercase letters, 4 digits, 1 uppercase letter
 */
export const PanSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid Permanent Account Number (PAN) format');

/**
 * Strict GSTIN schema with regex and checksum validation
 */
export const GstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(15, 'GSTIN must be exactly 15 characters')
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Invalid GSTIN format pattern')
  .refine((val) => validateGstinChecksum(val), {
    message: 'Invalid GSTIN checksum digit',
  });

/**
 * POST /api/owner/onboarding/verify-gstin payload schema
 */
export const VerifyGstinPayloadSchema = z
  .object({
    gstin: GstinSchema,
    stateCode: IndianStateCodeSchema,
    tradeName: z.string().trim().max(255).optional(),
  })
  .refine(
    (data) => validateGstinState(data.gstin, data.stateCode),
    {
      message: 'GSTIN state code prefix does not match the provided state code',
      path: ['gstin'],
    }
  );

/**
 * POST /api/owner/onboarding/verify-bank payload schema
 * Enforces double account number confirmation
 */
export const VerifyBankPayloadSchema = z
  .object({
    accountNumber: z
      .string()
      .trim()
      .regex(/^[0-9]{8,20}$/, 'Bank account number must be 8-20 numeric digits'),
    confirmAccountNumber: z
      .string()
      .trim()
      .regex(/^[0-9]{8,20}$/, 'Confirmation account number must be 8-20 numeric digits'),
    ifsc: IfscSchema,
    accountHolderName: z
      .string()
      .trim()
      .min(2, 'Account holder name must be at least 2 characters')
      .max(120, 'Account holder name cannot exceed 120 characters'),
    bankName: z.string().trim().max(120).optional(),
  })
  .refine((data) => data.accountNumber === data.confirmAccountNumber, {
    message: 'Bank account number and confirmation account number do not match',
    path: ['confirmAccountNumber'],
  });

/**
 * Document signed upload URL request schema
 */
export const SignDocumentUploadPayloadSchema = z.object({
  documentType: z.enum([
    'PAN_CARD',
    'GST_CERTIFICATE',
    'CANCELLED_CHEQUE',
    'BANK_STATEMENT',
    'AADHAAR_FRONT',
    'CERTIFICATE_OF_INCORPORATION',
    'OTHER',
  ]),
  fileName: z.string().trim().min(1).max(255),
  fileSizeBytes: z.number().int().positive().max(10 * 1024 * 1024, 'File size cannot exceed 10MB'),
  mimeType: z.enum([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
  ]),
  sha256: z.string().trim().regex(/^[0-9a-fA-F]{64}$/, 'Invalid document SHA-256 digest').optional(),
});

/**
 * Draft saving payload schema
 */
export const OnboardingDraftPayloadSchema = z.object({
  draftRevision: z.number().int().nonnegative(),
  stepIndex: z.number().int().min(1).max(4).optional(),
  data: z.record(z.string(), z.any()),
});

/**
 * POST /api/owner/onboarding/submit atomic payload schema
 */
export const SubmitOnboardingPayloadSchema = z.object({
  draftRevision: z.number().int().nonnegative({
    message: 'draftRevision must be a non-negative integer',
  }),
  idempotencyKey: z.string().uuid({
    message: 'idempotencyKey must be a valid RFC 4122 UUID',
  }),
  consentIds: z
    .array(z.string().uuid({ message: 'Consent ID must be a valid UUID' }))
    .min(1, 'At least one signed statutory consent is required for submission'),
  facts: z.object({
    legalEntityType: LegalEntityTypeSchema,
    declaredGstStatus: DeclaredGstStatusSchema,
    pan: PanSchema,
    panHolderName: z.string().trim().min(2).max(120),
    gstRegistrations: z
      .array(
        z.object({
          gstin: GstinSchema,
          stateCode: IndianStateCodeSchema,
          isPrimaryForState: z.boolean().default(true),
        })
      )
      .optional(),
    turnoverDeclaredBelowThreshold: z.boolean().optional(),
    panScopeConfirmed: z.boolean().optional(),
    expectedTurnoverAnnual: z.number().nonnegative().optional(),
    supplyStates: z.array(IndianStateCodeSchema).optional(),
    requestedPaymentModel: RequestedPaymentModelSchema,
    bankVerificationToken: z.string().trim().min(1).optional(),
  }),
});

export type VerifyGstinPayload = z.infer<typeof VerifyGstinPayloadSchema>;
export type VerifyBankPayload = z.infer<typeof VerifyBankPayloadSchema>;
export type SignDocumentUploadPayload = z.infer<typeof SignDocumentUploadPayloadSchema>;
export type OnboardingDraftPayload = z.infer<typeof OnboardingDraftPayloadSchema>;
export type SubmitOnboardingPayload = z.infer<typeof SubmitOnboardingPayloadSchema>;
