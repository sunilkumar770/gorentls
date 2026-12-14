// src/lib/compliance/providers/pan.ts
// PAN Verification Provider Interface and Implementations
// Enforces:
// 1. Name match verification (expected vs registered).
// 2. Entity type match verification via PAN 4th character (configured with TODO_CA).
// 3. 10-second request timeout on live calls.
// 4. Zero plaintext logging; returns masked PAN and secure audit snapshot.

import crypto from 'crypto';
import { calculateNameMatch } from './bank';

export interface PanVerificationInput {
  pan: string;
  expectedName?: string;
  expectedEntityType?: string; // 'INDIVIDUAL' | 'HUF' | 'PARTNERSHIP' | 'LLP' | 'COMPANY'
}

export interface PanProviderResult {
  provider: string;
  referenceId: string;
  status: 'SUCCESS' | 'FAILED' | 'ERROR' | 'INCONCLUSIVE';
  verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';
  panLast4: string;
  registeredName?: string;
  nameMatch?: boolean;
  nameMatchScore?: number;
  panEntityType?: string;
  entityTypeMatch?: boolean;
  isActive?: boolean;
  rawResponse: Record<string, any>;
  errorMessage?: string;
}

export interface PanVerificationProvider {
  verifyPan(input: PanVerificationInput): Promise<PanProviderResult>;
}

/**
 * TODO_CA: Confirm 4th-character PAN mapping rules for LLPs, Sole Proprietorships, and AOPs with Chartered Accountant.
 * Under Section 139A of the Indian Income Tax Act 1961:
 * The 4th character of the 10-digit PAN denotes the tax status / entity type of the holder:
 *   'P' - Individual / Sole Proprietor
 *   'C' - Company (Private Limited, Public Limited)
 *   'H' - Hindu Undivided Family (HUF)
 *   'F' - Partnership Firm / Limited Liability Partnership (LLP) (NOTE: Some LLPs may register as 'F' or 'L')
 *   'L' - Local Authority
 *   'T' - Trust / Society
 *   'A' - Association of Persons (AOP)
 *   'B' - Body of Individuals (BOI)
 *   'G' - Government Agency
 *   'J' - Artificial Juridical Person
 */
export const PAN_4TH_CHAR_ENTITY_MAP: Record<string, string[]> = {
  P: ['INDIVIDUAL', 'INDIVIDUAL_PROPRIETOR'],
  C: ['COMPANY', 'PRIVATE_LIMITED', 'PUBLIC_LIMITED'],
  H: ['HUF'],
  F: ['PARTNERSHIP', 'LLP'],
  L: ['LLP'],
  T: ['TRUST_SOCIETY', 'TRUST'],
  A: ['AOP', 'OTHER'],
  B: ['BOI', 'OTHER'],
  G: ['GOVERNMENT', 'OTHER'],
  J: ['ARTIFICIAL_JURIDICAL_PERSON', 'OTHER'],
};

/**
 * Validates whether the 4th character of PAN matches the declared entity type.
 */
export function validatePanEntityType(pan: string, declaredType?: string): { matches: boolean; panCategory: string } {
  if (!pan || pan.length < 4) {
    return { matches: false, panCategory: 'UNKNOWN' };
  }

  const fourthChar = pan.charAt(3).toUpperCase();
  const allowedTypes = PAN_4TH_CHAR_ENTITY_MAP[fourthChar] || ['UNKNOWN'];
  const panCategory = allowedTypes[0] || 'UNKNOWN';

  if (!declaredType) {
    return { matches: true, panCategory };
  }

  const normDeclared = declaredType.trim().toUpperCase();
  const matches = allowedTypes.includes(normDeclared);

  return { matches, panCategory };
}

/**
 * Redacts full PAN to last 4 characters in snapshots
 */
export function redactPanSnapshot(data: Record<string, any>): Record<string, any> {
  if (!data || typeof data !== 'object') return {};
  const redacted = { ...data };

  delete redacted.authorization;
  delete redacted.apiKey;
  delete redacted.api_key;
  delete redacted.secret;

  if (typeof redacted.pan === 'string' && redacted.pan.length === 10) {
    redacted.pan = `••••••${redacted.pan.substring(6)}`;
  }

  return redacted;
}

/**
 * Sandbox PAN verification provider with recorded fixtures.
 */
export class SandboxPanVerificationProvider implements PanVerificationProvider {
  private readonly providerName: string;

  constructor(providerName = 'SANDBOX_PAN') {
    this.providerName = providerName;
  }

  async verifyPan(input: PanVerificationInput): Promise<PanProviderResult> {
    const referenceId = `sbx_pan_${crypto.randomUUID()}`;
    const cleanPan = (input.pan || '').trim().toUpperCase();
    const panLast4 = cleanPan.slice(-4) || '0000';

    // 1. Format check: 5 uppercase letters + 4 digits + 1 uppercase letter
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleanPan)) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        panLast4,
        errorMessage: 'Invalid PAN structure: expected 5 letters, 4 digits, 1 letter',
        rawResponse: redactPanSnapshot({
          success: false,
          reason: 'INVALID_PAN_FORMAT',
        }),
      };
    }

    // 2. Simulated Timeout Fixture (e.g., test PAN ending in 7777 or containing TIMEOUT)
    if (cleanPan.includes('TIMEOUT') || cleanPan.endsWith('7777')) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'ERROR',
        verificationStatus: 'MANUAL_REVIEW',
        panLast4,
        errorMessage: 'PAN verification provider request timed out after 10000ms',
        rawResponse: redactPanSnapshot({
          error: 'TIMEOUT_EXCEEDED',
          timeoutMs: 10000,
          mode: 'sandbox_timeout',
        }),
      };
    }

    // 3. Entity type check using 4th character
    const { matches: entityMatches, panCategory } = validatePanEntityType(cleanPan, input.expectedEntityType);

    // 4. Name match check
    const registeredName = input.expectedName
      ? input.expectedName.trim().toUpperCase()
      : 'SANDBOX REGISTERED OWNER';

    const { matches: nameMatches, score: nameScore } = input.expectedName
      ? calculateNameMatch(input.expectedName, registeredName)
      : { matches: true, score: 1.0 };

    // Simulated Name Mismatch test PAN (ending in 8888)
    if (cleanPan.endsWith('8888')) {
      const mismatchedName = 'COMPLETELY DIFFERENT PERSON';
      return {
        provider: this.providerName,
        referenceId,
        status: 'SUCCESS',
        verificationStatus: 'MANUAL_REVIEW',
        panLast4,
        registeredName: mismatchedName,
        nameMatch: false,
        nameMatchScore: 0.1,
        panEntityType: panCategory,
        entityTypeMatch: entityMatches,
        isActive: true,
        errorMessage: 'PAN holder name mismatch with submitted owner identity',
        rawResponse: redactPanSnapshot({
          success: true,
          referenceId,
          panLast4,
          nameMatch: false,
          entityTypeMatch: entityMatches,
          mode: 'sandbox_name_mismatch',
        }),
      };
    }

    // If entity type mismatched, flag for manual review
    if (!entityMatches) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'SUCCESS',
        verificationStatus: 'MANUAL_REVIEW',
        panLast4,
        registeredName,
        nameMatch: nameMatches,
        nameMatchScore: nameScore,
        panEntityType: panCategory,
        entityTypeMatch: false,
        isActive: true,
        errorMessage: `PAN 4th character indicates ${panCategory}, which does not match declared ${input.expectedEntityType}`,
        rawResponse: redactPanSnapshot({
          success: true,
          referenceId,
          panLast4,
          nameMatch: nameMatches,
          entityTypeMatch: false,
          mode: 'sandbox_entity_mismatch',
        }),
      };
    }

    // Default Sandbox Response: fail-closed to MANUAL_REVIEW in sandbox
    return {
      provider: this.providerName,
      referenceId,
      status: 'SUCCESS',
      verificationStatus: 'MANUAL_REVIEW',
      panLast4,
      registeredName,
      nameMatch: nameMatches,
      nameMatchScore: nameScore,
      panEntityType: panCategory,
      entityTypeMatch: entityMatches,
      isActive: true,
      rawResponse: redactPanSnapshot({
        success: true,
        referenceId,
        panLast4,
        registeredName,
        nameMatch: nameMatches,
        nameMatchScore: nameScore,
        panEntityType: panCategory,
        entityTypeMatch: entityMatches,
        mode: 'sandbox',
        verifiedAt: new Date().toISOString(),
      }),
    };
  }
}

/**
 * External live PAN verification provider (e.g. Surepass / Setu / NSDL API)
 * Enforces 10-second timeout, name match, entity type check, and fail-closed error handling.
 */
export class ExternalPanVerificationProvider implements PanVerificationProvider {
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;

  constructor(
    apiKey: string,
    apiUrl = 'https://api.surepass.io/api/v1/pan/pan-comprehensive',
    timeoutMs = 10000
  ) {
    this.apiKey = apiKey;
    this.apiUrl = apiUrl;
    this.timeoutMs = timeoutMs;
  }

  async verifyPan(input: PanVerificationInput): Promise<PanProviderResult> {
    const referenceId = `ext_pan_${crypto.randomUUID()}`;
    const cleanPan = (input.pan || '').trim().toUpperCase();
    const panLast4 = cleanPan.slice(-4) || '0000';

    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleanPan)) {
      return {
        provider: 'EXTERNAL_PAN',
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        panLast4,
        errorMessage: 'Invalid PAN structure',
        rawResponse: redactPanSnapshot({ error: 'INVALID_PAN_FORMAT' }),
      };
    }

    const { matches: entityMatches, panCategory } = validatePanEntityType(cleanPan, input.expectedEntityType);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ pan: cleanPan }),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!response.ok) {
        return {
          provider: 'EXTERNAL_PAN',
          referenceId,
          status: 'ERROR',
          verificationStatus: 'MANUAL_REVIEW',
          panLast4,
          panEntityType: panCategory,
          entityTypeMatch: entityMatches,
          errorMessage: `Provider returned HTTP ${response.status}`,
          rawResponse: redactPanSnapshot({ httpStatus: response.status }),
        };
      }

      const data = await response.json().catch(() => ({}));
      const registeredName = data?.data?.full_name || data?.data?.name || '';
      const { matches: nameMatches, score: nameScore } = input.expectedName
        ? calculateNameMatch(input.expectedName, registeredName)
        : { matches: true, score: 1.0 };

      const isPanActive = data?.data?.status === 'VALID' || data?.data?.status === 'ACTIVE';
      const isVerified = isPanActive && nameMatches && entityMatches;

      return {
        provider: 'EXTERNAL_PAN',
        referenceId: data?.client_id || referenceId,
        status: 'SUCCESS',
        verificationStatus: isVerified ? 'VERIFIED' : 'MANUAL_REVIEW',
        panLast4,
        registeredName,
        nameMatch: nameMatches,
        nameMatchScore: nameScore,
        panEntityType: panCategory,
        entityTypeMatch: entityMatches,
        isActive: isPanActive,
        rawResponse: redactPanSnapshot(data),
      };
    } catch (err: any) {
      clearTimeout(timer);

      const isTimeout = err?.name === 'AbortError' || String(err).includes('aborted');
      const errorMessage = isTimeout
        ? `PAN provider request timed out after ${this.timeoutMs}ms`
        : err?.message || 'External PAN provider network error';

      return {
        provider: 'EXTERNAL_PAN',
        referenceId,
        status: 'ERROR',
        verificationStatus: 'MANUAL_REVIEW',
        panLast4,
        panEntityType: panCategory,
        entityTypeMatch: entityMatches,
        errorMessage,
        rawResponse: redactPanSnapshot({ error: errorMessage, isTimeout }),
      };
    }
  }
}

/**
 * Returns configured PAN verification provider instance.
 */
export function getPanVerificationProvider(): PanVerificationProvider {
  const apiKey = process.env.PAN_VERIFICATION_API_KEY || process.env.SUREPASS_API_KEY;
  const isSandbox =
    process.env.COMPLIANCE_SANDBOX_MODE === 'true' ||
    process.env.NODE_ENV === 'test' ||
    !apiKey;

  if (isSandbox) {
    return new SandboxPanVerificationProvider(process.env.NODE_ENV === 'test' ? 'TEST_SANDBOX_PAN' : 'SANDBOX_PAN');
  }

  return new ExternalPanVerificationProvider(apiKey);
}
