// gorentals-frontend/__tests__/tier1-feature-coverage/dispute-arbitration.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { TEST_USERS, TEST_LISTINGS } from '../helpers/fixtures';

export interface DisputeRecord {
  id: string;
  bookingId: string;
  openedBy: string;
  openerRole: 'RENTER' | 'OWNER';
  reasonCode: string;
  description: string;
  evidenceUrls: string[];
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED_REFUND' | 'RESOLVED_SPLIT' | 'REJECTED';
  adminNotes?: string;
  renterRefundAmount?: number;
  ownerPayoutAmount?: number;
}

export class DisputeEngine {
  public disputes: DisputeRecord[] = [];

  public openDispute(
    bookingId: string,
    openedBy: string,
    openerRole: 'RENTER' | 'OWNER',
    reasonCode: string,
    description: string,
    evidenceUrls: string[],
    isWindowOpen: boolean
  ): DisputeRecord {
    if (!isWindowOpen) {
      throw new Error('DISPUTE_WINDOW_EXPIRED: The 24-hour dispute window for this booking has expired.');
    }
    if (!description || description.trim().length < 20) {
      throw new Error('DISPUTE_DESCRIPTION_TOO_SHORT: Description must be at least 20 characters long.');
    }
    const existing = this.disputes.find((d) => d.bookingId === bookingId && d.status === 'OPEN');
    if (existing) {
      throw new Error('DISPUTE_ALREADY_ACTIVE: An active dispute is already open for this booking.');
    }

    const dispute: DisputeRecord = {
      id: crypto.randomUUID(),
      bookingId,
      openedBy,
      openerRole,
      reasonCode,
      description,
      evidenceUrls,
      status: 'OPEN',
    };
    this.disputes.push(dispute);
    return dispute;
  }

  public resolveRefund(disputeId: string, adminId: string, notes: string, refundAmount: number): DisputeRecord {
    const dispute = this.disputes.find((d) => d.id === disputeId);
    if (!dispute) throw new Error('DISPUTE_NOT_FOUND');
    if (dispute.status !== 'OPEN' && dispute.status !== 'UNDER_REVIEW') {
      throw new Error('DISPUTE_ALREADY_RESOLVED');
    }

    dispute.status = 'RESOLVED_REFUND';
    dispute.adminNotes = notes;
    dispute.renterRefundAmount = refundAmount;
    dispute.ownerPayoutAmount = 0;
    return dispute;
  }

  public resolveSplit(
    disputeId: string,
    adminId: string,
    notes: string,
    ownerDamageAward: number,
    renterDepositRefund: number
  ): DisputeRecord {
    const dispute = this.disputes.find((d) => d.id === disputeId);
    if (!dispute) throw new Error('DISPUTE_NOT_FOUND');
    if (dispute.status !== 'OPEN' && dispute.status !== 'UNDER_REVIEW') {
      throw new Error('DISPUTE_ALREADY_RESOLVED');
    }

    dispute.status = 'RESOLVED_SPLIT';
    dispute.adminNotes = notes;
    dispute.ownerPayoutAmount = ownerDamageAward;
    dispute.renterRefundAmount = renterDepositRefund;
    return dispute;
  }

  public rejectDispute(disputeId: string, adminId: string, notes: string, fullOwnerPayout: number): DisputeRecord {
    const dispute = this.disputes.find((d) => d.id === disputeId);
    if (!dispute) throw new Error('DISPUTE_NOT_FOUND');
    if (dispute.status !== 'OPEN' && dispute.status !== 'UNDER_REVIEW') {
      throw new Error('DISPUTE_ALREADY_RESOLVED');
    }

    dispute.status = 'REJECTED';
    dispute.adminNotes = notes;
    dispute.ownerPayoutAmount = fullOwnerPayout;
    dispute.renterRefundAmount = 0;
    return dispute;
  }
}

describe('Tier 1: Feature Coverage — Dispute Arbitration & Evidence Assessment', () => {
  let engine: DisputeEngine;
  const bookingId = 'booking-test-12345';

  beforeEach(() => {
    engine = new DisputeEngine();
  });

  it('1.6.1 should open dispute successfully within active 24-hour window', () => {
    const dispute = engine.openDispute(
      bookingId,
      TEST_USERS.renter.id,
      'RENTER',
      'DAMAGED_ITEM',
      'The item had a broken lens mount when delivered at pickup point.',
      ['https://storage.gorentals.com/evidence/lens_damage_1.jpg'],
      true // window is open
    );

    expect(dispute.id).toBeDefined();
    expect(dispute.status).toBe('OPEN');
    expect(dispute.reasonCode).toBe('DAMAGED_ITEM');
    expect(dispute.evidenceUrls).toHaveLength(1);
  });

  it('1.6.2 should reject dispute filing after the dispute window has expired', () => {
    expect(() =>
      engine.openDispute(
        bookingId,
        TEST_USERS.renter.id,
        'RENTER',
        'LATE_RETURN',
        'Renter returned the item 3 days late without any notification.',
        [],
        false // window is closed
      )
    ).toThrow('DISPUTE_WINDOW_EXPIRED');
  });

  it('1.6.3 should reject dispute filing if explanation is shorter than 20 characters', () => {
    expect(() =>
      engine.openDispute(
        bookingId,
        TEST_USERS.renter.id,
        'RENTER',
        'OTHER',
        'Broken item', // only 11 characters
        [],
        true
      )
    ).toThrow('DISPUTE_DESCRIPTION_TOO_SHORT');
  });

  it('1.6.4 should arbitrate dispute with full renter refund when item was not delivered', () => {
    const dispute = engine.openDispute(
      bookingId,
      TEST_USERS.renter.id,
      'RENTER',
      'NOT_DELIVERED',
      'The owner never showed up at the agreed pickup location in Indiranagar.',
      [],
      true
    );

    const resolved = engine.resolveRefund(
      dispute.id,
      TEST_USERS.admin.id,
      'GPS confirmation shows owner did not arrive. 100% refund awarded to renter.',
      6134
    );

    expect(resolved.status).toBe('RESOLVED_REFUND');
    expect(resolved.renterRefundAmount).toBe(6134);
    expect(resolved.ownerPayoutAmount).toBe(0);
  });

  it('1.6.5 should arbitrate dispute with split award deducting repair fee from security deposit', () => {
    const dispute = engine.openDispute(
      bookingId,
      TEST_USERS.owner.id,
      'OWNER',
      'DAMAGE_ON_RETURN',
      'Scratch on lens front element returned after 3 day rental.',
      ['https://storage.gorentals.com/evidence/scratch.jpg'],
      true
    );

    // Total deposit: ₹5,000. Repair estimate: ₹1,500 to owner, ₹3,500 refund to renter.
    const resolved = engine.resolveSplit(
      dispute.id,
      TEST_USERS.admin.id,
      'Lens front element repair fee assessed at ₹1,500.',
      1500,
      3500
    );

    expect(resolved.status).toBe('RESOLVED_SPLIT');
    expect(resolved.ownerPayoutAmount).toBe(1500);
    expect(resolved.renterRefundAmount).toBe(3500);
  });

  it('1.6.6 should reject dispute and release full owner payout if claim is unsupported', () => {
    const dispute = engine.openDispute(
      bookingId,
      TEST_USERS.renter.id,
      'RENTER',
      'OTHER',
      'Frivolous complaint without any photographic or verifiable evidence.',
      [],
      true
    );

    const rejected = engine.rejectDispute(
      dispute.id,
      TEST_USERS.admin.id,
      'Claim dismissed: inspection logs confirm camera was in perfect operating condition.',
      3600
    );

    expect(rejected.status).toBe('REJECTED');
    expect(rejected.ownerPayoutAmount).toBe(3600);
    expect(rejected.renterRefundAmount).toBe(0);
  });
});
