// src/lib/compliance/types.ts
// Domain Types & Contracts for Server-Verified Owner Compliance System
// Rule Version: "owner-compliance-v2"

export const COMPLIANCE_RULE_VERSION = 'owner-compliance-v2' as const;

/**
 * Recognized Legal Entity Types under Indian Corporate and Commercial Framework
 */
export type LegalEntityType =
  | 'INDIVIDUAL_PROPRIETOR'
  | 'PARTNERSHIP'
  | 'LLP'
  | 'PRIVATE_LIMITED'
  | 'PUBLIC_LIMITED'
  | 'HUF'
  | 'TRUST_SOCIETY'
  | 'OTHER';

/**
 * Owner Self-Declared GST Status (Source Fact)
 */
export type DeclaredGstStatus =
  | 'REGISTERED'
  | 'UNREGISTERED'
  | 'REGISTRATION_PENDING'
  | 'UNSURE';

/**
 * Backend Authoritative / Verified GST Status
 */
export type EffectiveGstStatus =
  | 'UNREGISTERED_DECLARED'
  | 'UNREGISTERED_ELIGIBLE'
  | 'REGISTRATION_PENDING'
  | 'REGISTERED_PENDING_VERIFICATION'
  | 'REGISTERED_ACTIVE'
  | 'REGISTERED_INACTIVE'
  | 'REVIEW_REQUIRED';

/**
 * Owner-Requested Rental Payment Settlement Model
 */
export type RequestedPaymentModel =
  | 'OWNER_COLLECTS'
  | 'GORENTLS_COLLECTS';

/**
 * Backend Verified Settlement Model
 * Only GORENTLS_COLLECTS if all 5 collection prerequisites pass.
 */
export type EffectivePaymentModel =
  | 'OWNER_COLLECTS'
  | 'GORENTLS_COLLECTS'
  | 'UNRESOLVED';

/**
 * Pure Derived Compliance Segment
 */
export type DerivedSegment =
  | 'UNREGISTERED_OWNER_COLLECTS'
  | 'UNREGISTERED_PLATFORM_COLLECTS'
  | 'REGISTERED_OWNER_COLLECTS'
  | 'REGISTERED_PLATFORM_COLLECTS'
  | 'UNSUPPORTED_BY_POLICY'
  | 'REVIEW_REQUIRED';

/**
 * Legacy Internal Shorthand Category (For internal analytics / backwards compatibility only)
 * NEVER exposed to owners in UI or user-facing messaging.
 */
export type LegacyCategory =
  | 'TYPE_A'
  | 'TYPE_B'
  | 'TYPE_C'
  | 'NONE'
  | 'REVIEW_REQUIRED';

/**
 * Continuous Compliance & Monitoring Risk
 */
export type MonitoringRisk =
  | 'LOW'
  | 'MEDIUM'
  | 'HIGH';

/**
 * Verified State-Specific GST Registration Fact
 */
export interface GstRegistrationFact {
  id?: string;
  gstin: string;
  stateCode: string; // 2-digit Indian GST State Code (e.g., '36', '29', '27')
  taxRegime?: 'REGULAR' | 'COMPOSITION' | 'UNKNOWN';
  verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';
  isPrimaryForState: boolean;
  isActive: boolean;
  legalTradeName?: string | null;
  verifiedAt?: string | null;
}

/**
 * Collection Arrangement Prerequisite Facts
 */
export interface CollectionPrerequisites {
  collectionArrangementStatus?: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED' | 'TERMINATED';
  isBankVerified?: boolean;
  isPaymentProviderConfigured?: boolean;
  isCollectionConsentAccepted?: boolean;
  isOwnerApprovedByAdmin?: boolean;
}

/**
 * Turnover & Supply Declarations (PAN Scope)
 */
export interface TurnoverDeclarations {
  turnoverDeclaredBelowThreshold?: boolean;
  panScopeConfirmed?: boolean;
  expectedTurnoverAnnual?: number; // Monitoring data only; NEVER alone makes owner UNREGISTERED_ELIGIBLE
  supplyStates?: string[]; // 2-digit state codes
}

/**
 * Source Facts payload input to pure classifier function
 */
export interface OwnerComplianceFacts extends CollectionPrerequisites, TurnoverDeclarations {
  legalEntityType: LegalEntityType;
  declaredGstStatus: DeclaredGstStatus;
  effectiveGstStatus?: EffectiveGstStatus;
  gstRegistrations?: GstRegistrationFact[];
  isGstPendingApplication?: boolean;
  requestedPaymentModel: RequestedPaymentModel;
  
  featureFlags?: {
    allowUnregisteredPlatformCollection?: boolean; // Default false
  };
}

/**
 * Pure Classifier Output Contract
 */
export interface OwnerComplianceDecisionResult {
  segment: DerivedSegment;
  legacyCategory: LegacyCategory;
  effectivePaymentModel: EffectivePaymentModel;
  effectiveGstStatus: EffectiveGstStatus;
  monitoringRisk: MonitoringRisk;
  ruleVersion: typeof COMPLIANCE_RULE_VERSION;
  reasons: string[];
  userFriendlyLabel: string;
}

/**
 * Encrypted Field Contract for PAN & Bank Account PII
 */
export interface EncryptedFieldResult {
  ciphertext: string;
  hash: string;
  last4: string;
}
