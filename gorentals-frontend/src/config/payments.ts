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

  // Vehicle payments engine enabled (defaults to false / fail-closed pending Gate 0 statutory sign-offs)
  VEHICLE_PAYMENTS_ENABLED: process.env.VEHICLE_PAYMENTS_ENABLED === 'true',

  // Automated sub-merchant settlement payout release enabled (defaults to false / fail-closed)
  SETTLEMENT_PAYOUT_ENABLED: process.env.SETTLEMENT_PAYOUT_ENABLED === 'true',

  // Global emergency payments kill switch (defaults to false)
  PAYMENTS_KILL_SWITCH: process.env.PAYMENTS_KILL_SWITCH === 'true',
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
    isVehiclePaymentsEnabled: PAYMENTS_CONFIG.VEHICLE_PAYMENTS_ENABLED,
    isSettlementPayoutEnabled: PAYMENTS_CONFIG.SETTLEMENT_PAYOUT_ENABLED,
    isPaymentsKillSwitchActive: PAYMENTS_CONFIG.PAYMENTS_KILL_SWITCH,
    modeLabel: PAYMENTS_CONFIG.PAYMENTS_ENABLED
      ? (PAYMENTS_CONFIG.PRODUCTION_ENABLED ? 'Production Enabled' : 'Restricted Beta')
      : 'Sandbox Mode',
  };
}
