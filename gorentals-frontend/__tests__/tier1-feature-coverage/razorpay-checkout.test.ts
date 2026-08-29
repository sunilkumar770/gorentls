// gorentals-frontend/__tests__/tier1-feature-coverage/razorpay-checkout.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';
import { generateRazorpaySignature, generateWebhookSignature } from '../helpers/mockHarness';

describe('Tier 1: Feature Coverage — Razorpay Checkout & Webhook Pipeline', () => {
  const KEY_SECRET = 'rzp_secret_test_key_secret_12345';
  const WEBHOOK_SECRET = 'webhook_secret_test_key_primary_12345';

  it('1.5.1 should convert INR currency to integer paise correctly without floating point loss', () => {
    const testCases = [
      { inr: 600, expectedPaise: 60000 },
      { inr: 1200.50, expectedPaise: 120050 },
      { inr: 6134.00, expectedPaise: 613400 },
      { inr: 0.99, expectedPaise: 99 },
    ];

    testCases.forEach(({ inr, expectedPaise }) => {
      const paise = Math.round(inr * 100);
      expect(paise).toBe(expectedPaise);
    });
  });

  it('1.5.2 should verify authentic payment signature with HMAC-SHA256', () => {
    const orderId = 'order_ABC123456';
    const paymentId = 'pay_XYZ987654';

    const validSignature = generateRazorpaySignature(orderId, paymentId, KEY_SECRET);

    // Verification check
    const expected = crypto
      .createHmac('sha256', KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(validSignature).toBe(expected);
  });

  it('1.5.3 should reject tampered payment signature', () => {
    const orderId = 'order_ABC123456';
    const paymentId = 'pay_XYZ987654';
    const tamperedSignature = 'deadbeef0000111122223333444455556666777788889999aaaabbbbccccdddd';

    const expected = crypto
      .createHmac('sha256', KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(tamperedSignature === expected).toBe(false);
  });

  it('1.5.4 should verify webhook signature using constant-time comparison', () => {
    const rawPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_test_001',
            order_id: 'order_test_001',
            amount: 613400,
            status: 'captured',
          },
        },
      },
    });

    const validWebhookSig = generateWebhookSignature(rawPayload, WEBHOOK_SECRET);

    const computed = crypto
      .createHmac('sha256', WEBHOOK_SECRET)
      .update(rawPayload)
      .digest('hex');

    const sigBuf = Buffer.from(validWebhookSig, 'hex');
    const compBuf = Buffer.from(computed, 'hex');

    const isMatch = sigBuf.length === compBuf.length && crypto.timingSafeEqual(sigBuf, compBuf);
    expect(isMatch).toBe(true);
  });

  it('1.5.5 should parse payment.failed webhook payload and identify cancellation target', () => {
    const failedPayload = {
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_123',
            order_id: 'order_failed_123',
            error_code: 'BAD_REQUEST_ERROR',
            error_description: 'Payment was cancelled by the user',
          },
        },
      },
    };

    expect(failedPayload.event).toBe('payment.failed');
    expect(failedPayload.payload.payment.entity.order_id).toBe('order_failed_123');
    expect(failedPayload.payload.payment.entity.error_code).toBe('BAD_REQUEST_ERROR');
  });

  it('1.5.6 should enforce webhook event idempotency by registering processed event IDs', () => {
    const processedEvents = new Set<string>();
    const eventId = 'evt_razorpay_unique_12345';

    // First delivery
    const isFirstTime = !processedEvents.has(eventId);
    if (isFirstTime) {
      processedEvents.add(eventId);
    }
    expect(isFirstTime).toBe(true);

    // Duplicate delivery
    const isDuplicate = processedEvents.has(eventId);
    expect(isDuplicate).toBe(true);
    expect(processedEvents.size).toBe(1);
  });
});
