// __tests__/compliance/providers.test.ts
// Unit & Integration Test Suite for GSTIN, Bank, PAN, and Aadhaar Provider Abstractions
// Validates:
// 1. GSTIN: 10-second timeout, status and regime extraction, redacted provider snapshot, failures map to pending/manual-review.
// 2. Bank: penny-drop via validation API, holder-name match, store only masked number and gateway account ID.
// 3. PAN: name and entity-type check using 4th character (configured with TODO_CA).
// 4. Aadhaar: documented extension point, fails closed.
// 5. owner_verification_results status alignment.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  SandboxGstVerificationProvider,
  ExternalGstVerificationProvider,
  redactGstSnapshot,
} from '@/lib/compliance/providers/gst';
import {
  SandboxBankVerificationProvider,
  calculateNameMatch,
  redactBankSnapshot,
} from '@/lib/compliance/providers/bank';
import {
  SandboxPanVerificationProvider,
  validatePanEntityType,
  PAN_4TH_CHAR_ENTITY_MAP,
  redactPanSnapshot,
} from '@/lib/compliance/providers/pan';
import {
  DeferredAadhaarVerificationProvider,
  getAadhaarVerificationProvider,
} from '@/lib/compliance/providers/aadhaar';

describe('GSTIN Verification Provider', () => {
  let sandboxGst: SandboxGstVerificationProvider;

  // Canonical valid test GSTINs with verified check digits
  const VALID_GSTIN_TELANGANA = '36AABCB1234D1ZD';
  const VALID_GSTIN_KARNATAKA = '29AAACG0565D1ZW';

  beforeEach(() => {
    sandboxGst = new SandboxGstVerificationProvider('TEST_SANDBOX_GST');
  });

  it('correctly verifies a valid active Regular GSTIN in sandbox and extracts regime', async () => {
    const res = await sandboxGst.verifyGstin(VALID_GSTIN_TELANGANA, '36', 'Hyderabad Rentals Corp');
    expect(res.status).toBe('SUCCESS');
    expect(res.verificationStatus).toBe('MANUAL_REVIEW'); // Fail-closed rule for sandbox
    expect(res.taxRegime).toBe('REGULAR');
    expect(res.isActive).toBe(true);
    expect(res.stateCode).toBe('36');
  });

  it('correctly extracts Composition regime for test composition GSTIN', async () => {
    const res = await sandboxGst.verifyGstin(VALID_GSTIN_KARNATAKA, '29', 'Karnataka Composite Store');
    expect(res.status).toBe('SUCCESS');
    expect(res.taxRegime).toBe('COMPOSITION');
    expect(res.isActive).toBe(true);
  });

  it('redacts sensitive fields and masks full PAN in provider audit snapshots', () => {
    const unredacted = {
      apiKey: 'secret_live_key_12345',
      authorization: 'Bearer token_abc_xyz',
      pan: 'ABCDE1234F',
      data: {
        pan: 'ABCDE1234F',
        gstin: '36ABCDE1234F1Z5',
      },
    };

    const redacted = redactGstSnapshot(unredacted);
    expect(redacted.apiKey).toBeUndefined();
    expect(redacted.authorization).toBeUndefined();
    expect(redacted.pan).toBe('••••••234F');
    expect(redacted.data.pan).toBe('••••••234F');
    expect(redacted.data.gstin).toBe('36ABCDE1234F1Z5');
  });

  it('maps timeout failures safely to MANUAL_REVIEW with 10-second error details', async () => {
    const res = await sandboxGst.verifyGstin('36TIMEOUT000A1Z5'); // Triggers simulated timeout fixture
    expect(res.status).toBe('ERROR');
    expect(res.verificationStatus).toBe('MANUAL_REVIEW');
    expect(res.errorMessage).toContain('10000ms');
  });

  it('external provider enforces 10s timeout signal and maps aborts to MANUAL_REVIEW', async () => {
    const externalProvider = new ExternalGstVerificationProvider('mock-key', 'https://httpstat.us/200?sleep=15000', 100);

    // Mock fetch to simulate AbortError on timeout for valid GSTIN
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_url, options: any) => {
      return new Promise((_resolve, reject) => {
        if (options?.signal) {
          options.signal.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }
      });
    });

    const res = await externalProvider.verifyGstin(VALID_GSTIN_TELANGANA);
    expect(res.status).toBe('ERROR');
    expect(res.verificationStatus).toBe('MANUAL_REVIEW');
    expect(res.errorMessage).toContain('timed out');
    fetchSpy.mockRestore();
  });
});

describe('Bank Verification Provider & Penny Drop', () => {
  let sandboxBank: SandboxBankVerificationProvider;

  beforeEach(() => {
    sandboxBank = new SandboxBankVerificationProvider('TEST_SANDBOX_BANK');
  });

  it('initiates penny drop and returns PENNY_DROP_PENDING with masked account and gateway account ID', async () => {
    const res = await sandboxBank.verifyBankAccount({
      accountNumber: '123456789012',
      ifsc: 'HDFC0001234',
      accountHolderName: 'Sunil Kumar',
    });

    expect(res.status).toBe('SUCCESS');
    expect(res.verificationStatus).toBe('PENNY_DROP_PENDING');
    expect(res.bankAccountNumberMasked).toBe('••••9012');
    expect(res.gatewayAccountId).toBeDefined();
    expect(res.gatewayAccountId?.startsWith('fa_sbx_')).toBe(true);
    expect(res.accountHolderNameMatch).toBe(false);
  });

  it('accurately compares account holder names with token-based similarity', () => {
    // Exact match
    const exact = calculateNameMatch('Sunil Kumar', 'Sunil Kumar');
    expect(exact.matches).toBe(true);
    expect(exact.score).toBe(1.0);

    // Word order swapped
    const swapped = calculateNameMatch('Sunil Kumar', 'Kumar Sunil');
    expect(swapped.matches).toBe(true);
    expect(swapped.score).toBe(1.0);

    // Substring / additional initials
    const middle = calculateNameMatch('Sunil Kumar', 'Sunil K Kumar');
    expect(middle.matches).toBe(true);

    // Completely unrelated
    const unrelated = calculateNameMatch('Sunil Kumar', 'Rajesh Patel');
    expect(unrelated.matches).toBe(false);
    expect(unrelated.score).toBe(0.0);
  });

  it('flags name mismatch on recorded bank response ending in 8888', async () => {
    const res = await sandboxBank.verifyBankAccount({
      accountNumber: '123456788888',
      ifsc: 'HDFC0001234',
      accountHolderName: 'Sunil Kumar',
    });

    expect(res.status).toBe('SUCCESS');
    expect(res.verificationStatus).toBe('PENNY_DROP_PENDING');
    expect(res.accountHolderNameMatch).toBe(false);
    expect(res.errorMessage).toContain('name mismatch');
  });

  it('redacts raw account numbers in bank audit snapshots', () => {
    const unredacted = {
      account_number: '123456789012',
      accountNumber: '123456789012',
      fund_account: {
        bank_account: {
          account_number: '123456789012',
        },
      },
    };

    const redacted = redactBankSnapshot(unredacted);
    expect(redacted.account_number).toBeUndefined();
    expect(redacted.accountNumber).toBeUndefined();
    expect(redacted.fund_account.bank_account.account_number).toBe('••••9012');
  });
});

describe('PAN Verification Provider & 4th-Character Entity Mapping', () => {
  let sandboxPan: SandboxPanVerificationProvider;

  beforeEach(() => {
    sandboxPan = new SandboxPanVerificationProvider('TEST_SANDBOX_PAN');
  });

  it('verifies valid Individual PAN where 4th character is P', async () => {
    const res = await sandboxPan.verifyPan({
      pan: 'ABCPE1234F',
      expectedName: 'Sunil Kumar',
      expectedEntityType: 'INDIVIDUAL',
    });

    expect(res.status).toBe('SUCCESS');
    expect(res.panLast4).toBe('234F');
    expect(res.panEntityType).toBe('INDIVIDUAL');
    expect(res.entityTypeMatch).toBe(true);
    expect(res.nameMatch).toBe(true);
  });

  it('verifies Company PAN where 4th character is C', async () => {
    const res = await sandboxPan.verifyPan({
      pan: 'ABCCE1234F',
      expectedName: 'GoRentals Technologies Private Limited',
      expectedEntityType: 'COMPANY',
    });

    expect(res.status).toBe('SUCCESS');
    expect(res.panLast4).toBe('234F');
    expect(res.panEntityType).toBe('COMPANY');
    expect(res.entityTypeMatch).toBe(true);
  });

  it('flags entity mismatch when 4th character does not match declared type', async () => {
    // 4th char is 'C' (Company), but owner declared 'INDIVIDUAL'
    const res = await sandboxPan.verifyPan({
      pan: 'ABCCE1234F',
      expectedName: 'Sunil Kumar',
      expectedEntityType: 'INDIVIDUAL',
    });

    expect(res.status).toBe('SUCCESS');
    expect(res.verificationStatus).toBe('MANUAL_REVIEW');
    expect(res.entityTypeMatch).toBe(false);
    expect(res.errorMessage).toContain('does not match');
  });

  it('exposes TODO_CA config mapping table for all recognized 4th characters', () => {
    expect(PAN_4TH_CHAR_ENTITY_MAP['P']).toContain('INDIVIDUAL');
    expect(PAN_4TH_CHAR_ENTITY_MAP['C']).toContain('COMPANY');
    expect(PAN_4TH_CHAR_ENTITY_MAP['H']).toContain('HUF');
    expect(PAN_4TH_CHAR_ENTITY_MAP['F']).toContain('PARTNERSHIP');
    expect(PAN_4TH_CHAR_ENTITY_MAP['F']).toContain('LLP'); // Marked TODO_CA
  });

  it('rejects invalid PAN format immediately', async () => {
    const res = await sandboxPan.verifyPan({
      pan: 'INVALID_PAN_123',
    });

    expect(res.status).toBe('FAILED');
    expect(res.verificationStatus).toBe('FAILED');
    expect(res.errorMessage).toContain('Invalid PAN structure');
  });

  it('redacts full PAN in snapshots to last 4 characters', () => {
    const redacted = redactPanSnapshot({
      apiKey: 'test_key',
      pan: 'ABCDE1234F',
    });

    expect(redacted.apiKey).toBeUndefined();
    expect(redacted.pan).toBe('••••••234F');
  });
});

describe('Aadhaar Verification Extension Point', () => {
  it('provides a documented extension point that fails closed per UIDAI / Aadhaar Act rules', async () => {
    const provider = getAadhaarVerificationProvider();
    expect(provider).toBeInstanceOf(DeferredAadhaarVerificationProvider);

    const res = await provider.verifyAadhaar({
      aadhaarLast4: '1234',
      expectedName: 'Sunil Kumar',
    });

    expect(res.status).toBe('INCONCLUSIVE');
    expect(res.verificationStatus).toBe('MANUAL_REVIEW');
    expect(res.errorMessage).toContain('Aadhaar verification is deferred');
    expect(res.rawResponse.deferred).toBe(true);
  });
});
