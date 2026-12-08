import { differenceInCalendarDays, parseISO } from 'date-fns';

export type RentalMode = 'SELF_DRIVE' | 'WITH_DRIVER';

export const CANONICAL_PRICING = {
  ADVANCE_PCT: 0.20,
  PLATFORM_FEE_RATE: 0.05,
  OWNER_COMMISSION_RATE: 0.00,
  GST_RATE: 0.00,
} as const;

export interface ListingRates {
  selfDriveRatePaise: number;
  withDriverRatePaise: number;
  depositPaise: number;
  advancePct: number; // Canonical Phase 1 default: 0.20 (20%)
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
  const platformFeePaise = Math.round(baseRentalPaise * CANONICAL_PRICING.PLATFORM_FEE_RATE);
  const gstRate = rates.gstRate ?? CANONICAL_PRICING.GST_RATE;
  const gstPaise = gstRate ? Math.round(baseRentalPaise * gstRate) : 0;
  const tripTotalPaise = baseRentalPaise + platformFeePaise + gstPaise;
  const advancePct = Number.isFinite(rates.advancePct) && rates.advancePct > 0
    ? rates.advancePct
    : CANONICAL_PRICING.ADVANCE_PCT;
  const tripAdvancePaise = Math.round(tripTotalPaise * advancePct);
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
  return Number(listing?.advance_pct) || CANONICAL_PRICING.ADVANCE_PCT;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the Indian Financial Year (April 1 - March 31 IST) as "YYYY-YYYY".
 */
export function getIndianFinancialYear(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth(); // 0=Jan, 3=Apr
  const startYear = month >= 3 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

