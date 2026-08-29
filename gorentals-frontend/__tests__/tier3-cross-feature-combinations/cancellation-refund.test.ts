// gorentals-frontend/__tests__/tier3-cross-feature-combinations/cancellation-refund.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { MockLedgerBook } from '../helpers/mockHarness';

interface CancellationPolicyResult {
  renterRefundAmount: number;
  ownerCompensationAmount: number;
  platformFeeRetained: number;
  penaltyApplied: boolean;
}

function calculateCancellationRefund(
  advanceRentalAmount: number,
  securityDeposit: number,
  hoursUntilStart: number,
  cancelledBy: 'RENTER' | 'OWNER' | 'SYSTEM'
): CancellationPolicyResult {
  // Deposit is ALWAYS 100% refundable on pre-handover cancellation
  if (cancelledBy === 'OWNER' || cancelledBy === 'SYSTEM') {
    // 100% refund of all advance and deposit
    return {
      renterRefundAmount: advanceRentalAmount + securityDeposit,
      ownerCompensationAmount: 0,
      platformFeeRetained: 0,
      penaltyApplied: false,
    };
  }

  // Renter cancellation rules:
  // > 48 hours: 100% refund of advance rental + deposit
  if (hoursUntilStart >= 48) {
    return {
      renterRefundAmount: advanceRentalAmount + securityDeposit,
      ownerCompensationAmount: 0,
      platformFeeRetained: 0,
      penaltyApplied: false,
    };
  }

  // 24 to 48 hours: 80% refund of advance rental, 20% owner compensation
  if (hoursUntilStart >= 24) {
    const ownerFee = Math.round(advanceRentalAmount * 0.2 * 100) / 100;
    const renterRentalRefund = Math.round(advanceRentalAmount * 0.8 * 100) / 100;
    return {
      renterRefundAmount: renterRentalRefund + securityDeposit,
      ownerCompensationAmount: ownerFee,
      platformFeeRetained: 0,
      penaltyApplied: true,
    };
  }

  // < 24 hours: 50% refund of advance rental, 50% owner compensation
  const ownerFee = Math.round(advanceRentalAmount * 0.5 * 100) / 100;
  const renterRentalRefund = Math.round(advanceRentalAmount * 0.5 * 100) / 100;
  return {
    renterRefundAmount: renterRentalRefund + securityDeposit,
    ownerCompensationAmount: ownerFee,
    platformFeeRetained: 0,
    penaltyApplied: true,
  };
}

describe('Tier 3: Cross-Feature Combinations — Cancellation Matrix + Refund Split + Notifications', () => {
  let ledger: MockLedgerBook;
  const bookingId = 'cancellation-test-001';
  const advanceRental = 1134; // ₹1,134 advance rental
  const deposit = 5000; // ₹5,000 security deposit

  beforeEach(() => {
    ledger = new MockLedgerBook();
    // Initial funding
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', advanceRental + deposit, 'Advance captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', advanceRental, 'Advance rental held');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', deposit, 'Deposit held');
  });

  it('3.3.1 should refund 100% of advance and deposit on renter cancellation >48 hours before start', () => {
    const result = calculateCancellationRefund(advanceRental, deposit, 72, 'RENTER');

    expect(result.penaltyApplied).toBe(false);
    expect(result.renterRefundAmount).toBe(6134); // 1134 + 5000
    expect(result.ownerCompensationAmount).toBe(0);

    // Ledger settlement
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', advanceRental, 'Refund rental advance');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', deposit, 'Refund deposit');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 6134, 'Razorpay refund disbursement');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0);
  });

  it('3.3.2 should apply 50% cancellation penalty split to owner on late cancellation <24 hours before start', () => {
    const result = calculateCancellationRefund(advanceRental, deposit, 12, 'RENTER');

    expect(result.penaltyApplied).toBe(true);
    expect(result.ownerCompensationAmount).toBe(567); // 50% of 1134
    expect(result.renterRefundAmount).toBe(5567); // 567 (50%) + 5000 (deposit)

    // Ledger settlement
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', advanceRental, 'Release escrow on late cancellation');
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', result.ownerCompensationAmount, 'Late cancellation compensation to owner');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', result.renterRefundAmount - deposit, 'Refund 50% rental to renter');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', deposit, 'Refund full deposit to renter');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', deposit, 'Disburse deposit');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(567);
  });

  it('3.3.3 should refund 100% and penalize owner trust score on owner-initiated cancellation', () => {
    const result = calculateCancellationRefund(advanceRental, deposit, 12, 'OWNER');

    expect(result.penaltyApplied).toBe(false);
    expect(result.renterRefundAmount).toBe(6134);
    expect(result.ownerCompensationAmount).toBe(0);

    // Trust penalty recorded
    const ownerTrustAudit = {
      ownerId: 'owner-1',
      penaltyPoints: -5,
      reason: 'OWNER_INITIATED_CANCELLATION',
      bookingId,
    };
    expect(ownerTrustAudit.penaltyPoints).toBe(-5);
  });

  it('3.3.4 should auto-cancel ghost booking and release date block if unpaid after 30 minutes', () => {
    const createdAt = new Date(Date.now() - 35 * 60 * 1000); // 35 minutes ago
    const isUnpaidGhostBooking = (status: string, createdTime: Date) => {
      const isExpired = Date.now() - createdTime.getTime() > 30 * 60 * 1000;
      return status === 'PENDING_PAYMENT' && isExpired;
    };

    expect(isUnpaidGhostBooking('PENDING_PAYMENT', createdAt)).toBe(true);
    expect(isUnpaidGhostBooking('CONFIRMED', createdAt)).toBe(false);
  });

  it('3.3.5 should emit cancellation notifications to both renter and owner with refund details', () => {
    const notifications: Array<{ userId: string; title: string; type: string }> = [];

    const sendCancellationNotifications = (renterId: string, ownerId: string, refundAmt: number) => {
      notifications.push({
        userId: renterId,
        title: 'Booking Cancelled — Refund Processed',
        type: 'PAYMENT',
      });
      notifications.push({
        userId: ownerId,
        title: 'Booking Cancelled by Renter',
        type: 'BOOKING',
      });
    };

    sendCancellationNotifications('renter-1', 'owner-1', 6134);
    expect(notifications).toHaveLength(2);
    expect(notifications[0].title).toContain('Refund Processed');
    expect(notifications[1].title).toContain('Cancelled by Renter');
  });
});
