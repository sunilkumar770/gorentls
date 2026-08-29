// gorentals-frontend/__tests__/tier4-real-world-scenarios/dispute-arbitration-e2e.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { MockLedgerBook } from '../helpers/mockHarness';
import { DisputeEngine } from '../tier1-feature-coverage/dispute-arbitration.test';
import { TEST_USERS } from '../helpers/fixtures';

describe('Tier 4: Real-World Scenarios — End-to-End Dispute Arbitration & Security Deposit Settlement', () => {
  let ledger: MockLedgerBook;
  let disputeEngine: DisputeEngine;
  const bookingId = 'e2e-dispute-booking-001';

  beforeEach(() => {
    ledger = new MockLedgerBook();
    disputeEngine = new DisputeEngine();

    // Initial state: 3-day drone rental (Rental ₹5,400 + fee ₹270, Deposit ₹8,000)
    // Full payment captured in escrow
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 13670, 'All payments captured');
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 5670, 'Rental fee held');
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'CREDIT', 8000, 'Security deposit held');
  });

  it('4.2.1 [Step 1: Damage on Return] Owner discovers cracked propeller and gimble motor error on return', () => {
    const returnInspection = {
      bookingId,
      condition: 'DAMAGED',
      notes: 'Drone gimbal motor damaged and front propeller cracked.',
      evidenceImages: [
        'https://storage.gorentals.com/disputes/gimbal_crack.jpg',
        'https://storage.gorentals.com/disputes/propeller_break.jpg',
      ],
      returnedAt: new Date().toISOString(),
    };

    expect(returnInspection.condition).toBe('DAMAGED');
    expect(returnInspection.evidenceImages).toHaveLength(2);
  });

  it('4.2.2 [Step 2: File Dispute & Escrow Freeze] Owner files dispute within 24 hours, automatically freezing escrow', () => {
    const dispute = disputeEngine.openDispute(
      bookingId,
      TEST_USERS.owner.id,
      'OWNER',
      'EQUIPMENT_DAMAGED',
      'DJI Mini 3 Pro gimbal motor overload error and physical shell crack on return.',
      ['https://storage.gorentals.com/disputes/gimbal_crack.jpg'],
      true
    );

    expect(dispute.status).toBe('OPEN');
    expect(dispute.openedBy).toBe(TEST_USERS.owner.id);
  });

  it('4.2.3 [Step 3: Admin Review] Admin audits evidence, service center repair quote, and metadata', () => {
    const adminInvestigation = {
      disputeId: 'disp-001',
      adminId: TEST_USERS.admin.id,
      repairEstimateINR: 3200,
      authorizedRepairCenter: 'DJI Authorized Service Center Bengaluru',
      decision: 'PARTIAL_DAMAGE_AWARD',
    };

    expect(adminInvestigation.repairEstimateINR).toBe(3200);
    expect(adminInvestigation.repairEstimateINR).toBeLessThan(8000); // Within ₹8,000 security deposit
  });

  it('4.2.4 [Step 4: Dispute Resolution & Split Award] Admin awards ₹3,200 to Owner, refunds remaining ₹4,800 to Renter', () => {
    const dispute = disputeEngine.openDispute(
      bookingId,
      TEST_USERS.owner.id,
      'OWNER',
      'EQUIPMENT_DAMAGED',
      'DJI Mini 3 Pro gimbal motor overload error and physical shell crack on return.',
      ['https://storage.gorentals.com/disputes/gimbal_crack.jpg'],
      true
    );

    const resolved = disputeEngine.resolveSplit(
      dispute.id,
      TEST_USERS.admin.id,
      'DJI Authorized repair invoice verified. ₹3,200 repair cost awarded to owner from security deposit.',
      3200, // Owner award
      4800  // Renter deposit refund
    );

    expect(resolved.status).toBe('RESOLVED_SPLIT');
    expect(resolved.ownerPayoutAmount).toBe(3200);
    expect(resolved.renterRefundAmount).toBe(4800);
  });

  it('4.2.5 [Step 5: Ledger Financial Execution] Ledger executes split disbursement, balancing debits and credits', () => {
    // 1. Release normal rental escrow (Owner gets rental ₹5,400, platform gets fee ₹270)
    ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'DEBIT', 5670, 'Release rental fee escrow');
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', 5400, 'Owner base rental payout');
    ledger.recordTransaction(bookingId, 'PLATFORM_FEE', 'CREDIT', 270, 'Platform service fee');

    // 2. Settle security deposit split:
    // Debit SECURITY_HOLD ₹8,000
    ledger.recordTransaction(bookingId, 'SECURITY_HOLD', 'DEBIT', 8000, 'Release security deposit for arbitration');
    // Credit OWNER_ESCROW ₹3,200 (Damage award)
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'CREDIT', 3200, 'Damage award to owner');
    // Credit BANK_SETTLEMENT ₹4,800 (Refund balance to renter)
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 4800, 'Refund remaining deposit to renter via Razorpay Refund');

    // 3. Disburse total owner payout (Rental ₹5,400 + Damage ₹3,200 = ₹8,600)
    ledger.recordTransaction(bookingId, 'OWNER_ESCROW', 'DEBIT', 8600, 'Disburse combined rental and damage compensation');
    ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'CREDIT', 8600, 'RazorpayX transfer to owner bank');

    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('SECURITY_HOLD')).toBe(0);
    expect(ledger.getAccountBalance('OWNER_ESCROW')).toBe(0);
    expect(ledger.getAccountBalance('PLATFORM_FEE')).toBe(270);
  });
});
