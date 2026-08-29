// gorentals-frontend/__tests__/tier2-boundary-corner-cases/date-overlap-boundary.test.ts
import { describe, it, expect } from 'vitest';
import { isDateRangeOverlapping } from '../helpers/mockHarness';

describe('Tier 2: Boundary & Corner Cases — Booking Date Boundaries & Collisions', () => {
  // Base confirmed booking: June 10, 2026 to June 15, 2026
  const existingStart = '2026-06-10T10:00:00.000Z';
  const existingEnd = '2026-06-15T18:00:00.000Z';

  it('2.1.1 should detect identical date range collision as overlapping', () => {
    const candidateStart = '2026-06-10T10:00:00.000Z';
    const candidateEnd = '2026-06-15T18:00:00.000Z';

    const overlaps = isDateRangeOverlapping(candidateStart, candidateEnd, existingStart, existingEnd);
    expect(overlaps).toBe(true);
  });

  it('2.1.2 should detect overlapping candidate that encloses the existing booking interval', () => {
    // Candidate starts before and ends after existing booking
    const candidateStart = '2026-06-08T00:00:00.000Z';
    const candidateEnd = '2026-06-18T00:00:00.000Z';

    const overlaps = isDateRangeOverlapping(candidateStart, candidateEnd, existingStart, existingEnd);
    expect(overlaps).toBe(true);
  });

  it('2.1.3 should detect overlapping candidate completely inside the existing booking interval', () => {
    // Candidate is inside existing booking (June 11 to June 13)
    const candidateStart = '2026-06-11T00:00:00.000Z';
    const candidateEnd = '2026-06-13T00:00:00.000Z';

    const overlaps = isDateRangeOverlapping(candidateStart, candidateEnd, existingStart, existingEnd);
    expect(overlaps).toBe(true);
  });

  it('2.1.4 should detect overlapping candidate that starts before and ends inside existing booking', () => {
    // Candidate: June 08 to June 12
    const candidateStart = '2026-06-08T00:00:00.000Z';
    const candidateEnd = '2026-06-12T00:00:00.000Z';

    const overlaps = isDateRangeOverlapping(candidateStart, candidateEnd, existingStart, existingEnd);
    expect(overlaps).toBe(true);
  });

  it('2.1.5 should detect overlapping candidate that starts inside and ends after existing booking', () => {
    // Candidate: June 13 to June 18
    const candidateStart = '2026-06-13T00:00:00.000Z';
    const candidateEnd = '2026-06-18T00:00:00.000Z';

    const overlaps = isDateRangeOverlapping(candidateStart, candidateEnd, existingStart, existingEnd);
    expect(overlaps).toBe(true);
  });

  it('2.1.6 should allow contiguous, non-overlapping adjacent bookings (same-day handover boundary)', () => {
    // Booking A ends June 10 at 10:00 AM, Booking B starts June 10 at 10:00 AM
    const adjacentBeforeStart = '2026-06-05T10:00:00.000Z';
    const adjacentBeforeEnd = '2026-06-10T10:00:00.000Z';

    const overlapsBefore = isDateRangeOverlapping(adjacentBeforeStart, adjacentBeforeEnd, existingStart, existingEnd);
    expect(overlapsBefore).toBe(false);

    // Booking C starts June 15 at 18:00 PM, ends June 20 at 18:00 PM
    const adjacentAfterStart = '2026-06-15T18:00:00.000Z';
    const adjacentAfterEnd = '2026-06-20T18:00:00.000Z';

    const overlapsAfter = isDateRangeOverlapping(adjacentAfterStart, adjacentAfterEnd, existingStart, existingEnd);
    expect(overlapsAfter).toBe(false);
  });
});
