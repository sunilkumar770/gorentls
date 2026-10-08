// src/lib/compliance/providers/gst.ts
// GSTIN Verification Provider Interface and Implementations
// Enforces: Sandbox/manual mode -> marks verification status MANUAL_REVIEW, NEVER claims 'verified' when manual.

import crypto from 'crypto';
import { validateGstin, type GstinValidationResult } from '../gstin';

export interface GstProviderResult {
  provider: string;
  referenceId: string;
  status: 'SUCCESS' | 'FAILED' | 'ERROR' | 'INCONCLUSIVE';
  verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';
  legalBusinessName?: string;
  tradeName?: string;
  stateCode?: string;
  taxRegime?: 'REGULAR' | 'COMPOSITION' | 'UNKNOWN';
  isActive?: boolean;
  rawResponse: Record<string, any>;
  errorMessage?: string;
}

export interface GstVerificationProvider {
  verifyGstin(gstin: string, expectedStateCode?: string, tradeName?: string): Promise<GstProviderResult>;
}

/**
 * Sandbox / Manual review GST verification provider.
 * Strict compliance rule: Sandbox/manual mode ALWAYS marks verificationStatus as MANUAL_REVIEW.
 * NEVER claims 'VERIFIED' in sandbox or manual mode.
 */
export class SandboxGstVerificationProvider implements GstVerificationProvider {
  private readonly providerName: string;

  constructor(providerName = 'SANDBOX') {
    this.providerName = providerName;
  }

  async verifyGstin(
    gstin: string,
    expectedStateCode?: string,
    tradeName?: string
  ): Promise<GstProviderResult> {
    const referenceId = `sbx_gst_${crypto.randomUUID()}`;

    // 1. Validate structure, format, checksum, and state match
    const validation: GstinValidationResult = validateGstin(gstin, expectedStateCode);

    if (!validation.isValid) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        stateCode: validation.stateCode,
        errorMessage: validation.error || 'Invalid GSTIN structure or checksum mismatch',
        rawResponse: {
          success: false,
          error: validation.error,
          mode: 'sandbox_manual',
          validatedAt: new Date().toISOString(),
        },
      };
    }

    // 2. Synthesize safe sandbox response with MANDATORY 'MANUAL_REVIEW' verification status
    // Rule: NEVER claim 'VERIFIED' when running in sandbox/manual mode.
    return {
      provider: this.providerName,
      referenceId,
      status: 'SUCCESS',
      verificationStatus: 'MANUAL_REVIEW', // Non-negotiable directive
      legalBusinessName: tradeName || 'Sandbox Registered Entity',
      tradeName: tradeName || 'Sandbox Trade Name',
      stateCode: validation.stateCode,
      taxRegime: 'REGULAR',
      isActive: true,
      rawResponse: {
        success: true,
        referenceId,
        gstin: validation.gstin,
        stateCode: validation.stateCode,
        stateName: validation.stateName,
        pan: validation.pan,
        mode: 'sandbox_manual',
        requiresManualReview: true,
        verifiedAt: new Date().toISOString(),
      },
    };
  }
}

/**
 * Live external GST Provider stub (e.g. Surepass / Setu / GSTN direct API)
 * Falls back safely to MANUAL_REVIEW if unconfigured or on network failure.
 */
export class ExternalGstVerificationProvider implements GstVerificationProvider {
  private readonly apiKey: string;
  private readonly apiUrl: string;

  constructor(apiKey: string, apiUrl = 'https://api.surepass.io/api/v1/corporate/gstin-verification') {
    this.apiKey = apiKey;
    this.apiUrl = apiUrl;
  }

  async verifyGstin(
    gstin: string,
    expectedStateCode?: string,
    tradeName?: string
  ): Promise<GstProviderResult> {
    const referenceId = `ext_gst_${crypto.randomUUID()}`;

    // 1. Preliminary format & checksum validation
    const validation = validateGstin(gstin, expectedStateCode);
    if (!validation.isValid) {
      return {
        provider: 'EXTERNAL_GST',
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        errorMessage: validation.error,
        rawResponse: { error: validation.error },
      };
    }

    try {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ id_number: gstin }),
      });

      if (!response.ok) {
        // Provider HTTP failure -> default to MANUAL_REVIEW rather than failing or crashing
        return {
          provider: 'EXTERNAL_GST',
          referenceId,
          status: 'ERROR',
          verificationStatus: 'MANUAL_REVIEW',
          stateCode: validation.stateCode,
          errorMessage: `Provider returned HTTP ${response.status}`,
          rawResponse: { httpStatus: response.status },
        };
      }

      const data = await response.json();
      const isGstActive = data?.data?.sts === 'Active' || data?.data?.status === 'ACTIVE';

      return {
        provider: 'EXTERNAL_GST',
        referenceId: data?.client_id || referenceId,
        status: 'SUCCESS',
        verificationStatus: isGstActive ? 'VERIFIED' : 'MANUAL_REVIEW',
        legalBusinessName: data?.data?.lgnm || tradeName,
        tradeName: data?.data?.tradeNam || tradeName,
        stateCode: validation.stateCode,
        taxRegime: data?.data?.dty === 'Composite' ? 'COMPOSITION' : 'REGULAR',
        isActive: isGstActive,
        rawResponse: data,
      };
    } catch (err: any) {
      // Network/timeout error -> default to MANUAL_REVIEW (never crash)
      return {
        provider: 'EXTERNAL_GST',
        referenceId,
        status: 'ERROR',
        verificationStatus: 'MANUAL_REVIEW',
        stateCode: validation.stateCode,
        errorMessage: err?.message || 'External GST provider network error',
        rawResponse: { error: String(err) },
      };
    }
  }
}

/**
 * Returns configured GST verification provider instance.
 */
export function getGstVerificationProvider(): GstVerificationProvider {
  const apiKey = process.env.GST_VERIFICATION_API_KEY || process.env.SUREPASS_API_KEY;
  const isSandbox =
    process.env.COMPLIANCE_SANDBOX_MODE === 'true' ||
    process.env.NODE_ENV === 'test' ||
    !apiKey;

  if (isSandbox) {
    return new SandboxGstVerificationProvider(process.env.NODE_ENV === 'test' ? 'TEST_SANDBOX' : 'SANDBOX');
  }

  return new ExternalGstVerificationProvider(apiKey);
}
