// src/app/(dashboard)/owner/compliance/types.ts
// Domain Types & Wizard Form State for Owner Compliance Onboarding

import {
  type LegalEntityType,
  type DeclaredGstStatus,
  type RequestedPaymentModel,
  COMPLIANCE_RULE_VERSION,
} from '@/lib/compliance/types';
import { GST_STATE_CODE_MAP } from '@/lib/compliance/gstin';

export { COMPLIANCE_RULE_VERSION, GST_STATE_CODE_MAP };

export type WizardStep = 1 | 2 | 3 | 4;

export interface WizardGstinItem {
  id: string; // Client-side item ID for React key
  gstin: string;
  stateCode: string;
  tradeName?: string;
  legalBusinessName?: string;
  verificationStatus: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';
  referenceId?: string;
  isPrimaryForState: boolean;
  verifiedAt?: string;
  errorMessage?: string;
}

export interface WizardBankAccount {
  accountNumber: string;
  confirmAccountNumber: string;
  ifsc: string;
  accountHolderName: string;
  bankName?: string;
  accountNumberLast4?: string;
  verificationStatus: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'FAILED' | 'PENNY_DROP_PENDING' | 'MANUAL_REVIEW';
  referenceId?: string;
  verifiedAt?: string;
  errorMessage?: string;
}

export type UploadedDocType = 'PAN_CARD' | 'GST_CERTIFICATE' | 'CANCELLED_CHEQUE' | 'BANK_STATEMENT';

export interface WizardUploadedDoc {
  id: string; // documentId returned from sign-upload
  documentType: UploadedDocType;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  storagePath: string;
  status: 'PENDING_UPLOAD' | 'UPLOADED' | 'VERIFIED';
  uploadedAt: string;
}

export interface WizardFormData {
  // Step 1: Identity & Address
  legalEntityType: LegalEntityType;
  legalName: string; // PAN holder name
  pan: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateCode: string; // 2-digit GST state code
  pincode: string;

  // Step 2: GST Registration & Declarations
  isGstRegistered: 'YES' | 'NO' | 'UNSURE';
  isRegistrationPending?: boolean;
  pendingApplicationConfirmed?: boolean;
  gstRegistrations: WizardGstinItem[];
  turnoverDeclaredBelowThreshold?: boolean;
  panScopeConfirmed?: boolean;
  expectedTurnoverAnnual?: number;
  supplyStates?: string[];
  unsureAcknowledged?: boolean;

  // Step 3: Collection Preference & Bank Settlement
  requestedPaymentModel: RequestedPaymentModel;
  bankAccount: WizardBankAccount;
  collectionConsentAccepted?: boolean;
  consentRuleVersion: string;
  uploadedDocuments: WizardUploadedDoc[];

  // Step 4: Declarations & Submit
  statutoryTruthAccepted?: boolean;
  penaltiesAcknowledged?: boolean;
}

export const INITIAL_WIZARD_FORM_DATA: WizardFormData = {
  legalEntityType: 'INDIVIDUAL_PROPRIETOR',
  legalName: '',
  pan: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  stateCode: '36', // Default Telangana
  pincode: '',

  isGstRegistered: 'NO',
  isRegistrationPending: false,
  pendingApplicationConfirmed: false,
  gstRegistrations: [],
  turnoverDeclaredBelowThreshold: true,
  panScopeConfirmed: false,
  expectedTurnoverAnnual: 0,
  supplyStates: ['36'],
  unsureAcknowledged: false,

  requestedPaymentModel: 'OWNER_COLLECTS',
  bankAccount: {
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    accountHolderName: '',
    bankName: '',
    verificationStatus: 'UNVERIFIED',
  },
  collectionConsentAccepted: false,
  consentRuleVersion: COMPLIANCE_RULE_VERSION,
  uploadedDocuments: [],

  statutoryTruthAccepted: false,
  penaltiesAcknowledged: false,
};

export interface WizardDraftState {
  revision: number;
  stepIndex: WizardStep;
  data: WizardFormData;
  lastSavedAt?: string;
}

export interface SubmissionResult {
  success: boolean;
  onboardingStatus: string;
  idempotencyKey: string;
  compliance: {
    status: string;
    friendlyLabel: string;
    reasons: string[];
  };
}
