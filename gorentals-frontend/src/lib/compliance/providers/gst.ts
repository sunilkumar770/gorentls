// src/lib/compliance/providers/gst.ts
// GSTIN Verification Provider Interface and Implementations
// Enforces: 10-second timeout, status and regime extraction, redacted provider snapshot,
// and fails closed to PENDING / MANUAL_REVIEW.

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
 * Redacts sensitive fields, credentials, and full PAN from provider audit snapshots.
 */
export function redactGstSnapshot(data: Record<string, any>): Record<string, any> {
  if (!data || typeof data !== 'object') return {};
  const redacted = { ...data };

  // Remove credentials or secrets
  delete redacted.authorization;
  delete redacted.apiKey;
  delete redacted.api_key;
  delete redacted.secret;
  delete redacted.client_secret;

  // Mask embedded PAN if present in raw payload
  if (typeof redacted.pan === 'string' && redacted.pan.length === 10) {
    redacted.pan = `••••••${redacted.pan.substring(6)}`;
  }
  if (redacted.data && typeof redacted.data === 'object') {
    redacted.data = { ...redacted.data };
    if (typeof redacted.data.pan === 'string' && redacted.data.pan.length === 10) {
      redacted.data.pan = `••••••${redacted.data.pan.substring(6)}`;
    }
  }

  return redacted;
}

/**
 * Sandbox GST verification provider with recorded test fixtures.
 * Enforces strict compliance: Sandbox/manual mode maps verificationStatus to MANUAL_REVIEW or PENDING.
 * NEVER claims 'VERIFIED' in sandbox mode.
 */
export class SandboxGstVerificationProvider implements GstVerificationProvider {
  private readonly providerName: string;

  constructor(providerName = 'SANDBOX_GST') {
    this.providerName = providerName;
  }

  async verifyGstin(
    gstin: string,
    expectedStateCode?: string,
    tradeName?: string
  ): Promise<GstProviderResult> {
    const referenceId = `sbx_gst_${crypto.randomUUID()}`;
    const cleanGst = (gstin || '').trim().toUpperCase();

    // 1. Simulated Timeout Fixture (e.g., test GSTIN with "TIMEOUT" or ending with "000")
    if (cleanGst.includes('TIMEOUT') || cleanGst.endsWith('000')) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'ERROR',
        verificationStatus: 'MANUAL_REVIEW',
        stateCode: expectedStateCode || cleanGst.substring(0, 2) || '36',
        errorMessage: 'Provider request timed out after 10000ms',
        rawResponse: redactGstSnapshot({
          error: 'TIMEOUT_EXCEEDED',
          timeoutMs: 10000,
          mode: 'sandbox_timeout',
        }),
      };
    }

    // 2. Validate structure, format, checksum, and state match
    const validation: GstinValidationResult = validateGstin(cleanGst, expectedStateCode);

    if (!validation.isValid) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        stateCode: validation.stateCode,
        errorMessage: validation.error || 'Invalid GSTIN structure or checksum mismatch',
        rawResponse: redactGstSnapshot({
          success: false,
          error: validation.error,
          mode: 'sandbox_manual',
          validatedAt: new Date().toISOString(),
        }),
      };
    }

    // 3. Simulated Cancelled/Suspended Fixture (e.g. test GSTIN ending with "9999")
    if (cleanGst.endsWith('9999')) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'SUCCESS',
        verificationStatus: 'MANUAL_REVIEW',
        legalBusinessName: tradeName || 'Suspended Business Entity',
        tradeName: tradeName || 'Suspended Trade Name',
        stateCode: validation.stateCode,
        taxRegime: 'REGULAR',
        isActive: false,
        rawResponse: redactGstSnapshot({
          success: true,
          status: 'Cancelled',
          taxRegime: 'REGULAR',
          requiresManualReview: true,
          mode: 'sandbox_cancelled',
        }),
      };
    }

    // 4. Simulated Composition Fixture (e.g. test GSTIN containing COMP or tradeName with Composite)
    const isComposition = cleanGst.includes('COMP') || (tradeName || '').toLowerCase().includes('composite');
    const regime = isComposition ? 'COMPOSITION' : 'REGULAR';

    // 5. Default Sandbox Response (maps to MANUAL_REVIEW as fail-closed rule)
    return {
      provider: this.providerName,
      referenceId,
      status: 'SUCCESS',
      verificationStatus: 'MANUAL_REVIEW',
      legalBusinessName: tradeName || 'Sandbox Verified Business Entity',
      tradeName: tradeName || 'Sandbox Trade Name',
      stateCode: validation.stateCode,
      taxRegime: regime,
      isActive: true,
      rawResponse: redactGstSnapshot({
        success: true,
        referenceId,
        gstin: validation.gstin,
        stateCode: validation.stateCode,
        stateName: validation.stateName,
        pan: validation.pan,
        taxRegime: regime,
        status: 'Active',
        mode: 'sandbox_manual',
        requiresManualReview: true,
        verifiedAt: new Date().toISOString(),
      }),
    };
  }
}

/**
 * Live external GST Provider (e.g. Surepass / Setu / GSTN direct API)
 * Enforces 10-second request timeout via AbortController, status/regime extraction,
 * redacted provider snapshot, and fail-closed error mapping.
 */
export class ExternalGstVerificationProvider implements GstVerificationProvider {
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;

  constructor(
    apiKey: string,
    apiUrl = 'https://api.surepass.io/api/v1/corporate/gstin-verification',
    timeoutMs = 10000
  ) {
    this.apiKey = apiKey;
    this.apiUrl = apiUrl;
    this.timeoutMs = timeoutMs;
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
        rawResponse: redactGstSnapshot({ error: validation.error }),
      };
    }

    // 2. Setup 10-second timeout controller
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ id_number: gstin }),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!response.ok) {
        // Provider HTTP failure -> map to MANUAL_REVIEW
        return {
          provider: 'EXTERNAL_GST',
          referenceId,
          status: 'ERROR',
          verificationStatus: 'MANUAL_REVIEW',
          stateCode: validation.stateCode,
          errorMessage: `Provider returned HTTP ${response.status}`,
          rawResponse: redactGstSnapshot({ httpStatus: response.status }),
        };
      }

      const data = await response.json().catch(() => ({}));
      
      // Extract status: Active vs Cancelled / Suspended
      const rawStatus = (data?.data?.sts || data?.data?.status || '').toUpperCase();
      const isGstActive = rawStatus === 'ACTIVE';

      // Extract tax regime: Regular vs Composition vs Unknown
      const rawRegime = (data?.data?.dty || data?.data?.taxpayer_type || '').toUpperCase();
      let taxRegime: 'REGULAR' | 'COMPOSITION' | 'UNKNOWN' = 'REGULAR';
      if (rawRegime.includes('COMPOSIT')) {
        taxRegime = 'COMPOSITION';
      } else if (!rawRegime) {
        taxRegime = 'UNKNOWN';
      }

      return {
        provider: 'EXTERNAL_GST',
        referenceId: data?.client_id || referenceId,
        status: 'SUCCESS',
        verificationStatus: isGstActive ? 'VERIFIED' : 'MANUAL_REVIEW',
        legalBusinessName: data?.data?.lgnm || tradeName,
        tradeName: data?.data?.tradeNam || tradeName,
        stateCode: validation.stateCode,
        taxRegime,
        isActive: isGstActive,
        rawResponse: redactGstSnapshot(data),
      };
    } catch (err: any) {
      clearTimeout(timer);

      const isTimeout = err?.name === 'AbortError' || String(err).includes('aborted');
      const errorMessage = isTimeout
        ? `Provider request timed out after ${this.timeoutMs}ms`
        : err?.message || 'External GST provider network error';

      // Fail-closed mapping to MANUAL_REVIEW
      return {
        provider: 'EXTERNAL_GST',
        referenceId,
        status: 'ERROR',
        verificationStatus: 'MANUAL_REVIEW',
        stateCode: validation.stateCode,
        errorMessage,
        rawResponse: redactGstSnapshot({
          error: errorMessage,
          isTimeout,
        }),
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
    return new SandboxGstVerificationProvider(process.env.NODE_ENV === 'test' ? 'TEST_SANDBOX_GST' : 'SANDBOX_GST');
  }

  return new ExternalGstVerificationProvider(apiKey);
}
