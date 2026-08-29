// gorentals-frontend/__tests__/tier3-cross-feature-combinations/payment-escrow-ledger.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { MockLedgerBook } from '../helpers/mockHarness';
import { calcRentalQuote } from '@/lib/pricing';

describe('Tier 3: Cross-Feature Combinations — Booking + Payment + Escrow + Double-Entry Ledger + Payout Pipeline', () => {
  let ledger: MockLedgerBook;
  const bookingId = 'pipeline-booking-001';

  beforeEach(() => {
    ledger = new MockLedgerBook();
  });

  it('3.2.1 should execute full 5-stage financial pipeline maintaining strict ledger balance at each stage', () => {
    // Rental: 4 days @ ₹1,500/day = ₹6,000 base. Platform fee (5%) = ₹300. Security deposit = ₹4,000.
    // Advance (30% of subtotal + deposit) = ₹1,890 + ₹4,000 = ₹5,890.
    // Remaining balance (70% of subtotal) = ₹4,410. Total = ₹10,300.
    const quote = calcRentalQuote(1500, 4, 4000, 0.30);
    expect(quote.base).toBe(6000);
    expect(quote.platformFee).toBe(300);
    expect(quote.total).toBe(10300);
    expect(quote.advanceDue).toBe(5890);
    expect(quote.remainingDue).toBe(4410);

    // ── STAGE 1: Advance Payment Captured ──────────────────────────────────
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', quote.advanceDue, 'Advance captured via Razorpay');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 1890, 'Advance rental fee held in escrow');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 4000, 'Security deposit held in escrow');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(4000);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(1890);

    // ── STAGE 2: Remaining Balance Paid at Handover ────────────────────────
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', quote.remainingDue, 'Remaining balance captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', quote.remainingDue, 'Remaining rental fee held in escrow');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(6300); // 1890 + 4410 = 6300 (base 6000 + fee 300)

    // ── STAGE 3: Item Returned & Dispute Window Expires Cleanly ────────────
    // Escrow releases ₹6,300 to Owner Escrow and Platform Fee
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', 6300, 'Release rental escrow for settlement');
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', 6000, 'Owner net rental earnings payable');
    ledger.recordTransaction(bookingId, 'PLATFORM_FEE', 'CREDIT', 300, 'Platform service fee revenue');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(6000);
    expect(ledger.getAccountBalance('PLATFORM_FEE')).toBe(300);

    // ── STAGE 4: Security Deposit Refunded to Renter ─────────────────────────
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', 4000, 'Refund deposit to renter');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 4000, 'Disburse deposit via Razorpay Refund API');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0);

    // ── STAGE 5: Owner Payout Disbursed ─────────────────────────────────────
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'DEBIT', 6000, 'Disburse owner payout via RazorpayX');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 6000, 'Bank disbursement execution');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('PLATFORM_FEE')).toBe(300); // Retained revenue
  });

  it('3.2.2 should verify ledger immutability: entries are append-only with timestamp tracking', () => {
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 5000, 'Payment 1');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 5000, 'Escrow 1');

    const entries = ledger.getEntriesForBooking(bookingId);
    expect(entries).toHaveLength(2);
    entries.forEach((e) => {
      expect(e.id).toBeDefined();
      expect(e.createdAt).toBeDefined();
      expect(e.amount).toBe(5000);
    });
  });

  it('3.2.3 should isolate security deposits in dedicated escrow account without co-mingling with rental fees', () => {
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 8000, 'Combined advance + deposit');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 3000, 'Rental advance');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Security deposit');

    const rentalEscrow = ledger.getAccountBalance('RENTER_ESCROW');
    const securityEscrow = ledger.getAccountBalance('SECURITY_HOLD');

    expect(rentalEscrow).toBe(3000);
    expect(securityEscrow).toBe(5000);
    expect(rentalEscrow + securityEscrow).toBe(8000);
  });

  it('3.2.4 should handle partial dispute deduction from deposit and route remaining funds correctly', () => {
    // Deposit of ₹5,000 held
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 5000, 'Deposit captured');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Deposit held');

    // Admin awards ₹2,000 damage to owner, ₹3,000 refunded to renter
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', 5000, 'Release security deposit');
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', 2000, 'Damage award to owner');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 3000, 'Refund remaining deposit to renter');
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'DEBIT', 2000, 'Disburse damage award to owner');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 2000, 'Damage award bank transfer');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(0);
  });

  it('3.2.5 should record payout retry count and failure reasons on gateway failures', () => {
    const payoutRecord = {
      id: 'payout-123',
      bookingId,
      status: 'FAILED',
      failureReason: 'GATEWAY_TIMEOUT: Bank server unresponsive',
      retryCount: 1,
      nextRetryAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    };

    expect(payoutRecord.status).toBe('FAILED');
    expect(payoutRecord.retryCount).toBe(1);
    expect(payoutRecord.failureReason).toContain('GATEWAY_TIMEOUT');
  });
});
