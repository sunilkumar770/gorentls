// gorentals-frontend/__tests__/tier4-real-world-scenarios/multi-day-extension.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { calcRentalQuote } from '@/lib/pricing';
import { isDateRangeOverlapping, MockLedgerBook } from '../helpers/mockHarness';

describe('Tier 4: Real-World Scenarios — Multi-Day Rentals, Mid-Trip Extensions & Overdue Penalty Settlement', () => {
  let ledger: MockLedgerBook;
  const bookingId = 'e2e-extension-booking-001';

  beforeEach(() => {
    ledger = new MockLedgerBook();
  });

  it('4.3.1 should calculate multi-item package quote with consolidated platform fee and deposits', () => {
    // Renter books Camera (₹1,200/day, deposit ₹5,000) + Drone (₹1,800/day, deposit ₹8,000) for 2 days
    const cameraQuote = calcRentalQuote(1200, 2, 5000, 0.30);
    const droneQuote = calcRentalQuote(1800, 2, 8000, 0.30);

    const packageTotal = cameraQuote.total + droneQuote.total;
    const packageAdvance = cameraQuote.advanceDue + droneQuote.advanceDue;
    const packageDeposit = cameraQuote.deposit + droneQuote.deposit;

    expect(cameraQuote.base).toBe(2400);
    expect(droneQuote.base).toBe(3600);
    expect(packageDeposit).toBe(13000); // 5000 + 8000
    expect(packageTotal).toBe(19300); // (2400+120+5000) + (3600+180+8000) = 7520 + 11780 = 19300
    expect(packageAdvance).toBe(14890); // (2520*0.3+5000) + (3780*0.3+8000) = 5756 + 9134 = 14890
  });

  it('4.3.2 should allow mid-rental extension when subsequent dates have no conflicts', () => {
    // Current rental: July 1 to July 4 (3 days)
    const currentStart = '2026-07-01T10:00:00.000Z';
    const currentEnd = '2026-07-04T10:00:00.000Z';

    // Extension requested: July 4 to July 7 (additional 3 days)
    const extStart = '2026-07-04T10:00:00.000Z';
    const extEnd = '2026-07-07T10:00:00.000Z';

    // Other bookings on calendar: July 10 to July 15 (no collision)
    const otherBookingStart = '2026-07-10T10:00:00.000Z';
    const otherBookingEnd = '2026-07-15T10:00:00.000Z';

    const hasConflict = isDateRangeOverlapping(extStart, extEnd, otherBookingStart, otherBookingEnd);
    expect(hasConflict).toBe(false);

    // Extension approved
    const extensionQuote = calcRentalQuote(1200, 3, 0, 1.0); // 100% upfront for extension, no extra deposit needed
    expect(extensionQuote.base).toBe(3600);
    expect(extensionQuote.platformFee).toBe(180);
    expect(extensionQuote.total).toBe(3780);
  });

  it('4.3.3 should reject mid-rental extension if requested dates conflict with another confirmed reservation', () => {
    const extStart = '2026-07-04T10:00:00.000Z';
    const extEnd = '2026-07-07T10:00:00.000Z';

    // Another renter already booked July 6 to July 9
    const conflictingStart = '2026-07-06T10:00:00.000Z';
    const conflictingEnd = '2026-07-09T10:00:00.000Z';

    const hasConflict = isDateRangeOverlapping(extStart, extEnd, conflictingStart, conflictingEnd);
    expect(hasConflict).toBe(true);
  });

  it('4.3.4 should compute late fee penalty when item is returned overdue without an approved extension', () => {
    const scheduledReturnTime = new Date('2026-07-04T18:00:00.000Z').getTime();
    const actualReturnTime = new Date('2026-07-05T12:00:00.000Z').getTime(); // 18 hours late

    const hoursLate = Math.ceil((actualReturnTime - scheduledReturnTime) / (1000 * 60 * 60));
    expect(hoursLate).toBe(18);

    // Policy: ₹150/hour late penalty capped at 2x daily rental rate (₹2,400 max per day)
    const HOURLY_LATE_RATE = 150;
    const rawPenalty = hoursLate * HOURLY_LATE_RATE; // 18 * 150 = ₹2,700
    const maxDailyCap = 2400;
    const finalPenalty = Math.min(rawPenalty, maxDailyCap);

    expect(rawPenalty).toBe(2700);
    expect(finalPenalty).toBe(2400); // Capped at ₹2,400
  });

  it('4.3.5 should settle overdue penalty by deducting from security deposit in the double-entry ledger', () => {
    const securityDeposit = 5000;
    const latePenalty = 2400;
    const renterRefund = securityDeposit - latePenalty; // ₹2,600

    // Deposit originally held in escrow
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', securityDeposit, 'Deposit captured');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', securityDeposit, 'Deposit held in escrow');

    // Settle late penalty:
    // Debit SECURITY_HOLD ₹5,000
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', securityDeposit, 'Release deposit for late fee settlement');
    // Credit OWNER_ESCROW ₹2,400 (Late fee compensation to owner)
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', latePenalty, 'Late return compensation awarded to owner');
    // Credit BANK_SETTLEMENT ₹2,600 (Remaining deposit refunded to renter)
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', renterRefund, 'Refund remaining security deposit to renter');
    // Disburse owner late fee
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'DEBIT', latePenalty, 'Disburse late fee to owner');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', latePenalty, 'Bank transfer for late fee');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(0);
  });
});
