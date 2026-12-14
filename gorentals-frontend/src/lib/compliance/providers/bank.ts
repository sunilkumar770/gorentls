// src/lib/compliance/providers/bank.ts
// Bank Account Verification Provider Interface and Implementations
// Enforces:
// 1. Penny-drop via provider validation API.
// 2. Account holder name matching (fuzzy / token-based).
// 3. Storing only masked number and gateway account ID (unless documented need requires ciphertext).
// 4. Fail-closed: No mock path returns VERIFIED; defaults to PENNY_DROP_PENDING / MANUAL_REVIEW.

import crypto from 'crypto';
import { encryptSensitiveField } from '../crypto';
import type { EncryptedFieldResult } from '../types';

export interface BankVerificationInput {
  accountNumber: string;
  ifsc: string;
  accountHolderName: string;
  bankName?: string;
}

export interface BankProviderResult {
  provider: string;
  referenceId: string;
  gatewayAccountId?: string;
  status: 'SUCCESS' | 'FAILED' | 'ERROR' | 'INCONCLUSIVE';
  verificationStatus: 'UNVERIFIED' | 'PENNY_DROP_PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED' | 'MANUAL_REVIEW';
  accountHolderNameMatch?: boolean;
  nameMatchScore?: number; // 0.0 to 1.0
  registeredName?: string;
  bankAccountNumberMasked: string;
  /**
   * Encrypted ciphertext is populated for secure reversible vaulting in DB
   */
  encryptedAccount: EncryptedFieldResult;
  rawResponse: Record<string, any>;
  errorMessage?: string;
}

export interface BankVerificationProvider {
  verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult>;
}

/**
 * Calculates token-based name similarity score between 0.0 and 1.0
 */
export function calculateNameMatch(expected: string, registered: string): { matches: boolean; score: number } {
  if (!expected || !registered) return { matches: false, score: 0 };

  const normExpected = expected.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const normRegistered = registered.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();

  if (normExpected === normRegistered) {
    return { matches: true, score: 1.0 };
  }

  const expectedTokens = new Set(normExpected.split(/\s+/).filter(Boolean));
  const registeredTokens = new Set(normRegistered.split(/\s+/).filter(Boolean));

  if (expectedTokens.size === 0 || registeredTokens.size === 0) {
    return { matches: false, score: 0 };
  }

  let intersectionCount = 0;
  for (const t of expectedTokens) {
    if (registeredTokens.has(t)) {
      intersectionCount++;
    }
  }

  const tokenOverlap = (2 * intersectionCount) / (expectedTokens.size + registeredTokens.size);
  const matches = tokenOverlap >= 0.6 || normRegistered.includes(normExpected) || normExpected.includes(normRegistered);

  return { matches, score: Math.round(tokenOverlap * 100) / 100 };
}

/**
 * Redacts raw account numbers from response snapshots
 */
export function redactBankSnapshot(data: Record<string, any>): Record<string, any> {
  if (!data || typeof data !== 'object') return {};
  const redacted = { ...data };

  delete redacted.account_number;
  delete redacted.accountNumber;
  delete redacted.authorization;
  delete redacted.apiSecret;

  if (redacted.fund_account?.bank_account?.account_number) {
    const acc = String(redacted.fund_account.bank_account.account_number);
    redacted.fund_account.bank_account.account_number = `••••${acc.slice(-4)}`;
  }

  return redacted;
}

/**
 * Sandbox Bank verification provider with recorded test fixtures.
 * Default behavior: returns PENNY_DROP_PENDING — never claims VERIFIED without live provider confirmation.
 */
export class SandboxBankVerificationProvider implements BankVerificationProvider {
  private readonly providerName: string;

  constructor(providerName = 'SANDBOX_BANK') {
    this.providerName = providerName;
  }

  async verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult> {
    const referenceId = `sbx_bank_${crypto.randomUUID()}`;
    const gatewayAccountId = `fa_sbx_${crypto.randomUUID().substring(0, 14)}`;

    const cleanIfsc = (input.ifsc || '').trim().toUpperCase();
    const cleanAcc = (input.accountNumber || '').trim();
    const last4 = cleanAcc.slice(-4) || '0000';
    const masked = `••••${last4}`;

    // Documented need: encrypt sensitive field for vaulting in DB
    const encryptedAccount = encryptSensitiveField(cleanAcc);

    // 1. Validate IFSC format
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      return {
        provider: this.providerName,
        referenceId,
        gatewayAccountId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        bankAccountNumberMasked: masked,
        encryptedAccount,
        errorMessage: 'Invalid IFSC code pattern',
        rawResponse: redactBankSnapshot({
          success: false,
          reason: 'INVALID_IFSC',
          ifsc: cleanIfsc,
        }),
      };
    }

    // 2. Validate account number length
    if (cleanAcc.length < 9 || cleanAcc.length > 18 || !/^\d+$/.test(cleanAcc)) {
      return {
        provider: this.providerName,
        referenceId,
        gatewayAccountId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        bankAccountNumberMasked: masked,
        encryptedAccount,
        errorMessage: 'Invalid bank account number format',
        rawResponse: redactBankSnapshot({
          success: false,
          reason: 'INVALID_ACCOUNT_FORMAT',
        }),
      };
    }

    // 3. Simulated Upstream Timeout / Provider Error (ends with 7777)
    if (cleanAcc.endsWith('7777')) {
      return {
        provider: this.providerName,
        referenceId,
        gatewayAccountId,
        status: 'ERROR',
        verificationStatus: 'PENNY_DROP_PENDING',
        accountHolderNameMatch: false,
        bankAccountNumberMasked: masked,
        encryptedAccount,
        errorMessage: 'Simulated upstream bank provider timeout after 10000ms',
        rawResponse: redactBankSnapshot({
          error: 'TIMEOUT_EXCEEDED',
          timeoutMs: 10000,
          mode: 'sandbox_timeout',
          requiresManualReview: true,
        }),
      };
    }

    // 4. Simulated Name Mismatch (ends with 8888)
    if (cleanAcc.endsWith('8888')) {
      const registeredName = 'COMPLETELY UNRELATED NAME ON BANK RECORD';
      const { score } = calculateNameMatch(input.accountHolderName, registeredName);
      return {
        provider: this.providerName,
        referenceId,
        gatewayAccountId,
        status: 'SUCCESS',
        verificationStatus: 'PENNY_DROP_PENDING',
        accountHolderNameMatch: false,
        nameMatchScore: score,
        registeredName,
        bankAccountNumberMasked: masked,
        encryptedAccount,
        errorMessage: 'Account holder name mismatch on bank record',
        rawResponse: redactBankSnapshot({
          success: true,
          referenceId,
          gatewayAccountId,
          accountHolderName: input.accountHolderName,
          registeredName,
          nameMatch: false,
          requiresManualReview: true,
          mode: 'sandbox_name_mismatch',
        }),
      };
    }

    // 5. Simulated Verification Failure (ends with 9999)
    if (cleanAcc.endsWith('9999')) {
      return {
        provider: this.providerName,
        referenceId,
        gatewayAccountId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        bankAccountNumberMasked: masked,
        encryptedAccount,
        errorMessage: 'Simulated bank account verification failure for test account',
        rawResponse: redactBankSnapshot({
          success: false,
          reason: 'ACCOUNT_INVALID',
        }),
      };
    }

    // 6. Default Penny Drop Initiation: Returns PENNY_DROP_PENDING
    // In sandbox initiation, name match is pending confirmation from credit callback
    const registeredName = input.accountHolderName.trim().toUpperCase();
    const { score } = calculateNameMatch(input.accountHolderName, registeredName);

    return {
      provider: this.providerName,
      referenceId,
      gatewayAccountId,
      status: 'SUCCESS',
      verificationStatus: 'PENNY_DROP_PENDING',
      accountHolderNameMatch: false, // Default false until penny drop confirms
      nameMatchScore: score,
      registeredName,
      bankAccountNumberMasked: masked,
      encryptedAccount,
      rawResponse: redactBankSnapshot({
        success: true,
        referenceId,
        gatewayAccountId,
        accountHolderName: input.accountHolderName,
        ifsc: cleanIfsc,
        mode: 'sandbox',
        verifiedAt: null,
        note: 'Penny drop initiated; pending provider credit confirmation',
      }),
    };
  }
}

/**
 * External Razorpay / Setu Bank Verification Provider
 * Executes live penny drop validation with 10s timeout, holder-name match, and masked storage.
 */
export class ExternalBankVerificationProvider implements BankVerificationProvider {
  private readonly apiKey: string;
  private readonly apiSecret?: string;
  private readonly timeoutMs: number;

  constructor(apiKey: string, apiSecret?: string, timeoutMs = 10000) {
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.timeoutMs = timeoutMs;
  }

  async verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult> {
    const referenceId = `ext_bank_${crypto.randomUUID()}`;
    const cleanAcc = (input.accountNumber || '').trim();
    const last4 = cleanAcc.slice(-4) || '0000';
    const masked = `••••${last4}`;
    const encryptedAccount = encryptSensitiveField(cleanAcc);

    try {
      if (!this.apiKey || !this.apiSecret) {
        // Without live provider credentials, safely return PENNY_DROP_PENDING
        return {
          provider: 'EXTERNAL_BANK',
          referenceId,
          gatewayAccountId: `fa_unconf_${referenceId.substring(9, 20)}`,
          status: 'SUCCESS',
          verificationStatus: 'PENNY_DROP_PENDING',
          accountHolderNameMatch: false,
          registeredName: input.accountHolderName.trim().toUpperCase(),
          bankAccountNumberMasked: masked,
          encryptedAccount,
          rawResponse: redactBankSnapshot({
            referenceId,
            mode: 'external_unconfigured',
            status: 'PENNY_DROP_PENDING',
          }),
        };
      }

      // Execute live Razorpay Fund Account Validation / Penny Drop API with timeout
      const authHeader = 'Basic ' + Buffer.from(`${this.apiKey}:${this.apiSecret}`).toString('base64');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      const res = await fetch('https://api.razorpay.com/v1/fund_accounts/validations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': authHeader,
        },
        body: JSON.stringify({
          account_number: input.accountNumber,
          fund_account: {
            account_type: 'bank_account',
            bank_account: {
              name: input.accountHolderName,
              ifsc: input.ifsc.trim().toUpperCase(),
              account_number: cleanAcc,
            },
          },
          amount: 100, // 100 paise = 1 INR penny drop
          currency: 'INR',
          notes: {
            reference_id: referenceId,
          },
        }),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!res.ok) {
        const errorBody = await res.json().catch(() => ({}));
        return {
          provider: 'EXTERNAL_BANK',
          referenceId,
          status: 'ERROR',
          verificationStatus: 'MANUAL_REVIEW',
          bankAccountNumberMasked: masked,
          encryptedAccount,
          errorMessage: errorBody?.error?.description || 'Bank verification provider rejected validation request',
          rawResponse: redactBankSnapshot(errorBody),
        };
      }

      const data = await res.json().catch(() => ({}));
      const registeredName = data.results?.registered_name || '';
      const { matches, score } = calculateNameMatch(input.accountHolderName, registeredName);
      const isAccountActive = data.results?.account_status === 'active';
      const isVerified = data.status === 'completed' && isAccountActive && matches;

      return {
        provider: 'EXTERNAL_BANK',
        referenceId: data.id || referenceId,
        gatewayAccountId: data.fund_account_id || data.id,
        status: 'SUCCESS',
        verificationStatus: isVerified ? 'VERIFIED' : (matches ? 'PENNY_DROP_PENDING' : 'MANUAL_REVIEW'),
        accountHolderNameMatch: matches,
        nameMatchScore: score,
        registeredName: registeredName || input.accountHolderName.trim().toUpperCase(),
        bankAccountNumberMasked: masked,
        encryptedAccount,
        rawResponse: redactBankSnapshot({
          id: data.id,
          fund_account_id: data.fund_account_id,
          status: data.status,
          nameMatch: matches,
          nameMatchScore: score,
          verifiedAt: isVerified ? new Date().toISOString() : null,
        }),
      };
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError' || String(err).includes('aborted');
      const errorMessage = isTimeout
        ? `Bank verification provider timed out after ${this.timeoutMs}ms`
        : err?.message || 'External bank verification service error';

      return {
        provider: 'EXTERNAL_BANK',
        referenceId,
        status: 'ERROR',
        verificationStatus: 'MANUAL_REVIEW',
        bankAccountNumberMasked: masked,
        encryptedAccount,
        errorMessage,
        rawResponse: redactBankSnapshot({ error: errorMessage, isTimeout }),
      };
    }
  }
}

/**
 * Returns configured Bank verification provider instance.
 */
export function getBankVerificationProvider(): BankVerificationProvider {
  const apiKey = process.env.BANK_VERIFICATION_API_KEY || process.env.RAZORPAY_KEY_ID;
  const isSandbox =
    process.env.COMPLIANCE_SANDBOX_MODE === 'true' ||
    process.env.NODE_ENV === 'test' ||
    !apiKey;

  if (isSandbox) {
    return new SandboxBankVerificationProvider(process.env.NODE_ENV === 'test' ? 'TEST_SANDBOX_BANK' : 'SANDBOX_BANK');
  }

  return new ExternalBankVerificationProvider(apiKey, process.env.RAZORPAY_KEY_SECRET);
}
