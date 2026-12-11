import { describe, it, expect } from 'vitest';
import { format } from 'date-fns';
import { calculatePricing, ListingRates } from '@gorentals/booking-core/pricing';
import { getNextBlockedDateAfter, hasRangeConflict, UnavailableRange } from '@gorentals/booking-core/availability';

describe('Booking Core - Pricing Engine', () => {
  const mockRates: ListingRates = {
    selfDriveRatePaise: 300000,   // ₹3,000 / day
    withDriverRatePaise: 450000,  // ₹4,500 / day
    depositPaise: 500000,         // ₹5,000 refundable
    advancePct: 0.30,             // 30% advance
    minRentalDays: 1,
    gstRate: 0,
  };

  it('calculates correct self-drive breakdown for 3 days', () => {
    const pricing = calculatePricing('2026-06-01', '2026-06-04', 'SELF_DRIVE', mockRates);
    expect(pricing.days).toBe(3);
    expect(pricing.dailyRatePaise).toBe(300000);
    expect(pricing.baseRentalPaise).toBe(900000); // 3 * 3,000 = 9,000 (900000 paise)
    expect(pricing.platformFeePaise).toBe(45000);  // 5% of 900000 = 45000 paise
    expect(pricing.gstPaise).toBe(0);
    expect(pricing.tripTotalPaise).toBe(945000);  // 900000 + 45000 = 945000
    // 30% of 945000 = 283500; plus deposit 500000 = 783500
    expect(pricing.advanceDueTodayPaise).toBe(783500);
    expect(pricing.balanceAtHandoverPaise).toBe(661500); // 945000 - 283500 = 661500
    expect(pricing.depositPaise).toBe(500000);
  });

  it('calculates correct with-driver breakdown for 2 days', () => {
    const pricing = calculatePricing('2026-06-10', '2026-06-12', 'WITH_DRIVER', mockRates);
    expect(pricing.days).toBe(2);
    expect(pricing.dailyRatePaise).toBe(450000);
    expect(pricing.baseRentalPaise).toBe(900000); // 2 * 4,500 = 9,000 (900000 paise)
    expect(pricing.platformFeePaise).toBe(45000);
    expect(pricing.tripTotalPaise).toBe(945000);
  });
});

describe('Booking Core - Availability & Range Barriers', () => {
  const mockUnavailable: UnavailableRange[] = [
    { start_date: '2026-06-10', end_date: '2026-06-15', reason: 'BOOKED' }, // audit-date-safe: static fixture
    { start_date: '2026-06-20', end_date: '2026-06-22', reason: 'OWNER_BLOCKED' }, // audit-date-safe: static fixture
  ];

  it('identifies the earliest blocked barrier strictly after start date', () => {
    const startDate = new Date('2026-06-05'); // audit-date-safe: static fixture
    const barrier = getNextBlockedDateAfter(startDate, mockUnavailable);
    expect(format(barrier!, 'yyyy-MM-dd')).toBe('2026-06-10');
  });

  it('returns null if there are no blocked dates after start date', () => {
    const startDate = new Date('2026-06-25'); // audit-date-safe: static fixture
    const barrier = getNextBlockedDateAfter(startDate, mockUnavailable);
    expect(barrier).toBeNull();
  });

  it('detects range conflict when booking overlaps blocked dates', () => {
    const conflict = hasRangeConflict(new Date('2026-06-08'), new Date('2026-06-12'), mockUnavailable);
    expect(conflict).toBe(true);
  });

  it('detects no conflict when booking range is completely free', () => {
    const conflict = hasRangeConflict(new Date('2026-06-01'), new Date('2026-06-05'), mockUnavailable);
    expect(conflict).toBe(false);
  });
});
