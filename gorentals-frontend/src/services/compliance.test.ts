import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ComplianceGateService } from './compliance';

// Mock Supabase admin client instantiation
vi.mock('@supabase/supabase-js', () => {
  return {
    createClient: () => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              // Return controlled test configurations depending on global mock state
              return { data: globalMockConfig, error: null };
            }
          })
        })
      })
    })
  };
});

let globalMockConfig: any = null;

describe('ComplianceGateService Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalMockConfig = null;
    ComplianceGateService.clearActiveModeCache();
    (process.env as any).NODE_ENV = 'development';
  });

  it('should fall back to fail-closed configuration if DB fetch fails or is null', async () => {
    globalMockConfig = null; // simulate database error/missing config
    const gates = await ComplianceGateService.getComplianceGates();
    
    expect(gates.company_registered).toBe(false);
    expect(gates.marketplace_settlement_provider_approved).toBe(false);
    expect(gates.kyc_provider_connected).toBe(false);
    expect(gates.legal_tripartite_agreement_signed).toBe(false);
    expect(gates.gst_tds_pipeline_ready).toBe(false);
    expect(gates.insurance_or_liability_policy_ready).toBe(false);
  });

  it('should resolve to sandbox mode in local development', async () => {
    (process.env as any).NODE_ENV = 'development';
    const mode = await ComplianceGateService.getActiveMode();
    expect(mode).toBe('sandbox');
  });

  it('should fail closed in production if any gate is false', async () => {
    (process.env as any).NODE_ENV = 'production';
    // One gate is false
    globalMockConfig = {
      company_registered: true,
      marketplace_settlement_provider_approved: false, // failed gate
      kyc_provider_connected: true,
      legal_tripartite_agreement_signed: true,
      gst_tds_pipeline_ready: true,
      insurance_or_liability_policy_ready: true,
    };

    const mode = await ComplianceGateService.getActiveMode();
    expect(mode).toBe('production_locked');
    
    const isReady = await ComplianceGateService.verifyProductionReady();
    expect(isReady).toBe(false); // Fail closed
  });

  it('should return true for verifyProductionReady if all gates are true and payments enabled', async () => {
    (process.env as any).NODE_ENV = 'production';
    vi.stubEnv('LAUNCH_MODE', 'ONLINE_CHECKOUT');
    
    // Stub global mock to return true for gates and configure active mode
    globalMockConfig = {
      company_registered: true,
      marketplace_settlement_provider_approved: true,
      kyc_provider_connected: true,
      legal_tripartite_agreement_signed: true,
      gst_tds_pipeline_ready: true,
      insurance_or_liability_policy_ready: true,
      payments_enabled: true,
      sandbox_enabled: false
    };

    // Override fetch implementations to simulate globally open compliance gates
    vi.spyOn(ComplianceGateService, 'getComplianceGates').mockResolvedValue({
      company_registered: true,
      marketplace_settlement_provider_approved: true,
      kyc_provider_connected: true,
      legal_tripartite_agreement_signed: true,
      gst_tds_pipeline_ready: true,
      insurance_or_liability_policy_ready: true,
    });

    vi.spyOn(ComplianceGateService, 'getFeatureFlags').mockResolvedValue({
      payments_enabled: true,
      sandbox_enabled: false,
      settlements_enabled: true,
      deposits_enabled: true,
      kyc_enabled: true,
      disputes_enabled: true,
      enable_multi_city: false,
      enable_escrow: false,
      enable_payouts: false,
      enable_advanced_tax: false,
      enable_ledger: true,
      enable_insurance: false,
      enable_delivery: false,
    });

    const mode = await ComplianceGateService.getActiveMode();
    expect(mode).toBe('production_enabled');
    
    const isReady = await ComplianceGateService.verifyProductionReady();
    expect(isReady).toBe(true);
  });
});
