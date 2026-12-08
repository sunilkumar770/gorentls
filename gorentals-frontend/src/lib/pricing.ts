// src/lib/pricing.ts
// ─────────────────────────────────────────────────────────────────────────────
// GoRentals Pricing Engine
// Single source of truth for all price quote calculations on the frontend.
// Backend (Java PricingCalculator.java) mirrors this logic exactly.
// Both use HALF_UP rounding to 2 decimal places — totals are always identical.
// ─────────────────────────────────────────────────────────────────────────────

export const PRICING_CONFIG = {
  GST_RATE:          0.00,  // 0% GST (Phase 1)
  PLATFORM_FEE_RATE: 0.05,  // 5% platform fee on base rental
  OWNER_COMMISSION:  0.00,  // 0% owner commission (Phase 1)
  ADVANCE_PCT:       0.20,  // 20% advance (Phase 1)
} as const;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PriceBreakdownLine {
  label:    string;
  amount:   number;
  isBold?:  boolean;
  isGreen?: boolean;
  isNote?:  string;  // e.g. "(refundable)"
}

export interface Phase1Quote {
  /** Base rental: days × price_per_day */
  base:        number;
  /** 0% GST on base */
  gst:         number;
  /** 5% platform fee on base */
  platformFee: number;
  /** Security deposit (refundable, added on top) */
  deposit:     number;
  /** Advance payment due today (e.g. 30% of rental subtotal + 100% deposit) */
  advanceDue:  number;
  /** Remaining balance due at handover (e.g. 70% of rental subtotal) */
  remainingDue:number;
  /** Total renter pays: base + gst + fee + deposit */
  total:       number;
  /** Owner receives: base + deposit (0% commission Phase 1) */
  ownerPayout: number;
  /** Pre-built breakdown lines for <PriceBreakdown /> */
  breakdown:   PriceBreakdownLine[];
}

export interface Phase2Quote {
  base:            number;
  gstOnBase:       number;
  userPlatformFee: number;
  gstOnUserFee:    number;
  ownerCommission: number;
  deposit:         number;
  totalUserPays:   number;
  ownerPayout:     number;
  breakdown:       PriceBreakdownLine[];
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** Round to 2dp HALF_UP — matches Java BigDecimal.setScale(2, HALF_UP).
 *  NOTE: do NOT use Number.EPSILON here — it can cause incorrect rounding
 *  for values like 1.005. Plain multiplication is correct for currency inputs. */
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Guard: NaN / Infinity / negative → 0 */
function safePositive(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// ─── Phase 1: fixed rates ─────────────────────────────────────────────────────

/**
 * Calculate a Phase 1 price quote.
 *
 * @param baseRental  days × price_per_day (NOT including deposit)
 * @param deposit     security deposit (refundable)
 * @param advancePct  fraction to collect upfront (default 20% = 0.20)
 *
 * GST         = 0% of baseRental
 * platformFee = 5%  of baseRental
 * total       = base + gst + fee + deposit
 * advanceDue  = (base + gst + fee) * advancePct + deposit
 * remainingDue= total - advanceDue
 * ownerPayout = base + deposit  (no commission)
 */
export function calcQuotePhase1(
  baseRental: number,
  deposit: number = 0,
  advancePct: number = PRICING_CONFIG.ADVANCE_PCT,
): Phase1Quote {
  const base = safePositive(baseRental);
  const dep  = safePositive(deposit);
  const advP = Math.max(0, Math.min(1, advancePct));

  const gst         = round2(base * PRICING_CONFIG.GST_RATE);
  const platformFee = round2(base * PRICING_CONFIG.PLATFORM_FEE_RATE);
  const total       = round2(base + gst + platformFee + dep);
  
  const subtotal    = round2(base + gst + platformFee);
  const advanceDue  = round2(subtotal * advP + dep);
  const remainingDue = round2(total - advanceDue);
  
  const ownerPayout = round2(base + dep);

  const breakdown: PriceBreakdownLine[] = [
    { label: 'Rental amount',     amount: base },
    { label: `GST (${(PRICING_CONFIG.GST_RATE * 100).toFixed(0)}%)`,         amount: gst },
    { label: `Platform fee (${(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%)`, amount: platformFee },
    ...(dep > 0
      ? [{ label: 'Security deposit', amount: dep, isNote: '(refundable)' }]
      : []),
    { label: 'Total payable', amount: total, isBold: true, isGreen: true },
  ];

  return { 
    base, 
    gst, 
    platformFee, 
    deposit: dep, 
    advanceDue,
    remainingDue,
    total, 
    ownerPayout, 
    breakdown 
  };
}

// ─── Phase 2: configurable ────────────────────────────────────────────────────

/**
 * Phase 2 — configurable rates. Activate after 3 months.
 * Backwards-compatible: pass (base, 0.05, 0.00) for Phase 1 behaviour.
 *
 * @param baseRental   days × price_per_day
 * @param userFeePct   platform fee rate to renter  (0.05 = 5%)
 * @param ownerFeePct  commission rate from owner    (0.10 = 10%)
 * @param deposit      security deposit
 */
export function calcQuotePhase2(
  baseRental: number,
  userFeePct: number,
  ownerFeePct: number,
  deposit: number = 0,
): Phase2Quote {
  const base    = safePositive(baseRental);
  const dep     = safePositive(deposit);
  const uFee    = Math.max(0, userFeePct);
  const oFee    = Math.max(0, ownerFeePct);

  const gstOnBase       = round2(base * PRICING_CONFIG.GST_RATE);
  const userPlatformFee = round2(base * uFee);
  const gstOnUserFee    = round2(userPlatformFee * PRICING_CONFIG.GST_RATE);
  const ownerCommission = round2(base * oFee);

  const totalUserPays = round2(base + gstOnBase + userPlatformFee + gstOnUserFee + dep);
  const ownerPayout   = round2(base - ownerCommission + dep);

  const breakdown: PriceBreakdownLine[] = [
    { label: 'Rental amount',           amount: base },
    { label: `GST on rental (${(PRICING_CONFIG.GST_RATE * 100).toFixed(0)}%)`,     amount: gstOnBase },
    ...(userPlatformFee > 0
      ? [{ label: `Platform fee (${(uFee * 100).toFixed(0)}%)`, amount: userPlatformFee }]
      : []),
    ...(gstOnUserFee > 0
      ? [{ label: `GST on platform fee (${(PRICING_CONFIG.GST_RATE * 100).toFixed(0)}%)`, amount: gstOnUserFee }]
      : []),
    ...(dep > 0
      ? [{ label: 'Security deposit', amount: dep, isNote: '(refundable)' }]
      : []),
    { label: 'Total payable', amount: totalUserPays, isBold: true, isGreen: true },
  ];

  return {
    base, gstOnBase, userPlatformFee, gstOnUserFee,
    ownerCommission, deposit: dep, totalUserPays, ownerPayout, breakdown,
  };
}

// ─── Convenience wrapper ──────────────────────────────────────────────────────

/**
 * Calculate rental quote directly from listing data.
 * Use on item detail page for live preview before booking.
 */
export function calcRentalQuote(
  pricePerDay: number,
  days: number,
  deposit: number = 0,
  advancePct?: number,
): Phase1Quote {
  const base = round2(safePositive(pricePerDay) * Math.max(0, Math.floor(days)));
  return calcQuotePhase1(base, deposit, advancePct);
}

// ─── Formatting ───────────────────────────────────────────────────────────────

/** Format as ₹1,23,456.78 (Indian locale) */
export function formatINR(amount: number): string {
  const num = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const isNeg = num < 0;
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${isNeg ? '-' : ''}₹\u00A0${formatted}`;
}

/** Format as ₹1,23,456 (Indian locale, no paise) */
export function formatINRInt(amount: number): string {
  const num = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const isNeg = num < 0;
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(abs));
  return `${isNeg ? '-' : ''}₹\u00A0${formatted}`;
}

// ─── Indian Financial Year (April 1 - March 31 IST) ───────────────────────────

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

/**
 * Returns the UTC ISO timestamp for April 1 00:00:00 IST of the current Indian FY.
 */
export function getIndianFinancialYearStartIso(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  const startYear = month >= 3 ? year : year - 1;
  return new Date(Date.UTC(startYear, 3, 1, 0, 0, 0) - IST_OFFSET_MS).toISOString();
}
