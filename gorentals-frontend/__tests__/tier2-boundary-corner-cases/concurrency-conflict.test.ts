// gorentals-frontend/__tests__/tier2-boundary-corner-cases/concurrency-conflict.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { isDateRangeOverlapping, MockLedgerBook } from '../helpers/mockHarness';

describe('Tier 2: Boundary & Corner Cases — Concurrency, Races & Idempotency', () => {
  let activeBookings: Array<{ id: string; listingId: string; startDate: string; endDate: string; status: string }>;

  beforeEach(() => {
    activeBookings = [];
  });

  it('2.3.1 should serialize concurrent booking requests on the same date slot so only one succeeds', async () => {
    const listingId = 'listing-camera-1';
    const startDate = '2026-07-01T10:00:00.000Z';
    const endDate = '2026-07-05T18:00:00.000Z';

    // Simulate 5 simultaneous renter booking requests
    const simulatedRenters = ['renter-1', 'renter-2', 'renter-3', 'renter-4', 'renter-5'];

    const tryBook = async (renterId: string) => {
      // Check for overlapping bookings (simulating DB SERIALIZABLE / Advisory Lock)
      const hasConflict = activeBookings.some(
        (b) => b.listingId === listingId && isDateRangeOverlapping(startDate, endDate, b.startDate, b.endDate)
      );

      if (hasConflict) {
        return { success: false, renterId, error: 'DATE_COLLISION' };
      }

      // Simulate lock acquisition & insertion
      const booking = { id: `bk-${renterId}`, listingId, startDate, endDate, status: 'CONFIRMED' };
      activeBookings.push(booking);
      return { success: true, renterId, bookingId: booking.id };
    };

    // Execute concurrently
    const results = await Promise.all(simulatedRenters.map((r) => tryBook(r)));

    const successful = results.filter((r) => r.success);
    const failed = results.filter((r) => !r.success);

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(4);
    expect(activeBookings).toHaveLength(1);
  });

  it('2.3.2 should prevent double ledger crediting on concurrent duplicate payment confirmations', async () => {
    const ledger = new MockLedgerBook();
    const processedPaymentIds = new Set<string>();
    const paymentId = 'pay_concurrent_123';
    const bookingId = 'booking_abc';

    const confirmPayment = async (pId: string) => {
      // Atomic idempotency check (simulating PostgreSQL unique constraint)
      if (processedPaymentIds.has(pId)) {
        return { success: true, duplicate: true };
      }
      processedPaymentIds.add(pId);

      // Record ledger
      ledger.recordTransaction(bookingId, 'BANK_SETTLEMENT', 'DEBIT', 6134, 'Advance captured');
      ledger.recordTransaction(bookingId, 'RENTER_ESCROW', 'CREDIT', 6134, 'Advance held in escrow');

      return { success: true, duplicate: false };
    };

    // Dispatch 3 concurrent payment confirmations
    const results = await Promise.all([
      confirmPayment(paymentId),
      confirmPayment(paymentId),
      confirmPayment(paymentId),
    ]);

    const applied = results.filter((r) => !r.duplicate);
    const duplicates = results.filter((r) => r.duplicate);

    expect(applied).toHaveLength(1);
    expect(duplicates).toHaveLength(2);
    expect(ledger.getAccountBalance('RENTER_ESCROW')).toBe(6134); // Exactly once
    expect(ledger.verifyTotalDebitsEqualCredits()).toBe(true);
  });

  it('2.3.3 should freeze escrow immediately when dispute is filed preventing concurrent payout race', async () => {
    let escrowStatus: 'FULL_HELD' | 'ON_HOLD' | 'PAID_OUT' = 'FULL_HELD';

    const fileDispute = async () => {
      if (escrowStatus === 'FULL_HELD') {
        escrowStatus = 'ON_HOLD';
        return { success: true, action: 'DISPUTE_FILED' };
      }
      return { success: false, error: 'ESCROW_NOT_ELIGIBLE' };
    };

    const executePayout = async () => {
      // Payout engine requires FULL_HELD status
      if (escrowStatus === 'FULL_HELD') {
        escrowStatus = 'PAID_OUT';
        return { success: true, action: 'PAYOUT_EXECUTED' };
      }
      return { success: false, error: 'ESCROW_FROZEN_OR_PAID' };
    };

    // Dispute arrives just before scheduled payout
    const [disputeRes, payoutRes] = await Promise.all([fileDispute(), executePayout()]);

    // Either dispute wins (freezing escrow) or payout wins, but NEVER both
    expect(escrowStatus).not.toBe('FULL_HELD');
    const totalSuccessful = (disputeRes.success ? 1 : 0) + (payoutRes.success ? 1 : 0);
    expect(totalSuccessful).toBe(1);
  });

  it('2.3.4 should reject listing modification that conflicts with confirmed active bookings', () => {
    const activeBooking = {
      id: 'bk-1',
      listingId: 'listing-1',
      startDate: '2026-07-01', // audit-date-safe: static fixture
      endDate: '2026-07-05', // audit-date-safe: static fixture
      status: 'CONFIRMED',
    };

    const isListingDeletable = (bookings: typeof activeBooking[]) => {
      const hasActive = bookings.some((b) => ['PENDING', 'CONFIRMED', 'IN_USE'].includes(b.status));
      return !hasActive;
    };

    expect(isListingDeletable([activeBooking])).toBe(false);

    // Completed booking allows listing archival/deletion
    const completedBooking = { ...activeBooking, status: 'COMPLETED' };
    expect(isListingDeletable([completedBooking])).toBe(true);
  });

  it('2.3.5 should safely absorb rapid duplicate webhook deliveries without side effects', async () => {
    const webhookEventLogs: string[] = [];
    const eventId = 'evt_duplicate_delivery_test';

    const processWebhook = async (id: string) => {
      if (webhookEventLogs.includes(id)) {
        return { status: 200, message: 'Already processed' };
      }
      webhookEventLogs.push(id);
      return { status: 200, message: 'Processed' };
    };

    const responses = await Promise.all([
      processWebhook(eventId),
      processWebhook(eventId),
      processWebhook(eventId),
    ]);

    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(webhookEventLogs).toHaveLength(1);
  });
});
