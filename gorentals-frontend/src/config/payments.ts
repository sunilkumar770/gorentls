/**
 * Server-side payment feature gates configuration.
 * Centralizes gating logic to prevent accidental production settlements.
 * Fails closed by default if environment variables are not set.
 */

export const PAYMENTS_CONFIG = {
  // Real payments enabled (defaults to false / fail-closed)
  PAYMENTS_ENABLED: process.env.PAYMENTS_ENABLED === 'true',

  // Sandbox simulation enabled (defaults to true if not explicitly set to 'false')
  SANDBOX_MODE: process.env.SANDBOX_MODE !== 'false',

  // Production environment flag (defaults to false)
  PRODUCTION_ENABLED: process.env.PRODUCTION_ENABLED === 'true',
} as const;

/**
 * Returns a derived, safe payment configuration for the client UI.
 * Does not expose raw sensitive environment secrets.
 */
export function getSafePaymentConfig() {
  return {
    isPaymentsEnabled: PAYMENTS_CONFIG.PAYMENTS_ENABLED,
    isSandboxMode: PAYMENTS_CONFIG.SANDBOX_MODE,
    isProductionEnabled: PAYMENTS_CONFIG.PRODUCTION_ENABLED,
    modeLabel: PAYMENTS_CONFIG.PAYMENTS_ENABLED
      ? (PAYMENTS_CONFIG.PRODUCTION_ENABLED ? 'Production Enabled' : 'Restricted Beta')
      : 'Sandbox Mode',
  };
}
