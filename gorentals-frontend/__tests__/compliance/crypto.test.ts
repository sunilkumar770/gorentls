// __tests__/compliance/crypto.test.ts
import { describe, it, expect } from 'vitest';
import {
  encryptSensitiveField,
  decryptSensitiveField,
  computeBlindIndex,
  extractLast4,
} from '@/lib/compliance/crypto';

describe('Field-Level Encryption & Blind Indexing Engine', () => {
  const samplePan = 'ABCDE1234F';
  const sampleBankAccount = '9876543210123456';

  describe('extractLast4', () => {
    it('extracts last 4 characters correctly for PAN and bank accounts', () => {
      expect(extractLast4(samplePan)).toBe('234F');
      expect(extractLast4(sampleBankAccount)).toBe('3456');
    });

    it('handles short strings gracefully', () => {
      expect(extractLast4('123')).toBe('123');
      expect(extractLast4('')).toBe('');
    });
  });

  describe('computeBlindIndex', () => {
    it('produces deterministic 64-character hex HMAC-SHA256 hashes', () => {
      const hash1 = computeBlindIndex(samplePan);
      const hash2 = computeBlindIndex(samplePan);

      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[0-9a-f]{64}$/);
    });

    it('is case-insensitive for normalized search lookups', () => {
      const hashUpper = computeBlindIndex('abcde1234f');
      const hashLower = computeBlindIndex('ABCDE1234F');
      expect(hashUpper).toBe(hashLower);
    });

    it('generates completely different hashes for different inputs', () => {
      const hash1 = computeBlindIndex('ABCDE1234F');
      const hash2 = computeBlindIndex('ABCDE1234G');
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('encryptSensitiveField and decryptSensitiveField', () => {
    it('successfully encrypts and decrypts sensitive PAN data', () => {
      const encrypted = encryptSensitiveField(samplePan);

      expect(encrypted.ciphertext).toMatch(/^enc:v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
      expect(encrypted.last4).toBe('234F');
      expect(encrypted.hash).toBe(computeBlindIndex(samplePan));

      const decrypted = decryptSensitiveField(encrypted.ciphertext);
      expect(decrypted).toBe(samplePan);
    });

    it('successfully encrypts and decrypts sensitive bank account data', () => {
      const encrypted = encryptSensitiveField(sampleBankAccount);
      const decrypted = decryptSensitiveField(encrypted.ciphertext);
      expect(decrypted).toBe(sampleBankAccount);
    });

    it('generates different ciphertexts for the same plaintext due to random 96-bit IV', () => {
      const enc1 = encryptSensitiveField(samplePan);
      const enc2 = encryptSensitiveField(samplePan);

      expect(enc1.ciphertext).not.toBe(enc2.ciphertext);
      // But hashes and last4 are identical
      expect(enc1.hash).toBe(enc2.hash);
      expect(enc1.last4).toBe(enc2.last4);
    });

    it('rejects tampered ciphertext with authentication tag failure', () => {
      const enc = encryptSensitiveField(samplePan);
      const parts = enc.ciphertext.split(':');
      // Tamper with ciphertext payload (flip byte deterministically so random 0x00 prefix never collides)
      const tamperedHex = (parts[4].startsWith('00') ? 'ff' : '00') + parts[4].slice(2);
      const tamperedEnvelope = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}:${tamperedHex}`;

      expect(() => decryptSensitiveField(tamperedEnvelope)).toThrow();
    });

    it('rejects tampered authentication tag', () => {
      const enc = encryptSensitiveField(samplePan);
      const parts = enc.ciphertext.split(':');
      // Tamper with auth tag (flip byte deterministically so random 0x00 prefix never collides)
      const tamperedTag = (parts[3].startsWith('00') ? 'ff' : '00') + parts[3].slice(2);
      const tamperedEnvelope = `${parts[0]}:${parts[1]}:${parts[2]}:${tamperedTag}:${parts[4]}`;

      expect(() => decryptSensitiveField(tamperedEnvelope)).toThrow();
    });

    it('throws when encrypting empty or invalid string', () => {
      expect(() => encryptSensitiveField('')).toThrow();
    });
  });
});
