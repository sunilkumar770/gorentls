import { differenceInCalendarDays, parseISO } from 'date-fns';

export type RentalMode = 'SELF_DRIVE' | 'WITH_DRIVER';

export interface ListingRates {
  selfDriveRatePaise: number;
  withDriverRatePaise: number;
  depositPaise: number;
  advancePct: number; // e.g., 0.30
  minRentalDays: number;
  gstRate?: number;   // 0 in Phase 1
}

export interface PricingBreakdown {
  days: number;
  dailyRatePaise: number;
  baseRentalPaise: number;
  platformFeePaise: number;
  gstPaise: number;
  tripTotalPaise: number;       // Base + Fee + GST
  depositPaise: number;         // Refundable hold (displayed separately)
  advanceDueTodayPaise: number; // Advance % of Trip + Deposit
  balanceAtHandoverPaise: number;
}

export function calculatePricing(
  startDateIso: string,
  endDateIso: string,
  mode: RentalMode,
  rates: ListingRates
): PricingBreakdown {
  const days = Math.max(1, differenceInCalendarDays(parseISO(endDateIso), parseISO(startDateIso)));
  const dailyRatePaise = mode === 'WITH_DRIVER' ? rates.withDriverRatePaise : rates.selfDriveRatePaise;
  const baseRentalPaise = days * dailyRatePaise;
  const platformFeePaise = Math.round(baseRentalPaise * 0.05);
  const gstPaise = rates.gstRate ? Math.round(baseRentalPaise * rates.gstRate) : 0;
  const tripTotalPaise = baseRentalPaise + platformFeePaise + gstPaise;
  const tripAdvancePaise = Math.round(tripTotalPaise * rates.advancePct);
  const advanceDueTodayPaise = tripAdvancePaise + rates.depositPaise;
  const balanceAtHandoverPaise = tripTotalPaise - tripAdvancePaise;

  return {
    days,
    dailyRatePaise,
    baseRentalPaise,
    platformFeePaise,
    gstPaise,
    tripTotalPaise,
    depositPaise: rates.depositPaise,
    advanceDueTodayPaise,
    balanceAtHandoverPaise,
  };
}

export function computeTripAdvancePct(
  lockedBooking?: { advance_amount_paise?: number | null; deposit_paise?: number | null; total_trip_paise?: number | null } | null,
  listing?: { advance_pct?: number | null } | null
): number {
  const totalTripPaise = Number(lockedBooking?.total_trip_paise) || 0;
  if (totalTripPaise > 0 && lockedBooking?.advance_amount_paise !== undefined && lockedBooking?.advance_amount_paise !== null) {
    const advanceWithoutDepositPaise = Number(lockedBooking.advance_amount_paise) - Number(lockedBooking.deposit_paise ?? 0);
    const derived = Math.round((advanceWithoutDepositPaise / totalTripPaise) * 100) / 100;
    if (derived > 0) return derived;
  }
  return Number(listing?.advance_pct) || 0.20;
}

