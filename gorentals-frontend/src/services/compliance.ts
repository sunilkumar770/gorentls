import { getSupabaseAdminClient } from '@/lib/supabase';

export type EnvMode = 'sandbox' | 'restricted_beta' | 'production_locked' | 'production_enabled';

export interface ComplianceGateConfig {
  company_registered: boolean;
  marketplace_settlement_provider_approved: boolean;
  kyc_provider_connected: boolean;
  legal_tripartite_agreement_signed: boolean;
  gst_tds_pipeline_ready: boolean;
  insurance_or_liability_policy_ready: boolean;
}

export interface FeatureFlagsConfig {
  payments_enabled: boolean;
  sandbox_enabled: boolean;
  settlements_enabled: boolean;
  deposits_enabled: boolean;
  kyc_enabled: boolean;
  disputes_enabled: boolean;
  enable_multi_city: boolean;
  enable_escrow: boolean;
  enable_payouts: boolean;
  enable_advanced_tax: boolean;
  enable_ledger: boolean;
  enable_insurance: boolean;
  enable_delivery: boolean;
}

let cachedActiveMode: { mode: EnvMode; timestamp: number } | null = null;

/**
 * Compliance Gate Service
 * Gathers system approvals and feature flags to ensure fail-closed payment state behavior.
 */
export class ComplianceGateService {
  
  /**
   * Fetches active compliance gate configs.
   * If DB fetch fails, returns a default all-false object (fails closed).
   */
  static async getComplianceGates(): Promise<ComplianceGateConfig> {
    try {
      const supabaseAdmin = getSupabaseAdminClient();
      const { data, error } = await supabaseAdmin
        .from('compliance_gates')
        .select('*')
        .eq('id', 'GLOBAL_CONFIG')
        .maybeSingle();

      if (error || !data) {
        console.error('[ComplianceGateService] Failed to fetch gates, falling back to fail-closed configuration:', error);
        return this.getDefaultClosedGates();
      }

      return {
        company_registered: !!data.company_registered,
        marketplace_settlement_provider_approved: !!data.marketplace_settlement_provider_approved,
        kyc_provider_connected: !!data.kyc_provider_connected,
        legal_tripartite_agreement_signed: !!data.legal_tripartite_agreement_signed,
        gst_tds_pipeline_ready: !!data.gst_tds_pipeline_ready,
        insurance_or_liability_policy_ready: !!data.insurance_or_liability_policy_ready,
      };
    } catch (e) {
      console.error('[ComplianceGateService] Exception fetching gates, failing closed:', e);
      return this.getDefaultClosedGates();
    }
  }

  /**
   * Fetches current global feature flags.
   * If DB fetch fails, returns sandbox-only configuration.
   */
  static async getFeatureFlags(): Promise<FeatureFlagsConfig> {
    try {
      const supabaseAdmin = getSupabaseAdminClient();
      const { data, error } = await supabaseAdmin
        .from('feature_flags')
        .select('*')
        .eq('id', 'GLOBAL_FLAGS')
        .maybeSingle();

      if (error || !data) {
        console.error('[ComplianceGateService] Failed to fetch feature flags, using safe fallback:', error);
        return this.getDefaultFallbackFlags();
      }

      return {
        payments_enabled: !!data.payments_enabled,
        sandbox_enabled: !!data.sandbox_enabled,
        settlements_enabled: !!data.settlements_enabled,
        deposits_enabled: !!data.deposits_enabled,
        kyc_enabled: !!data.kyc_enabled,
        disputes_enabled: !!data.disputes_enabled,
        enable_multi_city: !!data.enable_multi_city,
        enable_escrow: !!data.enable_escrow,
        enable_payouts: !!data.enable_payouts,
        enable_advanced_tax: !!data.enable_advanced_tax,
        enable_ledger: !!data.enable_ledger,
        enable_insurance: !!data.enable_insurance,
        enable_delivery: !!data.enable_delivery,
      };
    } catch (e) {
      console.error('[ComplianceGateService] Exception fetching flags, using safe fallback:', e);
      return this.getDefaultFallbackFlags();
    }
  }

  static clearActiveModeCache() {
    cachedActiveMode = null;
  }

  /**
   * Resolves the environment mode based on DB gates, flags, and node env.
   * Cached in memory for 60 seconds to prevent blocking database round-trips on every page request.
   */
  static async getActiveMode(): Promise<EnvMode> {
    if (cachedActiveMode && Date.now() - cachedActiveMode.timestamp < 60_000) {
      return cachedActiveMode.mode;
    }

    const gates = await this.getComplianceGates();
    const flags = await this.getFeatureFlags();
    const isNodeProd = process.env.NODE_ENV === 'production';

    // 1. Evaluate compliance rule engine
    const canFinalizeProductionPayment = 
      gates.company_registered &&
      gates.marketplace_settlement_provider_approved &&
      gates.kyc_provider_connected &&
      gates.legal_tripartite_agreement_signed &&
      gates.gst_tds_pipeline_ready &&
      gates.insurance_or_liability_policy_ready;

    let resolvedMode: EnvMode = 'sandbox';

    // 2. Resolve Environment Mode
    const isKillSwitchActive = process.env.PAYMENTS_KILL_SWITCH === 'true';
    const launchMode = process.env.LAUNCH_MODE || 'ENQUIRY_ONLY';
    const isOnlineLaunchMode = launchMode === 'ONLINE_CHECKOUT' || launchMode === 'TRANSACTIONAL';

    if (isNodeProd) {
      if (!canFinalizeProductionPayment || isKillSwitchActive) {
        resolvedMode = 'production_locked';
      } else if (
        flags.payments_enabled &&
        !flags.sandbox_enabled &&
        flags.settlements_enabled &&
        flags.kyc_enabled &&
        flags.enable_ledger &&
        isOnlineLaunchMode
      ) {
        resolvedMode = 'production_enabled';
      } else {
        resolvedMode = 'restricted_beta';
      }
    }

    cachedActiveMode = { mode: resolvedMode, timestamp: Date.now() };
    return resolvedMode;
  }

  /**
   * Core rule engine: Fail-Closed checker for production routes.
   */
  static async verifyProductionReady(): Promise<boolean> {
    const mode = await this.getActiveMode();
    return mode === 'production_enabled';
  }

  private static getDefaultClosedGates(): ComplianceGateConfig {
    return {
      company_registered: false,
      marketplace_settlement_provider_approved: false,
      kyc_provider_connected: false,
      legal_tripartite_agreement_signed: false,
      gst_tds_pipeline_ready: false,
      insurance_or_liability_policy_ready: false,
    };
  }

  private static getDefaultFallbackFlags(): FeatureFlagsConfig {
    return {
      payments_enabled: false,
      sandbox_enabled: true,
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
  }
}
