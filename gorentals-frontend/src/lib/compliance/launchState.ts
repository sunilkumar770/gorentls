import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import type { ComplianceGateConfig, FeatureFlagsConfig } from '@/services/compliance';

export interface PlatformLaunchState {
  gates: ComplianceGateConfig;
  flags: FeatureFlagsConfig;
  systemConfig: Record<string, unknown>;
  allGatesPassed: boolean;
  paymentsFrozen: boolean;
  paymentsEnabled: boolean;
  vehicleCheckoutEnabled: boolean;
  bookingsEnabled: boolean;
  launchMode: 'locked' | 'sandbox' | 'restricted_beta' | 'production_enabled';
}

const DEFAULT_CLOSED_GATES: ComplianceGateConfig = {
  company_registered: false,
  marketplace_settlement_provider_approved: false,
  kyc_provider_connected: false,
  legal_tripartite_agreement_signed: false,
  gst_tds_pipeline_ready: false,
  insurance_or_liability_policy_ready: false,
};

const DEFAULT_CLOSED_FLAGS: FeatureFlagsConfig = {
  payments_enabled: false,
  sandbox_enabled: false,
  settlements_enabled: false,
  deposits_enabled: false,
  kyc_enabled: false,
  disputes_enabled: false,
  enable_multi_city: false,
  enable_escrow: false,
  enable_payouts: false,
  enable_advanced_tax: false,
  enable_ledger: false,
  enable_insurance: false,
  enable_delivery: false,
};

function parseBoolConfig(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val.trim().toLowerCase() === 'true';
  if (typeof val === 'number') return val === 1;
  return false;
}

/**
 * Fail-closed platform launch state combining compliance_gates, feature_flags, and system_config.
 */
export async function getPlatformLaunchState(): Promise<PlatformLaunchState> {
  try {
    const supabaseAdmin = getSupabaseAdminClient();

    const [gatesRes, flagsRes, sysRes] = await Promise.all([
      supabaseAdmin.from('compliance_gates').select('*').eq('id', 'GLOBAL_CONFIG').maybeSingle(),
      supabaseAdmin.from('feature_flags').select('*').eq('id', 'GLOBAL_FLAGS').maybeSingle(),
      supabaseAdmin.from('system_config').select('key, value'),
    ]);

    if (gatesRes.error || !gatesRes.data || flagsRes.error || !flagsRes.data || sysRes.error) {
      return {
        gates: { ...DEFAULT_CLOSED_GATES },
        flags: { ...DEFAULT_CLOSED_FLAGS },
        systemConfig: {},
        allGatesPassed: false,
        paymentsFrozen: true,
        paymentsEnabled: false,
        vehicleCheckoutEnabled: false,
        bookingsEnabled: false,
        launchMode: 'locked',
      };
    }

    const gatesData = gatesRes.data;
    const gates: ComplianceGateConfig = {
      company_registered: !!gatesData.company_registered,
      marketplace_settlement_provider_approved: !!gatesData.marketplace_settlement_provider_approved,
      kyc_provider_connected: !!gatesData.kyc_provider_connected,
      legal_tripartite_agreement_signed: !!gatesData.legal_tripartite_agreement_signed,
      gst_tds_pipeline_ready: !!gatesData.gst_tds_pipeline_ready,
      insurance_or_liability_policy_ready: !!gatesData.insurance_or_liability_policy_ready,
    };

    const flagsData = flagsRes.data;
    const flags: FeatureFlagsConfig = {
      payments_enabled: !!flagsData.payments_enabled,
      sandbox_enabled: !!flagsData.sandbox_enabled,
      settlements_enabled: !!flagsData.settlements_enabled,
      deposits_enabled: !!flagsData.deposits_enabled,
      kyc_enabled: !!flagsData.kyc_enabled,
      disputes_enabled: !!flagsData.disputes_enabled,
      enable_multi_city: !!flagsData.enable_multi_city,
      enable_escrow: !!flagsData.enable_escrow,
      enable_payouts: !!flagsData.enable_payouts,
      enable_advanced_tax: !!flagsData.enable_advanced_tax,
      enable_ledger: !!flagsData.enable_ledger,
      enable_insurance: !!flagsData.enable_insurance,
      enable_delivery: !!flagsData.enable_delivery,
    };

    const systemConfig: Record<string, unknown> = {};
    for (const row of sysRes.data ?? []) {
      if (row && typeof row.key === 'string') {
        systemConfig[row.key] = row.value;
      }
    }

    const allGatesPassed = Object.values(gates).every(Boolean);
    const paymentsFrozen = parseBoolConfig(systemConfig.is_payments_frozen);
    const vehicleCheckoutEnabled = parseBoolConfig(systemConfig.vehicle_checkout_enabled);
    const paymentsEnabled = !paymentsFrozen && flags.payments_enabled && allGatesPassed;
    const bookingsEnabled = !paymentsFrozen && (flags.payments_enabled || flags.sandbox_enabled);

    let launchMode: PlatformLaunchState['launchMode'] = 'locked';
    if (!paymentsFrozen) {
      if (allGatesPassed && flags.payments_enabled) {
        launchMode = 'production_enabled';
      } else if (flags.sandbox_enabled) {
        launchMode = 'sandbox';
      } else if (flags.payments_enabled) {
        launchMode = 'restricted_beta';
      }
    }

    return {
      gates,
      flags,
      systemConfig,
      allGatesPassed,
      paymentsFrozen,
      paymentsEnabled,
      vehicleCheckoutEnabled,
      bookingsEnabled,
      launchMode,
    };
  } catch (err) {
    console.error('[launchState] Failed to resolve platform launch state, failing closed:', err);
    return {
      gates: { ...DEFAULT_CLOSED_GATES },
      flags: { ...DEFAULT_CLOSED_FLAGS },
      systemConfig: {},
      allGatesPassed: false,
      paymentsFrozen: true,
      paymentsEnabled: false,
      vehicleCheckoutEnabled: false,
      bookingsEnabled: false,
      launchMode: 'locked',
    };
  }
}
