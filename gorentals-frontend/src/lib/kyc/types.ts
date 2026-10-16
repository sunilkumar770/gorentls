// src/lib/kyc/types.ts
import type { DeclarationKey } from './declarations';

export type KycWizardStep = 0 | 1 | 2 | 3;

export interface StoreDetailsData {
  storeName: string;
  storePhone: string;
  storeEmail: string;
  storeType: string;
  storeAddressLine1: string;
  storeAddressLine2?: string | null;
  storeCity: string;
  storeState: string;
  storePincode: string;
  formattedAddress?: string | null;
  placeId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locality?: string | null;
  landmark?: string | null;
  mapUrl?: string | null;
  addressSource?: string | null;
  isAddressVerified?: boolean;
  productsDescription: string;
  productsQuantitySummary: string;
  aadhaarFrontUrl?: string | null;
}

export type NonCollectionReason = 'COMPOSITION_SCHEME' | 'EXEMPT_SUPPLIES' | 'OTHER';

export interface GstStepData {
  gstStatus: 'registered' | 'unregistered';
  gstin?: string | null;
  taxCollection: 'collecting' | 'not_collecting' | 'none';
  nonCollectionReason?: NonCollectionReason | null;
  nonCollectionNote?: string | null;
  declarationAccepted: boolean;
  signedName: string;
  verifiedTradeName?: string | null;
  verifiedState?: string | null;
}

export interface PayoutStepData {
  primaryUpiId: string;
  backupUpiId?: string | null;
  declarationAccepted: boolean;
  holderName?: string | null;
}

export interface SignedDeclarationRecord {
  declarationKey: DeclarationKey;
  version: string;
  textHash: string;
  exactText: string;
  accepted: boolean;
  signedName: string;
  ip?: string;
  userAgent?: string;
  createdAt: string;
}

export interface KycDraftState {
  currentStep: KycWizardStep;
  store: StoreDetailsData;
  gst: GstStepData;
  payout: PayoutStepData;
  updatedAt?: string;
}

export interface KycSubmissionPayload {
  store: StoreDetailsData;
  gst: GstStepData;
  payout: PayoutStepData;
  finalConsentAccepted: boolean;
}
