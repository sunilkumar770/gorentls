/**
 * src/constants/bookingStatus.ts
 * Canonical source of truth for booking statuses across GoRentls.
 *
 * An active booking represents a live commitment that locks inventory on the calendar
 * and increments the owner's "Live Orders" metric.
 */

export const CANONICAL_ACTIVE_BOOKING_STATUSES = [
  'CONFIRMED',
  'IN_PROGRESS',
  'IN_USE',
  'RETURNED',
] as const;

export type CanonicalActiveBookingStatus = typeof CANONICAL_ACTIVE_BOOKING_STATUSES[number];

export function isCanonicalActiveStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return (CANONICAL_ACTIVE_BOOKING_STATUSES as readonly string[]).includes(status.toUpperCase());
}
