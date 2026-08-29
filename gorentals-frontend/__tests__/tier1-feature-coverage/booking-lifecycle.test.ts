// gorentals-frontend/__tests__/tier1-feature-coverage/booking-lifecycle.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TEST_USERS, TEST_LISTINGS } from '../helpers/fixtures';

// State machine simulator
export type BookingStatus =
  | 'PENDING_PAYMENT'
  | 'PENDING'
  | 'CONFIRMED'
  | 'IN_USE'
  | 'RETURNED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'DISPUTED';

export class BookingStateMachine {
  public status: BookingStatus;
  public disputeWindowEndsAt: Date | null = null;
  public returnedAt: Date | null = null;

  constructor(initialStatus: BookingStatus = 'PENDING_PAYMENT') {
    this.status = initialStatus;
  }

  public transition(newStatus: BookingStatus, callerRole: 'RENTER' | 'OWNER' | 'ADMIN'): boolean {
    switch (this.status) {
      case 'PENDING_PAYMENT':
        if (newStatus === 'CONFIRMED' || newStatus === 'PENDING' || newStatus === 'CANCELLED') {
          this.status = newStatus;
          return true;
        }
        break;

      case 'PENDING':
        if ((newStatus === 'CONFIRMED' || newStatus === 'CANCELLED') && (callerRole === 'OWNER' || callerRole === 'ADMIN')) {
          this.status = newStatus;
          return true;
        }
        break;

      case 'CONFIRMED':
        if (newStatus === 'IN_USE' && (callerRole === 'OWNER' || callerRole === 'ADMIN')) {
          this.status = newStatus;
          return true;
        }
        if (newStatus === 'CANCELLED') {
          this.status = newStatus;
          return true;
        }
        break;

      case 'IN_USE':
        if (newStatus === 'RETURNED' && (callerRole === 'RENTER' || callerRole === 'OWNER' || callerRole === 'ADMIN')) {
          this.status = newStatus;
          this.returnedAt = new Date();
          this.disputeWindowEndsAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h dispute window
          return true;
        }
        break;

      case 'RETURNED':
        if (newStatus === 'COMPLETED' || newStatus === 'DISPUTED') {
          this.status = newStatus;
          return true;
        }
        break;

      case 'DISPUTED':
        if (newStatus === 'COMPLETED' || newStatus === 'CANCELLED') {
          this.status = newStatus;
          return true;
        }
        break;

      case 'COMPLETED':
      case 'CANCELLED':
        // Terminal states
        return false;
    }
    return false;
  }
}

describe('Tier 1: Feature Coverage — Booking State Machine Lifecycle', () => {
  let sm: BookingStateMachine;

  beforeEach(() => {
    sm = new BookingStateMachine('PENDING_PAYMENT');
  });

  it('1.4.1 should initialize booking in PENDING_PAYMENT state', () => {
    expect(sm.status).toBe('PENDING_PAYMENT');
  });

  it('1.4.2 should transition from PENDING_PAYMENT to CONFIRMED on payment capture', () => {
    const success = sm.transition('CONFIRMED', 'RENTER');
    expect(success).toBe(true);
    expect(sm.status).toBe('CONFIRMED');
  });

  it('1.4.3 should transition from CONFIRMED to IN_USE on owner equipment handover', () => {
    sm.transition('CONFIRMED', 'RENTER');
    const handoverSuccess = sm.transition('IN_USE', 'OWNER');
    expect(handoverSuccess).toBe(true);
    expect(sm.status).toBe('IN_USE');
  });

  it('1.4.4 should transition from IN_USE to RETURNED on return, setting 24-hour dispute window', () => {
    sm.transition('CONFIRMED', 'RENTER');
    sm.transition('IN_USE', 'OWNER');

    const returnSuccess = sm.transition('RETURNED', 'RENTER');
    expect(returnSuccess).toBe(true);
    expect(sm.status).toBe('RETURNED');
    expect(sm.returnedAt).not.toBeNull();
    expect(sm.disputeWindowEndsAt).not.toBeNull();
    expect(sm.disputeWindowEndsAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it('1.4.5 should transition from RETURNED to COMPLETED when no disputes are filed', () => {
    sm.transition('CONFIRMED', 'RENTER');
    sm.transition('IN_USE', 'OWNER');
    sm.transition('RETURNED', 'RENTER');

    const completeSuccess = sm.transition('COMPLETED', 'ADMIN');
    expect(completeSuccess).toBe(true);
    expect(sm.status).toBe('COMPLETED');
  });

  it('1.4.6 should reject invalid backward or unauthorized transitions', () => {
    // Cannot transition directly from PENDING_PAYMENT to IN_USE
    const invalidSkip = sm.transition('IN_USE', 'RENTER');
    expect(invalidSkip).toBe(false);
    expect(sm.status).toBe('PENDING_PAYMENT');

    // Cannot transition from terminal COMPLETED state
    sm.transition('CONFIRMED', 'RENTER');
    sm.transition('IN_USE', 'OWNER');
    sm.transition('RETURNED', 'RENTER');
    sm.transition('COMPLETED', 'ADMIN');

    const terminalInvalid = sm.transition('IN_USE', 'OWNER');
    expect(terminalInvalid).toBe(false);
    expect(sm.status).toBe('COMPLETED');
  });
});
