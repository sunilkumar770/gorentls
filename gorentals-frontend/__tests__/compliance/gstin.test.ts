// __tests__/compliance/gstin.test.ts
import { describe, it, expect } from 'vitest';
import {
  validateGstin,
  validateGstinFormat,
  validateGstinChecksum,
  validateGstinState,
  computeGstinCheckDigit,
  normalizeStateCode,
} from '@/lib/compliance/gstin';

describe('GSTIN Validation and Checksum Engine', () => {
  // Known valid GSTINs with verified check digits
  const VALID_GSTIN_GOOGLE_KA = '29AAACG0565D1ZW';
  const VALID_GSTIN_SBI_KA = '29AAACS8577K1ZL';
  const VALID_GSTIN_TELANGANA = '36AABCB1234D1ZD';
  const VALID_GSTIN_DELHI = '07AAAAA0000A1Z4';

  describe('validateGstinFormat', () => {
    it('accepts canonical 15-character GSTINs with valid state codes', () => {
      expect(validateGstinFormat(VALID_GSTIN_GOOGLE_KA)).toBe(true);
      expect(validateGstinFormat(VALID_GSTIN_TELANGANA)).toBe(true);
      expect(validateGstinFormat(VALID_GSTIN_DELHI)).toBe(true);
    });

    it('rejects strings with invalid lengths', () => {
      expect(validateGstinFormat('29AAACG0565D1Z')).toBe(false); // 14 chars
      expect(validateGstinFormat('29AAACG0565D1ZW1')).toBe(false); // 16 chars
      expect(validateGstinFormat('')).toBe(false);
    });

    it('rejects invalid state codes (e.g. 00, 98)', () => {
      expect(validateGstinFormat('00AAACG0565D1ZW')).toBe(false);
      expect(validateGstinFormat('98AAACG0565D1ZW')).toBe(false);
    });

    it('rejects malformed PAN structure or missing Z at 14th character', () => {
      expect(validateGstinFormat('29AAA1G0565D1ZW')).toBe(false); // 4th char is digit in PAN
      expect(validateGstinFormat('29AAACG0565D1XW')).toBe(false); // 14th char is not 'Z'
    });
  });

  describe('computeGstinCheckDigit & validateGstinChecksum', () => {
    it('computes correct check digit for Google India Karnataka GSTIN', () => {
      const first14 = VALID_GSTIN_GOOGLE_KA.substring(0, 14);
      expect(computeGstinCheckDigit(first14)).toBe('W');
      expect(validateGstinChecksum(VALID_GSTIN_GOOGLE_KA)).toBe(true);
    });

    it('computes correct check digit for SBI Karnataka GSTIN', () => {
      const first14 = VALID_GSTIN_SBI_KA.substring(0, 14);
      expect(computeGstinCheckDigit(first14)).toBe('L');
      expect(validateGstinChecksum(VALID_GSTIN_SBI_KA)).toBe(true);
    });

    it('computes correct check digit for Delhi GSTIN', () => {
      const first14 = VALID_GSTIN_DELHI.substring(0, 14);
      expect(computeGstinCheckDigit(first14)).toBe('4');
      expect(validateGstinChecksum(VALID_GSTIN_DELHI)).toBe(true);
    });

    it('fails checksum validation if 15th character is tampered', () => {
      const tamperedCheckDigit = VALID_GSTIN_GOOGLE_KA.slice(0, 14) + 'X';
      expect(validateGstinChecksum(tamperedCheckDigit)).toBe(false);
    });

    it('fails checksum when any internal character is altered (edited-GSTIN-invalidates-verification case)', () => {
      // Change a character in the PAN part of the valid GSTIN
      const editedGstin = '29BAACG0565D1ZW'; // altered first letter of PAN
      expect(validateGstinChecksum(editedGstin)).toBe(false);

      const editedState = '27AAACG0565D1ZW'; // changed state from 29 (KA) to 27 (MH) without recalculating check digit
      expect(validateGstinChecksum(editedState)).toBe(false);
    });
  });

  describe('validateGstinState & normalizeStateCode', () => {
    it('normalizes 2-letter abbreviations and names to 2-digit codes', () => {
      expect(normalizeStateCode('KA')).toBe('29');
      expect(normalizeStateCode('TS')).toBe('36');
      expect(normalizeStateCode('TG')).toBe('36');
      expect(normalizeStateCode('MH')).toBe('27');
      expect(normalizeStateCode('Delhi')).toBe('07');
      expect(normalizeStateCode('Karnataka')).toBe('29');
      expect(normalizeStateCode('Telangana')).toBe('36');
    });

    it('validates state code match correctly', () => {
      expect(validateGstinState(VALID_GSTIN_GOOGLE_KA, '29')).toBe(true);
      expect(validateGstinState(VALID_GSTIN_GOOGLE_KA, 'KA')).toBe(true);
      expect(validateGstinState(VALID_GSTIN_GOOGLE_KA, 'Karnataka')).toBe(true);

      // State mismatch
      expect(validateGstinState(VALID_GSTIN_GOOGLE_KA, '36')).toBe(false);
      expect(validateGstinState(VALID_GSTIN_GOOGLE_KA, 'TS')).toBe(false);
      expect(validateGstinState(VALID_GSTIN_TELANGANA, 'KA')).toBe(false);
    });
  });

  describe('validateGstin full orchestrator', () => {
    it('returns structured success with PAN and state details for valid GSTIN', () => {
      const result = validateGstin(VALID_GSTIN_GOOGLE_KA, 'KA');
      expect(result.isValid).toBe(true);
      expect(result.pan).toBe('AAACG0565D');
      expect(result.stateCode).toBe('29');
      expect(result.stateName).toBe('Karnataka');
      expect(result.error).toBeUndefined();
    });

    it('returns error when state mismatch occurs', () => {
      const result = validateGstin(VALID_GSTIN_GOOGLE_KA, 'Telangana');
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('does not match expected state');
    });

    it('returns error when checksum fails', () => {
      const result = validateGstin(VALID_GSTIN_GOOGLE_KA.slice(0, 14) + '0');
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('GSTIN checksum mismatch');
    });
  });
});
