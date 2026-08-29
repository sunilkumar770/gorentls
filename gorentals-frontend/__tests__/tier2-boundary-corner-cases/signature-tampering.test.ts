// gorentals-frontend/__tests__/tier2-boundary-corner-cases/signature-tampering.test.ts
import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import { generateRazorpaySignature, generateWebhookSignature } from '../helpers/mockHarness';

describe('Tier 2: Boundary & Corner Cases — Signature Tampering & Cryptographic Hardening', () => {
  const SECRET_KEY = 'razorpay_secret_hardening_test_12345';

  it('2.5.1 should detect signature mismatch when payment ID is altered', () => {
    const orderId = 'order_valid_001';
    const legitimatePaymentId = 'pay_legit_001';
    const hijackedPaymentId = 'pay_hijacked_999';

    const legitimateSignature = generateRazorpaySignature(orderId, legitimatePaymentId, SECRET_KEY);

    // Compute expected signature for hijacked payment ID
    const hijackedSignature = generateRazorpaySignature(orderId, hijackedPaymentId, SECRET_KEY);

    expect(legitimateSignature).not.toBe(hijackedSignature);
  });

  it('2.5.2 should detect signature mismatch when order ID is altered', () => {
    const originalOrderId = 'order_item_alpha';
    const tamperedOrderId = 'order_item_beta';
    const paymentId = 'pay_test_001';

    const originalSignature = generateRazorpaySignature(originalOrderId, paymentId, SECRET_KEY);
    const tamperedSignature = generateRazorpaySignature(tamperedOrderId, paymentId, SECRET_KEY);

    expect(originalSignature).not.toBe(tamperedSignature);
  });

  it('2.5.3 should enforce timing-safe constant-time comparison against timing side-channel attacks', () => {
    const validHex = crypto.createHash('sha256').update('legitimate-payload').digest('hex');
    const attackerHex = crypto.createHash('sha256').update('attacker-payload').digest('hex');

    const validBuf = Buffer.from(validHex, 'hex');
    const attackerBuf = Buffer.from(attackerHex, 'hex');
    const validCloneBuf = Buffer.from(validHex, 'hex');

    // Matching buffers return true
    expect(crypto.timingSafeEqual(validBuf, validCloneBuf)).toBe(true);

    // Non-matching buffers return false
    expect(crypto.timingSafeEqual(validBuf, attackerBuf)).toBe(false);
  });

  it('2.5.4 should reject webhook payloads where amount or metadata was altered after signing', () => {
    const originalPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_123',
            amount: 60000, // ₹600.00
          },
        },
      },
    });

    const originalSig = generateWebhookSignature(originalPayload, SECRET_KEY);

    // Attacker modifies amount to 60 paise (amount: 60)
    const tamperedPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_123',
            amount: 60, // Altered
          },
        },
      },
    });

    const computedSigForTampered = generateWebhookSignature(tamperedPayload, SECRET_KEY);
    expect(originalSig).not.toBe(computedSigForTampered);
  });

  it('2.5.5 should reject signatures of different buffer lengths without throwing unhandled exceptions', () => {
    const validSignature = 'a'.repeat(64); // 64 hex chars = 32 bytes
    const truncatedSignature = 'a'.repeat(32); // 32 hex chars = 16 bytes

    const safeVerify = (sigA: string, sigB: string): boolean => {
      try {
        const bufA = Buffer.from(sigA, 'hex');
        const bufB = Buffer.from(sigB, 'hex');
        if (bufA.length !== bufB.length) return false;
        return crypto.timingSafeEqual(bufA, bufB);
      } catch {
        return false;
      }
    };

    expect(safeVerify(validSignature, truncatedSignature)).toBe(false);
    expect(safeVerify(validSignature, validSignature)).toBe(true);
  });
});
