import { parseISO, isBefore, isAfter, isSameDay } from 'date-fns';

export interface UnavailableRange {
  start_date: string; // YYYY-MM-DD
  end_date: string;   // YYYY-MM-DD (inclusive)
  reason: 'BOOKED' | 'OWNER_BLOCKED';
}

/**
 * Finds the earliest blocked date strictly after startDate.
 * Used to disable any endDate that would bridge across an unavailable block.
 */
export function getNextBlockedDateAfter(
  startDate: Date,
  unavailableRanges: UnavailableRange[]
): Date | null {
  let earliest: Date | null = null;
  for (const range of unavailableRanges) {
    const blockStart = parseISO(range.start_date);
    if (isAfter(blockStart, startDate)) {
      if (!earliest || isBefore(blockStart, earliest)) {
        earliest = blockStart;
      }
    }
  }
  return earliest;
}

export function hasRangeConflict(
  startDate: Date,
  endDate: Date,
  unavailableRanges: UnavailableRange[]
): boolean {
  return unavailableRanges.some((range) => {
    const blockStart = parseISO(range.start_date);
    const blockEnd = parseISO(range.end_date);
    // Overlap check: startDate <= blockEnd && endDate > blockStart
    return (
      (isBefore(startDate, blockEnd) || isSameDay(startDate, blockEnd)) &&
      isAfter(endDate, blockStart)
    );
  });
}
