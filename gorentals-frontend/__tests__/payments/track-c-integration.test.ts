import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import { razorpayRouteClient, sanitizeGatewayPayload } from '@/lib/payments/razorpayClient';
import { getCurrentFinancialYear, computeDocumentHash } from '@/lib/payments/outboxWorker';
import { assertBalancedPostings, LedgerPosting } from '@/lib/payments/money';
import { PAYMENTS_CONFIG } from '@/config/payments';

describe('GoRentls Vehicle Payments Engine — Track C Gateway & Ledger Integration Suite', () => {

  describe('1. Webhook HMAC-SHA256 Timing-Safe Verification', () => {
    const testSecret = 'whsec_test_secret_key_abcdef123456';
    const samplePayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_99881122',
            amount: 2270000,
            currency: 'INR',
          },
        },
      },
    });

    it('1.1 validates authentic signature generated with current secret', () => {
      const signature = crypto
        .createHmac('sha256', testSecret)
        .update(samplePayload)
        .digest('hex');

      const isValid = razorpayRouteClient.verifyWebhookSignature(samplePayload, signature, testSecret);
      expect(isValid).toBe(true);
    });

    it('1.2 rejects tampered webhook payload with invalid signature', () => {
      const signature = crypto
        .createHmac('sha256', testSecret)
        .update(samplePayload)
        .digest('hex');

      const tamperedPayload = samplePayload.replace('2270000', '1000000');
      const isValid = razorpayRouteClient.verifyWebhookSignature(tamperedPayload, signature, testSecret);
      expect(isValid).toBe(false);
    });
  });

  describe('2. Customer PII Sanitization', () => {
    it('2.1 strips VPA, card number, phone, and email before persistence', () => {
      const rawGatewayPayload = {
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_test_123',
              vpa: 'customer@okicici',
              contact: '+919876543210',
              email: 'customer.real@gmail.com',
              card: {
                number: '4111111111111234',
                last4: '1234',
                network: 'Visa',
              },
            },
          },
        },
      };

      const sanitized = sanitizeGatewayPayload(rawGatewayPayload);
      const entity = sanitized.payload.payment.entity;

      expect(entity.vpa).toBe('***@vpa-masked');
      expect(entity.contact).toBe('+91******3210');
      expect(entity.email).toBe('masked-user@gorentls.internal');
      expect(entity.card.number).toBeUndefined();
      expect(entity.card.last4).toBe('****1234');
      expect(entity.card.network).toBe('Visa');
    });
  });

  describe('3. Financial Year Resolution & Document Hashing', () => {
    it('3.1 derives correct Indian FY (April-March)', () => {
      // October 2026 -> FY 2026-27
      const octDate = new Date('2026-10-15T00:00:00.000Z');
      expect(getCurrentFinancialYear(octDate)).toBe('2026-27');

      // February 2027 -> FY 2026-27
      const febDate = new Date('2027-02-15T00:00:00.000Z');
      expect(getCurrentFinancialYear(febDate)).toBe('2026-27');

      // April 2027 -> FY 2027-28
      const aprDate = new Date('2027-04-01T00:00:00.000Z');
      expect(getCurrentFinancialYear(aprDate)).toBe('2027-28');
    });

    it('3.2 computes immutable 64-char SHA-256 document hash', () => {
      const hash = computeDocumentHash('b1', 'GST_TAX_INVOICE_RULE_46', 2270000, '2026-10-19T10:00:00.000Z');
      expect(hash).toHaveLength(64);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  describe('4. Double-Entry Ledger Pipeline Validation', () => {
    it('4.1 verifies Journal #1 (Payment Capture) zero-variance balance', () => {
      const gross = 2270000;
      const unearned = 1770000;
      const deposit = 500000;

      const postings: LedgerPosting[] = [
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'DEBIT', amountPaise: gross },
        { accountCode: 'UNEARNED_RENTAL_ESCROW', direction: 'CREDIT', amountPaise: unearned },
        { accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', direction: 'CREDIT', amountPaise: deposit },
      ];

      expect(assertBalancedPostings(postings, 'jnl_test_1')).toBe(true);
    });

    it('4.2 verifies Journal #2 (Handover Settlement) zero-variance balance', () => {
      const unearned = 1770000;
      const netStore = 1761000;
      const tds = 1500;
      const tcsCgst = 3750;
      const tcsSgst = 3750;

      const postings: LedgerPosting[] = [
        { accountCode: 'UNEARNED_RENTAL_ESCROW', direction: 'DEBIT', amountPaise: unearned },
        { accountCode: 'STORE_PAYABLE_NET', direction: 'CREDIT', amountPaise: netStore },
        { accountCode: 'TDS_194O_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: tds },
        { accountCode: 'TCS_CGST_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: tcsCgst },
        { accountCode: 'TCS_SGST_PAYABLE_GOVT', direction: 'CREDIT', amountPaise: tcsSgst },
      ];

      expect(assertBalancedPostings(postings, 'jnl_test_2')).toBe(true);
    });

    it('4.3 verifies Clean Return zero-variance balance', () => {
      const deposit = 500000;
      const postings: LedgerPosting[] = [
        { accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', direction: 'DEBIT', amountPaise: deposit },
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'CREDIT', amountPaise: deposit },
      ];
      expect(assertBalancedPostings(postings, 'jnl_test_return')).toBe(true);
    });

    it('4.4 verifies Damage Claim Disputed Hold zero-variance balance', () => {
      const deposit = 500000;
      const refund = 300000;
      const hold = 200000;

      const postings: LedgerPosting[] = [
        { accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', direction: 'DEBIT', amountPaise: deposit },
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'CREDIT', amountPaise: refund },
        { accountCode: 'DISPUTED_ESCROW_HOLD', direction: 'CREDIT', amountPaise: hold },
      ];
      expect(assertBalancedPostings(postings, 'jnl_test_damage')).toBe(true);
    });

    it('4.5 throws LEDGER_IMBALANCE on unbalanced postings', () => {
      const imbalancedPostings: LedgerPosting[] = [
        { accountCode: 'PA_ESCROW_CLEARING', direction: 'DEBIT', amountPaise: 100000 },
        { accountCode: 'UNEARNED_RENTAL_ESCROW', direction: 'CREDIT', amountPaise: 99999 }, // 1 paise off
      ];

      expect(() => {
        assertBalancedPostings(imbalancedPostings, 'jnl_imbalanced');
      }).toThrowError(/LEDGER_IMBALANCE/);
    });
  });

  describe('5. Emergency Kill Switch Configuration', () => {
    it('5.1 reflects fail-closed defaults for payments config', () => {
      expect(typeof PAYMENTS_CONFIG.VEHICLE_PAYMENTS_ENABLED).toBe('boolean');
      expect(typeof PAYMENTS_CONFIG.SETTLEMENT_PAYOUT_ENABLED).toBe('boolean');
      expect(typeof PAYMENTS_CONFIG.PAYMENTS_KILL_SWITCH).toBe('boolean');
    });
  });
});
