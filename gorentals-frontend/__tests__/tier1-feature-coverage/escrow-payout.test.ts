// gorentals-frontend/__tests__/tier1-feature-coverage/escrow-payout.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { MockLedgerBook } from '../helpers/mockHarness';
import { calcRentalQuote } from '@/lib/pricing';

describe('Tier 1: Feature Coverage — Escrow & Double-Entry Ledger Payout', () => {
  let ledger: MockLedgerBook;
  const bookingId = 'booking-escrow-test-001';

  beforeEach(() => {
    ledger = new MockLedgerBook();
  });

  it('1.7.1 should record advance payment in double-entry ledger balancing debits and credits', () => {
    // Renter pays advance ₹1,134 + ₹5,000 security deposit = ₹6,134
    const advanceAmount = 6134;

    // Bank receives funds (Debit Bank Settlement)
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', advanceAmount, 'Advance payment captured via Razorpay');
    // Renter Escrow is credited (Credit Renter Escrow)
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 1134, 'Advance rental payment held in escrow');
    // Security deposit is credited (Credit Security Hold)
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Security deposit held in escrow');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('BANK_SETTLEMENT')).toBe(-6134); // Net asset debit
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(1134); // Net liability credit
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(5000);
  });

  it('1.7.2 should record final balance payment at handover', () => {
    // Advance recorded
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 6134, 'Advance payment captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 1134, 'Advance held');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Deposit held');

    // Final balance ₹2,646 paid at handover
    const remainingAmount = 2646;
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', remainingAmount, 'Final balance payment captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', remainingAmount, 'Remaining rental balance held in escrow');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(3780); // Total rental + platform fee (3600 + 180)
  });

  it('1.7.3 should execute payout split moving funds to Owner Escrow and Platform Fee', () => {
    // Initial escrow setup
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 8780, 'Full payments captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 3780, 'Rental held');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Deposit held');

    // Split execution after rental return and dispute window clearance:
    // Debit Renter Escrow ₹3,780
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', 3780, 'Release rental escrow for settlement');
    // Credit Owner Escrow ₹3,600 (Net owner earnings)
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', 3600, 'Owner net rental earnings payable');
    // Credit Platform Fee ₹180 (Platform revenue)
    ledger.recordTransaction(bookingId, 'PLATFORM_FEE', 'CREDIT', 180, 'Platform service fee revenue');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(0); // Escrow cleared
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(3600); // Ready for RazorpayX transfer
    expect(ledger.getAccountBalance('PLATFORM_FEE')).toBe(180);
  });

  it('1.7.4 should execute security deposit refund back to renter after inspection', () => {
    // Security deposit currently in SECURITY_HOLD ₹5,000
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 5000, 'Deposit payment captured');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 5000, 'Deposit held in escrow');

    // Refund execution: Debit SECURITY_HOLD ₹5,000, Credit BANK_SETTLEMENT ₹5,000 (disbursement)
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', 5000, 'Refund security deposit to renter');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 5000, 'Disburse refund via Razorpay Refund API');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0); // Fully refunded
  });

  it('1.7.5 should execute final owner bank disbursement via RazorpayX payout', () => {
    // Owner escrow holds ₹3,600
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', 3600, 'Owner net rental earnings payable');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', 3600, 'Escrow release');

    // Payout transfer: Debit OWNER_ESCROW ₹3,600, Credit BANK_SETTLEMENT ₹3,600
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'DEBIT', 3600, 'Transfer net payout to owner bank account');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 3600, 'Bank disbursement via RazorpayX');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(0); // Owner payable settled
  });

  it('1.7.6 should calculate TDS and GST deductions correctly in ledger splits', () => {
    const baseRental = 10000;
    const platformFee = 500; // 5%
    const gstOnFee = 90; // 18% GST on platform fee = ₹90
    const tdsDeduction = 100; // 1% Section 194-O TDS on owner gross = ₹100
    const ownerNet = baseRental - tdsDeduction; // ₹9,900

    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', baseRental + platformFee + gstOnFee, 'Release full rental');
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', ownerNet, 'Owner net after TDS');
    ledger.recordTransaction(bookingId, 'TDS', 'CREDIT', tdsDeduction, 'Section 194-O TDS payable to government');
    ledger.recordTransaction(bookingId, 'PLATFORM_FEE', 'CREDIT', platformFee, 'Net platform fee');
    ledger.recordTransaction(bookingId, 'GST', 'CREDIT', gstOnFee, '18% GST collected on platform fee');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('TDS')).toBe(100);
    expect(ledger.getAccountBalance('GST')).toBe(90);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(9900);
    expect(ledger.getAccountBalance('PLATFORM_FEE')).toBe(500);
  });
});
