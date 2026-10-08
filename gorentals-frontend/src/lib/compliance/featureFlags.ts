// src/lib/compliance/featureFlags.ts
// Compliance Module Feature Flags and Runtime Configuration Resolver

export interface ComplianceFeatureFlags {
  /**
   * Master kill-switch / rollout flag for Owner Compliance Onboarding & Gates.
   * Defaults to false (default OFF). Set OWNER_COMPLIANCE_ONBOARDING=true to enable.
   */
  OWNER_COMPLIANCE_ONBOARDING: boolean;

  /**
   * Flag enabling Platform Collection model enforcement.
   * Defaults to false unless explicitly enabled via environment.
   */
  PLATFORM_COLLECTION: boolean;

  /**
   * Flag enabling Unregistered Platform Collection enforcement.
   * Defaults to false unless explicitly enabled via environment.
   */
  UNREGISTERED_PLATFORM_COLLECTION: boolean;
}

/**
 * Server-side resolution function for Compliance Feature Flags.
 * Reads environment variables with safe defaults.
 */
export function getComplianceFeatureFlags(): ComplianceFeatureFlags {
  const parseBool = (val: string | undefined, defaultValue: boolean): boolean => {
    if (val === undefined || val === '') return defaultValue;
    return val.toLowerCase() === 'true' || val === '1';
  };

  return {
    OWNER_COMPLIANCE_ONBOARDING: parseBool(
      process.env.OWNER_COMPLIANCE_ONBOARDING ??
        process.env.FEATURE_OWNER_COMPLIANCE_ONBOARDING ??
        process.env.NEXT_PUBLIC_FEATURE_OWNER_COMPLIANCE_ONBOARDING,
      false
    ),
    PLATFORM_COLLECTION: parseBool(
      process.env.PLATFORM_COLLECTION ??
        process.env.FEATURE_PLATFORM_COLLECTION ??
        process.env.NEXT_PUBLIC_FEATURE_PLATFORM_COLLECTION,
      false
    ),
    UNREGISTERED_PLATFORM_COLLECTION: parseBool(
      process.env.UNREGISTERED_PLATFORM_COLLECTION ??
        process.env.FEATURE_UNREGISTERED_PLATFORM_COLLECTION ??
        process.env.NEXT_PUBLIC_FEATURE_UNREGISTERED_PLATFORM_COLLECTION,
      false
    ),
  };
}

/**
 * Helper to check whether owner compliance onboarding & gates are active.
 */
export function isOwnerComplianceOnboardingEnabled(): boolean {
  return getComplianceFeatureFlags().OWNER_COMPLIANCE_ONBOARDING;
}

/**
 * Helper to check whether platform collection is active.
 */
export function isPlatformCollectionEnabled(): boolean {
  return getComplianceFeatureFlags().PLATFORM_COLLECTION;
}

/**
 * Helper to check whether unregistered platform collection is active.
 */
export function isUnregisteredPlatformCollectionEnabled(): boolean {
  return getComplianceFeatureFlags().UNREGISTERED_PLATFORM_COLLECTION;
}
