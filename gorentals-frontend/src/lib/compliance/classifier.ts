// src/lib/compliance/classifier.ts
// Pure Deterministic Owner Compliance Classification Engine
// Rule Version: "owner-compliance-v2"

import {
  COMPLIANCE_RULE_VERSION,
  type OwnerComplianceFacts,
  type OwnerComplianceDecisionResult,
  type EffectiveGstStatus,
  type EffectivePaymentModel,
  type DerivedSegment,
  type LegacyCategory,
  type MonitoringRisk,
} from './types';

// Statutory monitoring threshold: ₹20 Lakhs standard threshold in India (services/intra-state aggregate)
export const STATUTORY_TURNOVER_THRESHOLD_INR = 2_000_000;

/**
 * Derives the authoritative EffectiveGstStatus from raw facts.
 * Rule: Expected turnover is monitoring data ONLY. It must NEVER alone make an owner UNREGISTERED_ELIGIBLE.
 */
export function deriveEffectiveGstStatus(facts: OwnerComplianceFacts): {
  status: EffectiveGstStatus;
  reasons: string[];
} {
  // If explicitly pre-computed and authoritative, use it
  if (facts.effectiveGstStatus) {
    return { status: facts.effectiveGstStatus, reasons: [] };
  }

  const reasons: string[] = [];

  switch (facts.declaredGstStatus) {
    case 'REGISTERED': {
      const registrations = facts.gstRegistrations || [];
      if (registrations.length === 0) {
        reasons.push('Owner declared registered status, but no GSTIN registrations are submitted.');
        return { status: 'REVIEW_REQUIRED', reasons };
      }

      const activeVerified = registrations.filter(
        (reg) => reg.verificationStatus === 'VERIFIED' && reg.isActive
      );

      if (activeVerified.length > 0) {
        return { status: 'REGISTERED_ACTIVE', reasons: ['Verified active GSTIN registration confirmed.'] };
      }

      const verifiedInactive = registrations.filter(
        (reg) => reg.verificationStatus === 'VERIFIED' && !reg.isActive
      );
      if (verifiedInactive.length > 0) {
        reasons.push('All verified GSTIN registrations are marked inactive.');
        return { status: 'REGISTERED_INACTIVE', reasons };
      }

      const pendingOrManual = registrations.filter(
        (reg) => reg.verificationStatus === 'PENDING' || reg.verificationStatus === 'MANUAL_REVIEW'
      );
      if (pendingOrManual.length > 0) {
        reasons.push('GSTIN registration is pending verification or under manual review.');
        return { status: 'REGISTERED_PENDING_VERIFICATION', reasons };
      }

      reasons.push('All submitted GSTIN registrations failed automated verification.');
      return { status: 'REVIEW_REQUIRED', reasons };
    }

    case 'UNREGISTERED': {
      // Must have PAN-scope confirmation and turnover declaration below threshold
      const declaredBelow = facts.turnoverDeclaredBelowThreshold === true;
      const panConfirmed = facts.panScopeConfirmed === true;

      if (declaredBelow && panConfirmed) {
        return {
          status: 'UNREGISTERED_ELIGIBLE',
          reasons: ['Turnover declared below threshold with PAN-scope confirmation.'],
        };
      }

      if (declaredBelow && !panConfirmed) {
        reasons.push('Turnover declared below threshold, but PAN-wide confirmation is missing.');
        return { status: 'UNREGISTERED_DECLARED', reasons };
      }

      reasons.push('Turnover threshold declaration is incomplete or requires review.');
      return { status: 'UNREGISTERED_DECLARED', reasons };
    }

    case 'REGISTRATION_PENDING': {
      if (facts.isGstPendingApplication === true) {
        return {
          status: 'REGISTRATION_PENDING',
          reasons: ['GST registration application pending with GST authority.'],
        };
      }
      reasons.push('Registration pending declared without supporting application confirmation.');
      return { status: 'REVIEW_REQUIRED', reasons };
    }

    case 'UNSURE': {
      reasons.push('Owner declared unsure GST status; requires compliance team review.');
      return { status: 'REVIEW_REQUIRED', reasons };
    }

    default: {
      reasons.push(`Unrecognized declared GST status: ${String(facts.declaredGstStatus)}`);
      return { status: 'REVIEW_REQUIRED', reasons };
    }
  }
}

/**
 * Validates prerequisites for GORENTLS_COLLECTS payment model.
 * Prerequisite rule:
 * GORENTLS_COLLECTS becomes effective ONLY IF ALL are true:
 * 1. Collection arrangement status = ACTIVE
 * 2. Bank account verified
 * 3. Payment-provider account configured
 * 4. Versioned collection-authorization consent accepted
 * 5. Owner approved by admin
 */
export function deriveEffectivePaymentModel(facts: OwnerComplianceFacts): {
  model: EffectivePaymentModel;
  missingPrerequisites: string[];
} {
  if (facts.requestedPaymentModel === 'OWNER_COLLECTS') {
    return { model: 'OWNER_COLLECTS', missingPrerequisites: [] };
  }

  // Requested model is GORENTLS_COLLECTS -> enforce all 5 hard prerequisites
  const missing: string[] = [];

  if (facts.collectionArrangementStatus !== 'ACTIVE') {
    missing.push('Collection arrangement status is not ACTIVE (current: ' + (facts.collectionArrangementStatus || 'NONE') + ')');
  }

  if (facts.isBankVerified !== true) {
    missing.push('Bank account has not been verified');
  }

  if (facts.isPaymentProviderConfigured !== true) {
    missing.push('Payment provider account is not configured');
  }

  if (facts.isCollectionConsentAccepted !== true) {
    missing.push('Versioned collection-authorization consent has not been accepted');
  }

  if (facts.isOwnerApprovedByAdmin !== true) {
    missing.push('Owner account has not received administrator approval');
  }

  if (missing.length === 0) {
    return { model: 'GORENTLS_COLLECTS', missingPrerequisites: [] };
  }

  return { model: 'UNRESOLVED', missingPrerequisites: missing };
}

/**
 * Formats owner-friendly status labels for the frontend.
 * Explicitly avoids exposing internal labels like "TYPE_C" or "TYPE_A".
 */
export function getFriendlySegmentLabel(segment: DerivedSegment): string {
  switch (segment) {
    case 'UNREGISTERED_OWNER_COLLECTS':
      return 'Unregistered owner, direct rental collection';
    case 'UNREGISTERED_PLATFORM_COLLECTS':
      return 'Unregistered owner, GoRentls collects rental payments';
    case 'REGISTERED_OWNER_COLLECTS':
      return 'Registered owner, direct rental collection';
    case 'REGISTERED_PLATFORM_COLLECTS':
      return 'Registered owner, GoRentls collects rental payments';
    case 'UNSUPPORTED_BY_POLICY':
      return 'Platform collection for unregistered owners is currently unsupported by policy';
    case 'REVIEW_REQUIRED':
    default:
      return 'Compliance review in progress';
  }
}

/**
 * Pure, versioned compliance classifier function.
 * rule_version: "owner-compliance-v2"
 */
export function deriveOwnerCompliance(facts: OwnerComplianceFacts): OwnerComplianceDecisionResult {
  const allReasons: string[] = [];

  // 1. Derive or load Effective GST Status
  const { status: effectiveGstStatus, reasons: gstReasons } = deriveEffectiveGstStatus(facts);
  allReasons.push(...gstReasons);

  // 2. Derive Effective Payment Model
  const { model: effectivePaymentModel, missingPrerequisites } = deriveEffectivePaymentModel(facts);
  if (missingPrerequisites.length > 0) {
    allReasons.push(...missingPrerequisites);
  }

  // 3. Evaluate Derived Segment & Legacy Category per non-negotiable matrix
  let segment: DerivedSegment = 'REVIEW_REQUIRED';
  let legacyCategory: LegacyCategory = 'REVIEW_REQUIRED';

  if (effectiveGstStatus === 'UNREGISTERED_ELIGIBLE' && effectivePaymentModel === 'OWNER_COLLECTS') {
    segment = 'UNREGISTERED_OWNER_COLLECTS';
    legacyCategory = 'TYPE_A';
  } else if (effectiveGstStatus === 'UNREGISTERED_ELIGIBLE' && effectivePaymentModel === 'GORENTLS_COLLECTS') {
    const isPlatformAllowedForUnregistered = Boolean(facts.featureFlags?.allowUnregisteredPlatformCollection);
    if (isPlatformAllowedForUnregistered) {
      segment = 'UNREGISTERED_PLATFORM_COLLECTS';
      legacyCategory = 'NONE';
    } else {
      segment = 'UNSUPPORTED_BY_POLICY';
      legacyCategory = 'NONE';
      allReasons.push(
        'Platform collection for unregistered owners is currently unsupported by policy (business restriction, not a GST-law prohibition).'
      );
    }
  } else if (effectiveGstStatus === 'REGISTERED_ACTIVE' && effectivePaymentModel === 'OWNER_COLLECTS') {
    segment = 'REGISTERED_OWNER_COLLECTS';
    legacyCategory = 'TYPE_B';
  } else if (effectiveGstStatus === 'REGISTERED_ACTIVE' && effectivePaymentModel === 'GORENTLS_COLLECTS') {
    segment = 'REGISTERED_PLATFORM_COLLECTS';
    legacyCategory = 'TYPE_C';
  } else {
    // Anything unresolved, pending, conflicting, or lacking prerequisites falls back to REVIEW_REQUIRED
    segment = 'REVIEW_REQUIRED';
    legacyCategory = 'REVIEW_REQUIRED';
  }

  // 4. Monitoring Risk Evaluation (Continuous Monitoring)
  let monitoringRisk: MonitoringRisk = 'LOW';
  if (facts.expectedTurnoverAnnual && facts.expectedTurnoverAnnual >= STATUTORY_TURNOVER_THRESHOLD_INR) {
    if (effectiveGstStatus !== 'REGISTERED_ACTIVE') {
      monitoringRisk = 'HIGH';
      allReasons.push(
        `Expected annual turnover (₹${facts.expectedTurnoverAnnual.toLocaleString('en-IN')}) exceeds statutory threshold (₹${STATUTORY_TURNOVER_THRESHOLD_INR.toLocaleString('en-IN')}) for unregistered operation.`
      );
    }
  } else if (effectiveGstStatus === 'REGISTRATION_PENDING' || effectiveGstStatus === 'UNREGISTERED_DECLARED') {
    monitoringRisk = 'MEDIUM';
  } else if (segment === 'REVIEW_REQUIRED') {
    monitoringRisk = 'MEDIUM';
  }

  return {
    segment,
    legacyCategory,
    effectivePaymentModel,
    effectiveGstStatus,
    monitoringRisk,
    ruleVersion: COMPLIANCE_RULE_VERSION,
    reasons: allReasons,
    userFriendlyLabel: getFriendlySegmentLabel(segment),
  };
}
