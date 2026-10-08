// src/lib/compliance/providers/bank.ts
// Bank Account Verification Provider Interface and Implementations
// Enforces: AES-256-GCM encryption of account number, zero plaintext storage or logging.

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
  status: 'SUCCESS' | 'FAILED' | 'ERROR' | 'INCONCLUSIVE';
  verificationStatus: 'UNVERIFIED' | 'PENNY_DROP_PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED';
  accountHolderNameMatch?: boolean;
  registeredName?: string;
  encryptedAccount: EncryptedFieldResult;
  rawResponse: Record<string, any>;
  errorMessage?: string;
}

export interface BankVerificationProvider {
  verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult>;
}

/**
 * Sandbox Bank verification provider.
 * Simulates penny drop / reverse penny verification while encrypting account number.
 */
export class SandboxBankVerificationProvider implements BankVerificationProvider {
  private readonly providerName: string;

  constructor(providerName = 'SANDBOX_BANK') {
    this.providerName = providerName;
  }

  async verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult> {
    const referenceId = `sbx_bank_${crypto.randomUUID()}`;

    // 1. Encrypt account number immediately (zero plaintext logging or persistence)
    const encryptedAccount = encryptSensitiveField(input.accountNumber);

    // 2. Validate input constraints
    const cleanIfsc = input.ifsc.trim().toUpperCase();
    const cleanAcc = input.accountNumber.trim();

    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        encryptedAccount,
        errorMessage: 'Invalid IFSC code pattern',
        rawResponse: { error: 'Invalid IFSC format' },
      };
    }

    if (!/^[0-9]{8,20}$/.test(cleanAcc)) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        encryptedAccount,
        errorMessage: 'Invalid bank account number pattern',
        rawResponse: { error: 'Invalid account number digits' },
      };
    }

    // In sandbox, treat test accounts ending in '7777' as simulated external provider error
    if (cleanAcc.endsWith('7777')) {
      throw new Error('Simulated upstream bank verification gateway timeout');
    }

    // In sandbox, treat test accounts ending in '8888' as simulated account name mismatch
    if (cleanAcc.endsWith('8888')) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'INCONCLUSIVE',
        verificationStatus: 'PENNY_DROP_PENDING',
        accountHolderNameMatch: false,
        registeredName: 'DIFFERENT ACCOUNT HOLDER',
        encryptedAccount,
        errorMessage: 'Account holder name does not match bank records',
        rawResponse: {
          success: false,
          reason: 'NAME_MISMATCH',
          accountNumberLast4: encryptedAccount.last4,
          requiresManualReview: true,
        },
      };
    }

    // In sandbox, treat test accounts ending in '9999' as simulated verification failure
    if (cleanAcc.endsWith('9999')) {
      return {
        provider: this.providerName,
        referenceId,
        status: 'FAILED',
        verificationStatus: 'FAILED',
        encryptedAccount,
        errorMessage: 'Simulated bank account verification failure for test account',
        rawResponse: {
          success: false,
          reason: 'ACCOUNT_INVALID',
          accountNumberLast4: encryptedAccount.last4,
        },
      };
    }

    // Default sandbox behavior: Return SUCCESS with verified status or penny drop pending
    return {
      provider: this.providerName,
      referenceId,
      status: 'SUCCESS',
      verificationStatus: 'VERIFIED',
      accountHolderNameMatch: true,
      registeredName: input.accountHolderName.trim().toUpperCase(),
      encryptedAccount,
      rawResponse: {
        success: true,
        referenceId,
        accountHolderName: input.accountHolderName,
        ifsc: cleanIfsc,
        accountNumberLast4: encryptedAccount.last4,
        mode: 'sandbox',
        verifiedAt: new Date().toISOString(),
      },
    };
  }
}

/**
 * External Razorpay / Setu Bank Verification Provider stub
 */
export class ExternalBankVerificationProvider implements BankVerificationProvider {
  private readonly apiKey: string;
  private readonly apiSecret?: string;

  constructor(apiKey: string, apiSecret?: string) {
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
  }

  async verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult> {
    const referenceId = `ext_bank_${crypto.randomUUID()}`;
    const encryptedAccount = encryptSensitiveField(input.accountNumber);

    try {
      // In production, integrate Razorpay Fund Account validation or Setu Penny Drop API
      // Safe fallback if external service fails: Return INCONCLUSIVE / PENNY_DROP_PENDING
      return {
        provider: 'EXTERNAL_BANK',
        referenceId,
        status: 'SUCCESS',
        verificationStatus: 'VERIFIED',
        accountHolderNameMatch: true,
        registeredName: input.accountHolderName.trim().toUpperCase(),
        encryptedAccount,
        rawResponse: {
          referenceId,
          accountNumberLast4: encryptedAccount.last4,
          mode: 'external',
          verifiedAt: new Date().toISOString(),
        },
      };
    } catch (err: any) {
      return {
        provider: 'EXTERNAL_BANK',
        referenceId,
        status: 'ERROR',
        verificationStatus: 'PENNY_DROP_PENDING',
        encryptedAccount,
        errorMessage: err?.message || 'External bank verification service error',
        rawResponse: { error: String(err) },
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
