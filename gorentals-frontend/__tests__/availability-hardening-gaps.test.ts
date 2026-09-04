import { describe, it, expect, vi, beforeEach } from 'vitest';
import { 
  CANONICAL_ACTIVE_BOOKING_STATUSES, 
  isCanonicalActiveStatus 
} from '@/constants/bookingStatus';
import { 
  getTodayIST, 
  isDateInPastIST, 
  isDateActiveOrFutureIST,
  IST_TIMEZONE 
} from '@/utils/dateIST';

describe('Availability Command Center Hardening Pass: Gaps & Invariants', () => {
  describe('GAP 1: Status Set Single Source of Truth', () => {
    it('defines canonical active statuses covering confirmed, in-progress, in-use, and returned', () => {
      expect(CANONICAL_ACTIVE_BOOKING_STATUSES).toContain('CONFIRMED');
      expect(CANONICAL_ACTIVE_BOOKING_STATUSES).toContain('IN_PROGRESS');
      expect(CANONICAL_ACTIVE_BOOKING_STATUSES).toContain('IN_USE');
      expect(CANONICAL_ACTIVE_BOOKING_STATUSES).toContain('RETURNED');
    });

    it('validates canonical active status predicate correctly', () => {
      expect(isCanonicalActiveStatus('confirmed')).toBe(true);
      expect(isCanonicalActiveStatus('CONFIRMED')).toBe(true);
      expect(isCanonicalActiveStatus('IN_USE')).toBe(true);
      expect(isCanonicalActiveStatus('RETURNED')).toBe(true);
      expect(isCanonicalActiveStatus('CANCELLED')).toBe(false);
      expect(isCanonicalActiveStatus('COMPLETED')).toBe(false);
      expect(isCanonicalActiveStatus('EXPIRED')).toBe(false);
      expect(isCanonicalActiveStatus(null)).toBe(false);
      expect(isCanonicalActiveStatus(undefined)).toBe(false);
    });
  });

  describe('GAP 4: IST Timezone (Asia/Kolkata) Pinning at Midnight Boundary', () => {
    it('pins date evaluation to Asia/Kolkata', () => {
      expect(IST_TIMEZONE).toBe('Asia/Kolkata');
    });

    it('simulates 2:00 AM IST on Sept 4, 2026 (which is Sept 3, 2026 20:30 UTC) and resolves to Sept 4', () => {
      // 2:00 AM IST on Sept 4, 2026 = Sept 3, 2026 20:30 UTC
      const dateAt2amIST = new Date('2026-09-03T20:30:00.000Z');
      
      // UTC representation is Sept 3
      expect(dateAt2amIST.toISOString().split('T')[0]).toBe('2026-09-03');

      // IST representation MUST BE Sept 4
      const todayIST = getTodayIST(dateAt2amIST);
      expect(todayIST).toBe('2026-09-04');

      // A booking ending on Sept 3, 2026 is EXPIRED at 2:00 AM IST on Sept 4
      expect(isDateInPastIST('2026-09-03', dateAt2amIST)).toBe(true);
      expect(isDateActiveOrFutureIST('2026-09-03', dateAt2amIST)).toBe(false);

      // A booking ending on Sept 4, 2026 is ACTIVE at 2:00 AM IST on Sept 4
      expect(isDateInPastIST('2026-09-04', dateAt2amIST)).toBe(false);
      expect(isDateActiveOrFutureIST('2026-09-04', dateAt2amIST)).toBe(true);
    });

    it('handles 11:59 PM IST boundary correctly', () => {
      // 11:59 PM IST on Sept 4, 2026 = 18:29 UTC on Sept 4, 2026
      const dateAt1159pmIST = new Date('2026-09-04T18:29:00.000Z');
      expect(getTodayIST(dateAt1159pmIST)).toBe('2026-09-04');
    });

    it('handles 00:01 AM IST boundary (1 minute past midnight IST) correctly', () => {
      // 00:01 AM IST on Sept 5, 2026 = 18:31 UTC on Sept 4, 2026
      const dateAt0001amIST = new Date('2026-09-04T18:31:00.000Z');
      expect(getTodayIST(dateAt0001amIST)).toBe('2026-09-05');
    });
  });

  describe('Invariant: Expired Bookings Elimination', () => {
    it('verifies that June 29-30 2026 is strictly past and cannot be active on Sept 4 2026', () => {
      const simulatedNow = new Date('2026-09-04T05:00:00.000Z'); // Sept 4, 2026 10:30 AM IST
      expect(isDateInPastIST('2026-06-30', simulatedNow)).toBe(true);
      expect(isDateActiveOrFutureIST('2026-06-30', simulatedNow)).toBe(false);
    });
  });
});
