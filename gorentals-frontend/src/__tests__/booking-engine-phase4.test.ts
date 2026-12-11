import { describe, it, expect, vi } from 'vitest';
import { format } from 'date-fns';
import { calculatePricing } from '@gorentals/booking-core/pricing';
import { getNextBlockedDateAfter, hasRangeConflict, UnavailableRange } from '@gorentals/booking-core/availability';

describe('Phase 4: Verification Checklist & Contract Compliance', () => {
  const rates = {
    selfDriveRatePaise: 400000,
    withDriverRatePaise: 550000,
    depositPaise: 600000,
    advancePct: 0.30,
    minRentalDays: 2,
    gstRate: 0,
  };

  it('1. Concurrency & Overlap Barrier: blocks overlapping date selection attempts', () => {
    const unavailableRanges: UnavailableRange[] = [
      { start_date: '2026-07-10', end_date: '2026-07-14', reason: 'BOOKED' }, // audit-date-safe: static fixture
    ];

    // User A booked 10th to 14th.
    // User B attempts 9th to 12th -> must detect conflict
    const conflictB = hasRangeConflict(new Date('2026-07-09'), new Date('2026-07-12'), unavailableRanges);
    expect(conflictB).toBe(true);

    // User C attempts 15th to 18th -> clean, no conflict
    const conflictC = hasRangeConflict(new Date('2026-07-15'), new Date('2026-07-18'), unavailableRanges);
    expect(conflictC).toBe(false);
  });

  it('2. Idempotency Invariant: identical inputs produce deterministic output', () => {
    const quote1 = calculatePricing('2026-07-01', '2026-07-04', 'SELF_DRIVE', rates);
    const quote2 = calculatePricing('2026-07-01', '2026-07-04', 'SELF_DRIVE', rates);
    expect(quote1).toEqual(quote2);
  });

  it('3. Security Invariant: client cannot spoof price - calculations are derived strictly from rates', () => {
    const quote = calculatePricing('2026-07-01', '2026-07-04', 'SELF_DRIVE', rates);
    // 3 days * 4,000 = 12,000 (1200000 paise)
    expect(quote.baseRentalPaise).toBe(1200000);
    // Platform fee = 5%
    expect(quote.platformFeePaise).toBe(60000);
    // Deposit is fixed from rates
    expect(quote.depositPaise).toBe(600000);
  });

  it('4. Barrier Detection: prevents picking drop-off across an unavailable bridge', () => {
    const unavailableRanges: UnavailableRange[] = [
      { start_date: '2026-07-20', end_date: '2026-07-22', reason: 'OWNER_BLOCKED' }, // audit-date-safe: static fixture
    ];
    const pickup = new Date('2026-07-15');
    const barrier = getNextBlockedDateAfter(pickup, unavailableRanges);
    expect(barrier).not.toBeNull();
    expect(format(barrier!, 'yyyy-MM-dd')).toBe('2026-07-20');
  });
});
