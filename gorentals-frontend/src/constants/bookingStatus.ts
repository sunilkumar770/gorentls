/**
 * src/constants/bookingStatus.ts
 * Canonical source of truth for booking statuses across GoRentls.
 *
 * An active booking represents a live commitment that locks inventory on the calendar
 * and increments the owner's "Live Orders" / "Active Rentals" metric.
 * PENDING / manual-review bookings require owner action and are NOT active or confirmed revenue.
 */

export const CANONICAL_ACTIVE_BOOKING_STATUSES = [
  'CONFIRMED',
  'IN_PROGRESS',
  'IN_USE',
  'RETURNED',
] as const;

export type CanonicalActiveBookingStatus = typeof CANONICAL_ACTIVE_BOOKING_STATUSES[number];

export const CANONICAL_PENDING_REVIEW_STATUSES = [
  'PENDING',
  'PENDING_OWNER_REVIEW',
] as const;

export type CanonicalPendingReviewStatus = typeof CANONICAL_PENDING_REVIEW_STATUSES[number];

export const CANONICAL_BOOKING_STATUSES = [
  'PENDING',
  'PENDING_OWNER_REVIEW',
  'PENDING_PAYMENT',
  'CONFIRMED',
  'IN_PROGRESS',
  'IN_USE',
  'RETURNED',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'PAYMENT_FAILED',
  'NO_SHOW',
  'DISPUTED',
] as const;

export type CanonicalBookingStatus = typeof CANONICAL_BOOKING_STATUSES[number];

export interface StatusMeta {
  label: string;
  badgeVariant: 'warning' | 'info' | 'success' | 'danger' | 'neutral';
  ownerDescription: string;
  renterDescription: string;
  actionRequired?: boolean;
}

export const BOOKING_STATUS_MAP: Record<string, StatusMeta> = {
  PENDING: {
    label: 'Action Required',
    badgeVariant: 'warning',
    ownerDescription: 'Awaiting your decision — accept or decline request',
    renterDescription: 'Awaiting owner review and acceptance',
    actionRequired: true,
  },
  PENDING_OWNER_REVIEW: {
    label: 'Action Required',
    badgeVariant: 'warning',
    ownerDescription: 'Awaiting your decision — accept or decline request',
    renterDescription: 'Awaiting owner review and acceptance',
    actionRequired: true,
  },
  PENDING_PAYMENT: {
    label: 'Payment Pending',
    badgeVariant: 'neutral',
    ownerDescription: 'Renter checkout in progress',
    renterDescription: 'Please complete payment to send booking request',
    actionRequired: false,
  },
  CONFIRMED: {
    label: 'Awaiting Handover',
    badgeVariant: 'info',
    ownerDescription: 'Booking confirmed & dates reserved — collect handover balance directly at handover',
    renterDescription: 'Booking confirmed — prepare direct balance for owner handover',
    actionRequired: true,
  },
  IN_PROGRESS: {
    label: 'In Use',
    badgeVariant: 'success',
    ownerDescription: 'Rental in progress — vehicle handed over and on trip with renter',
    renterDescription: 'Active trip — enjoy your journey',
    actionRequired: false,
  },
  IN_USE: {
    label: 'In Use',
    badgeVariant: 'success',
    ownerDescription: 'Rental in progress — vehicle handed over and on trip with renter',
    renterDescription: 'Active trip — enjoy your journey',
    actionRequired: false,
  },
  RETURNED: {
    label: 'Returned — Verification Needed',
    badgeVariant: 'warning',
    ownerDescription: 'Vehicle returned — inspect condition and odometer reading to complete booking and release escrow payout',
    renterDescription: 'Vehicle returned — operator is verifying condition to finalize trip',
    actionRequired: true,
  },
  COMPLETED: {
    label: 'Completed',
    badgeVariant: 'success',
    ownerDescription: 'Rental completed and funds disbursed',
    renterDescription: 'Rental completed — thank you for renting',
    actionRequired: false,
  },
  CANCELLED: {
    label: 'Cancelled',
    badgeVariant: 'neutral',
    ownerDescription: 'Booking cancelled',
    renterDescription: 'Booking cancelled and refund processed',
    actionRequired: false,
  },
  REJECTED: {
    label: 'Declined',
    badgeVariant: 'danger',
    ownerDescription: 'You declined this booking request',
    renterDescription: 'Booking request was declined by owner',
    actionRequired: false,
  },
  EXPIRED: {
    label: 'Expired',
    badgeVariant: 'neutral',
    ownerDescription: 'Request expired without confirmation',
    renterDescription: 'Request expired',
    actionRequired: false,
  },
  PAYMENT_FAILED: {
    label: 'Payment Failed',
    badgeVariant: 'danger',
    ownerDescription: 'Payment processing failed',
    renterDescription: 'Payment failed — please try again',
    actionRequired: false,
  },
  NO_SHOW: {
    label: 'No Show',
    badgeVariant: 'danger',
    ownerDescription: 'Renter did not appear for handover',
    renterDescription: 'Handover missed',
    actionRequired: false,
  },
  DISPUTED: {
    label: 'Disputed',
    badgeVariant: 'danger',
    ownerDescription: 'Dispute opened — escrow balance frozen',
    renterDescription: 'Dispute opened — support team reviewing',
    actionRequired: true,
  },
};

export function getStatusMeta(status: string | null | undefined): StatusMeta {
  if (!status) {
    return {
      label: 'Unknown',
      badgeVariant: 'neutral',
      ownerDescription: 'Status unknown',
      renterDescription: 'Status unknown',
    };
  }
  const key = status.toUpperCase().trim();
  return (
    BOOKING_STATUS_MAP[key] || {
      label: key.replace(/_/g, ' '),
      badgeVariant: 'neutral',
      ownerDescription: `Status: ${key}`,
      renterDescription: `Status: ${key}`,
    }
  );
}

export function isPendingReviewStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  const upper = status.toUpperCase().trim();
  return (CANONICAL_PENDING_REVIEW_STATUSES as readonly string[]).includes(upper);
}

export function isCanonicalActiveStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  const upper = status.toUpperCase().trim();
  return (CANONICAL_ACTIVE_BOOKING_STATUSES as readonly string[]).includes(upper);
}

export function isCompletedStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return status.toUpperCase().trim() === 'COMPLETED';
}

export function isCancelledStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  const upper = status.toUpperCase().trim();
  return upper === 'CANCELLED' || upper === 'REJECTED';
}

