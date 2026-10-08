// __tests__/compliance/classifier.test.ts
import { describe, it, expect } from 'vitest';
import { deriveOwnerCompliance } from '@/lib/compliance/classifier';
import { COMPLIANCE_RULE_VERSION, type OwnerComplianceFacts } from '@/lib/compliance/types';

describe('Owner Compliance Pure Classifier Engine', () => {
  const baseActivePrerequisites = {
    collectionArrangementStatus: 'ACTIVE' as const,
    isBankVerified: true,
    isPaymentProviderConfigured: true,
    isCollectionConsentAccepted: true,
    isOwnerApprovedByAdmin: true,
  };

  describe('Core Matrix Combinations', () => {
    // 1. UNREGISTERED_ELIGIBLE + OWNER_COLLECTS -> UNREGISTERED_OWNER_COLLECTS (TYPE_A)
    it('derives UNREGISTERED_OWNER_COLLECTS (TYPE_A) when unregistered owner is eligible and collects directly', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNREGISTERED',
        turnoverDeclaredBelowThreshold: true,
        panScopeConfirmed: true,
        requestedPaymentModel: 'OWNER_COLLECTS',
      };

      const result = deriveOwnerCompliance(facts);

      expect(result.segment).toBe('UNREGISTERED_OWNER_COLLECTS');
      expect(result.legacyCategory).toBe('TYPE_A');
      expect(result.effectivePaymentModel).toBe('OWNER_COLLECTS');
      expect(result.effectiveGstStatus).toBe('UNREGISTERED_ELIGIBLE');
      expect(result.ruleVersion).toBe(COMPLIANCE_RULE_VERSION);
      expect(result.userFriendlyLabel).toBe('Unregistered owner, direct rental collection');
    });

    // 2. UNREGISTERED_ELIGIBLE + GORENTLS_COLLECTS -> UNSUPPORTED_BY_POLICY (flag off)
    it('derives UNSUPPORTED_BY_POLICY when unregistered owner requests platform collection with feature flag off', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNREGISTERED',
        turnoverDeclaredBelowThreshold: true,
        panScopeConfirmed: true,
        requestedPaymentModel: 'GORENTLS_COLLECTS',
        ...baseActivePrerequisites,
        featureFlags: { allowUnregisteredPlatformCollection: false },
      };

      const result = deriveOwnerCompliance(facts);

      expect(result.segment).toBe('UNSUPPORTED_BY_POLICY');
      expect(result.legacyCategory).toBe('NONE');
      expect(result.effectivePaymentModel).toBe('GORENTLS_COLLECTS');
      expect(result.effectiveGstStatus).toBe('UNREGISTERED_ELIGIBLE');
      // Must be a business restriction, never a GST-law prohibition
      expect(result.reasons.some((r) => r.includes('business restriction, not a GST-law prohibition'))).toBe(true);
      expect(result.userFriendlyLabel).toBe('Platform collection for unregistered owners is currently unsupported by policy');
    });

    // 3. UNREGISTERED_ELIGIBLE + GORENTLS_COLLECTS -> UNREGISTERED_PLATFORM_COLLECTS (flag on)
    it('derives UNREGISTERED_PLATFORM_COLLECTS when unregistered owner requests platform collection with feature flag on and prerequisites met', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNREGISTERED',
        turnoverDeclaredBelowThreshold: true,
        panScopeConfirmed: true,
        requestedPaymentModel: 'GORENTLS_COLLECTS',
        ...baseActivePrerequisites,
        featureFlags: { allowUnregisteredPlatformCollection: true },
      };

      const result = deriveOwnerCompliance(facts);

      expect(result.segment).toBe('UNREGISTERED_PLATFORM_COLLECTS');
      expect(result.legacyCategory).toBe('NONE');
      expect(result.effectivePaymentModel).toBe('GORENTLS_COLLECTS');
      expect(result.effectiveGstStatus).toBe('UNREGISTERED_ELIGIBLE');
      expect(result.userFriendlyLabel).toBe('Unregistered owner, GoRentls collects rental payments');
    });

    // 4. REGISTERED_ACTIVE + OWNER_COLLECTS -> REGISTERED_OWNER_COLLECTS (TYPE_B)
    it('derives REGISTERED_OWNER_COLLECTS (TYPE_B) when registered active owner collects directly', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'PRIVATE_LIMITED',
        declaredGstStatus: 'REGISTERED',
        gstRegistrations: [
          {
            gstin: '29AAACG0565D1ZW',
            stateCode: '29',
            verificationStatus: 'VERIFIED',
            isPrimaryForState: true,
            isActive: true,
          },
        ],
        requestedPaymentModel: 'OWNER_COLLECTS',
      };

      const result = deriveOwnerCompliance(facts);

      expect(result.segment).toBe('REGISTERED_OWNER_COLLECTS');
      expect(result.legacyCategory).toBe('TYPE_B');
      expect(result.effectivePaymentModel).toBe('OWNER_COLLECTS');
      expect(result.effectiveGstStatus).toBe('REGISTERED_ACTIVE');
      expect(result.userFriendlyLabel).toBe('Registered owner, direct rental collection');
    });

    // 5. REGISTERED_ACTIVE + GORENTLS_COLLECTS -> REGISTERED_PLATFORM_COLLECTS (TYPE_C)
    it('derives REGISTERED_PLATFORM_COLLECTS (TYPE_C) when registered active owner passes all 5 platform collection prerequisites', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'LLP',
        declaredGstStatus: 'REGISTERED',
        gstRegistrations: [
          {
            gstin: '36AABCB1234D1ZD',
            stateCode: '36',
            verificationStatus: 'VERIFIED',
            isPrimaryForState: true,
            isActive: true,
          },
        ],
        requestedPaymentModel: 'GORENTLS_COLLECTS',
        ...baseActivePrerequisites,
      };

      const result = deriveOwnerCompliance(facts);

      expect(result.segment).toBe('REGISTERED_PLATFORM_COLLECTS');
      expect(result.legacyCategory).toBe('TYPE_C');
      expect(result.effectivePaymentModel).toBe('GORENTLS_COLLECTS');
      expect(result.effectiveGstStatus).toBe('REGISTERED_ACTIVE');
      expect(result.userFriendlyLabel).toBe('Registered owner, GoRentls collects rental payments');
    });
  });

  describe('Prerequisite Gates for GORENTLS_COLLECTS', () => {
    const validGstFacts: OwnerComplianceFacts = {
      legalEntityType: 'PRIVATE_LIMITED',
      declaredGstStatus: 'REGISTERED',
      gstRegistrations: [
        {
          gstin: '29AAACG0565D1ZW',
          stateCode: '29',
          verificationStatus: 'VERIFIED',
          isPrimaryForState: true,
          isActive: true,
        },
      ],
      requestedPaymentModel: 'GORENTLS_COLLECTS',
      ...baseActivePrerequisites,
    };

    it('falls back to REVIEW_REQUIRED if collection arrangement status is not ACTIVE', () => {
      const facts = { ...validGstFacts, collectionArrangementStatus: 'PENDING' as const };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectivePaymentModel).toBe('UNRESOLVED');
      expect(result.reasons.some((r) => r.includes('Collection arrangement status is not ACTIVE'))).toBe(true);
    });

    it('falls back to REVIEW_REQUIRED if bank account is not verified', () => {
      const facts = { ...validGstFacts, isBankVerified: false };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectivePaymentModel).toBe('UNRESOLVED');
      expect(result.reasons.some((r) => r.includes('Bank account has not been verified'))).toBe(true);
    });

    it('falls back to REVIEW_REQUIRED if payment provider account is not configured', () => {
      const facts = { ...validGstFacts, isPaymentProviderConfigured: false };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectivePaymentModel).toBe('UNRESOLVED');
      expect(result.reasons.some((r) => r.includes('Payment provider account is not configured'))).toBe(true);
    });

    it('falls back to REVIEW_REQUIRED if collection consent agreement is not accepted', () => {
      const facts = { ...validGstFacts, isCollectionConsentAccepted: false };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectivePaymentModel).toBe('UNRESOLVED');
      expect(result.reasons.some((r) => r.includes('Versioned collection-authorization consent has not been accepted'))).toBe(true);
    });

    it('falls back to REVIEW_REQUIRED if admin approval is missing', () => {
      const facts = { ...validGstFacts, isOwnerApprovedByAdmin: false };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectivePaymentModel).toBe('UNRESOLVED');
      expect(result.reasons.some((r) => r.includes('Owner account has not received administrator approval'))).toBe(true);
    });
  });

  describe('Unresolved / Conflicting GST Status Edge Cases', () => {
    it('sets REVIEW_REQUIRED when owner declares REGISTERED but provides 0 registrations', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'REGISTERED',
        gstRegistrations: [],
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectiveGstStatus).toBe('REVIEW_REQUIRED');
    });

    it('sets REGISTERED_PENDING_VERIFICATION when registration is pending verification', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'REGISTERED',
        gstRegistrations: [
          {
            gstin: '29AAACG0565D1ZW',
            stateCode: '29',
            verificationStatus: 'PENDING',
            isPrimaryForState: true,
            isActive: true,
          },
        ],
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectiveGstStatus).toBe('REGISTERED_PENDING_VERIFICATION');
    });

    it('sets REGISTERED_INACTIVE when all verified registrations are inactive', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'REGISTERED',
        gstRegistrations: [
          {
            gstin: '29AAACG0565D1ZW',
            stateCode: '29',
            verificationStatus: 'VERIFIED',
            isPrimaryForState: true,
            isActive: false,
          },
        ],
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectiveGstStatus).toBe('REGISTERED_INACTIVE');
    });

    it('sets UNREGISTERED_DECLARED when turnover is below threshold but PAN scope is not confirmed', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNREGISTERED',
        turnoverDeclaredBelowThreshold: true,
        panScopeConfirmed: false, // missing pan scope confirmation
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectiveGstStatus).toBe('UNREGISTERED_DECLARED');
      expect(result.reasons.some((r) => r.includes('PAN-wide confirmation is missing'))).toBe(true);
    });

    it('sets REVIEW_REQUIRED when status is UNSURE', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNSURE',
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      expect(result.segment).toBe('REVIEW_REQUIRED');
      expect(result.effectiveGstStatus).toBe('REVIEW_REQUIRED');
    });
  });

  describe('Turnover Monitoring Data Separation', () => {
    it('never alone makes an owner UNREGISTERED_ELIGIBLE if declarations are missing', () => {
      // Expected turnover provided as low, but formal declarations not signed
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNREGISTERED',
        expectedTurnoverAnnual: 100_000, // low turnover
        turnoverDeclaredBelowThreshold: false,
        panScopeConfirmed: false,
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      // Expected turnover alone CANNOT grant eligibility
      expect(result.effectiveGstStatus).not.toBe('UNREGISTERED_ELIGIBLE');
      expect(result.segment).toBe('REVIEW_REQUIRED');
    });

    it('triggers HIGH monitoringRisk when turnover exceeds statutory ₹20 Lakhs for unregistered owners', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNREGISTERED',
        turnoverDeclaredBelowThreshold: true,
        panScopeConfirmed: true,
        expectedTurnoverAnnual: 2_500_000, // ₹25 Lakhs (exceeds ₹20L threshold)
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      expect(result.monitoringRisk).toBe('HIGH');
      expect(result.reasons.some((r) => r.includes('exceeds statutory threshold'))).toBe(true);
    });

    it('maintains LOW monitoringRisk when turnover is below statutory threshold', () => {
      const facts: OwnerComplianceFacts = {
        legalEntityType: 'INDIVIDUAL_PROPRIETOR',
        declaredGstStatus: 'UNREGISTERED',
        turnoverDeclaredBelowThreshold: true,
        panScopeConfirmed: true,
        expectedTurnoverAnnual: 500_000, // ₹5 Lakhs
        requestedPaymentModel: 'OWNER_COLLECTS',
      };
      const result = deriveOwnerCompliance(facts);
      expect(result.monitoringRisk).toBe('LOW');
    });
  });
});
