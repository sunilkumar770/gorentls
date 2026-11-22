# End-to-End Implementation Spec: GoRentals Booking Engine & Availability Matrix

**Stack:** Next.js 15 (App Router), React 19, Tailwind CSS, `react-day-picker` v9, `date-fns`, React Native (shared core), Supabase PostgreSQL.

**Brand Tokens:** Primary `#3525cd` (`brand-600`), Hover `#2c1eb3` (`brand-700`), Range Tint `#e2dfff` (`brand-50`), Trust Emerald `#047857` / `#ecfdf5`, Surface `#f8f9ff`.

---

## Phase 1: Supabase Database Schema, Exclusion Constraints & Atomic Lock RPC

Create a new Supabase migration file: `supabase/migrations/20261122000000_booking_engine.sql`.

### 1.1 Schema, Constraints & Indexes

```sql
-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 1. Bookings table
CREATE TABLE IF NOT EXISTS public.bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT,
    renter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    rental_mode VARCHAR(20) NOT NULL CHECK (rental_mode IN ('SELF_DRIVE', 'WITH_DRIVER')),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    booking_range DATERANGE GENERATED ALWAYS AS (daterange(start_date, end_date, '[)')) STORED,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (status IN (
        'PENDING_PAYMENT', 'CONFIRMED', 'IN_USE', 'RETURNED', 'COMPLETED', 'CANCELLED', 'EXPIRED'
    )),
    base_rental_paise BIGINT NOT NULL,
    platform_fee_paise BIGINT NOT NULL,
    gst_paise BIGINT NOT NULL DEFAULT 0,
    deposit_paise BIGINT NOT NULL DEFAULT 0,
    total_trip_paise BIGINT NOT NULL,       -- Base + Platform Fee + GST (excludes refundable deposit)
    advance_amount_paise BIGINT NOT NULL,   -- Advance % of Trip + 100% Deposit
    balance_handover_paise BIGINT NOT NULL, -- Remaining Trip balance due at pickup
    lock_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_booking_dates CHECK (end_date > start_date)
);

-- 2. GiST Exclusion Constraint: Hard guarantee against overlapping active bookings
ALTER TABLE public.bookings
ADD CONSTRAINT prevent_overlapping_active_bookings
EXCLUDE USING gist (
    listing_id WITH =,
    booking_range WITH &&
)
WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'IN_USE'));

-- 3. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_bookings_availability
    ON public.bookings USING gist (listing_id, booking_range)
    WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'IN_USE'));

CREATE INDEX IF NOT EXISTS idx_bookings_stale_locks
    ON public.bookings (lock_expires_at)
    WHERE (status = 'PENDING_PAYMENT');

CREATE INDEX IF NOT EXISTS idx_blocked_dates_range
    ON public.blocked_dates USING gist (listing_id, daterange(start_date, end_date, '[]'));

```

### 1.2 Hardened Atomic Reservation Lock RPC (`acquire_booking_lock`)

* **Security:** Computes all pricing server-side from `public.listings`, derives renter identity strictly from `auth.uid()`, and pins `search_path = public`.
* **Reliability:** Uses 64-bit `hashtextextended` advisory locks, handles double-click idempotency, and catches `exclusion_violation`.

```sql
CREATE OR REPLACE FUNCTION public.acquire_booking_lock(
    p_listing_id UUID,
    p_rental_mode VARCHAR,
    p_start_date DATE,
    p_end_date DATE,
    p_lock_minutes INT DEFAULT 10
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_renter_id UUID := auth.uid();
    v_listing RECORD;
    v_days INT;
    v_daily_rate_paise BIGINT;
    v_base_rental_paise BIGINT;
    v_platform_fee_paise BIGINT;
    v_gst_paise BIGINT := 0;
    v_deposit_paise BIGINT;
    v_total_trip_paise BIGINT;
    v_advance_amount_paise BIGINT;
    v_balance_handover_paise BIGINT;
    v_existing_booking RECORD;
    v_conflicting_booking UUID;
    v_conflicting_block UUID;
    v_booking_id UUID;
    v_lock_expires TIMESTAMPTZ;
    v_requested_range DATERANGE;
BEGIN
    IF v_renter_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Please sign in to reserve.');
    END IF;

    IF p_rental_mode NOT IN ('SELF_DRIVE', 'WITH_DRIVER') THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_MODE', 'message', 'Invalid rental mode.');
    END IF;

    IF p_end_date <= p_start_date THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_DATES', 'message', 'Drop-off date must be after pickup date.');
    END IF;

    v_requested_range := daterange(p_start_date, p_end_date, '[)');
    v_lock_expires := NOW() + make_interval(mins => p_lock_minutes);

    -- 1. Serialize concurrent lock attempts per listing
    PERFORM pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));

    -- 2. Fetch authoritative listing rates & rules
    SELECT id, self_drive_rate_paise, with_driver_rate_paise, deposit_paise, advance_pct, min_rental_days
    INTO v_listing
    FROM public.listings
    WHERE id = p_listing_id AND is_active = true;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'code', 'LISTING_NOT_FOUND', 'message', 'Listing is unavailable.');
    END IF;

    v_days := p_end_date - p_start_date;
    IF v_days < COALESCE(v_listing.min_rental_days, 1) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'MIN_DAYS_NOT_MET',
            'message', format('Minimum rental duration is %s days.', v_listing.min_rental_days)
        );
    END IF;

    -- 3. Sweep expired locks on this listing
    UPDATE public.bookings
    SET status = 'EXPIRED', updated_at = NOW()
    WHERE listing_id = p_listing_id
      AND status = 'PENDING_PAYMENT'
      AND lock_expires_at < NOW();

    -- 4. Idempotency: return existing active lock for the same user + dates + mode
    SELECT id, lock_expires_at, total_trip_paise, advance_amount_paise
    INTO v_existing_booking
    FROM public.bookings
    WHERE listing_id = p_listing_id
      AND renter_id = v_renter_id
      AND rental_mode = p_rental_mode
      AND booking_range = v_requested_range
      AND status = 'PENDING_PAYMENT'
      AND lock_expires_at > NOW()
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'booking_id', v_existing_booking.id,
            'lock_expires_at', v_existing_booking.lock_expires_at,
            'total_trip_paise', v_existing_booking.total_trip_paise,
            'advance_amount_paise', v_existing_booking.advance_amount_paise,
            'idempotent', true
        );
    END IF;

    -- 5. Check active booking conflicts
    SELECT id INTO v_conflicting_booking
    FROM public.bookings
    WHERE listing_id = p_listing_id
      AND status IN ('PENDING_PAYMENT', 'CONFIRMED', 'IN_USE')
      AND booking_range && v_requested_range
    LIMIT 1;

    IF v_conflicting_booking IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'Selected dates are no longer available.');
    END IF;

    -- 6. Check owner manual blocks
    SELECT id INTO v_conflicting_block
    FROM public.blocked_dates
    WHERE listing_id = p_listing_id
      AND daterange(start_date, end_date, '[]') && v_requested_range
    LIMIT 1;

    IF v_conflicting_block IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'OWNER_BLOCKED', 'message', 'Vehicle is blocked by the host.');
    END IF;

    -- 7. Server-side pricing calculation
    v_daily_rate_paise := CASE
        WHEN p_rental_mode = 'WITH_DRIVER' THEN v_listing.with_driver_rate_paise
        ELSE v_listing.self_drive_rate_paise
    END;
    v_base_rental_paise := v_days * v_daily_rate_paise;
    v_platform_fee_paise := ROUND(v_base_rental_paise * 0.05);
    v_deposit_paise := COALESCE(v_listing.deposit_paise, 0);
    v_total_trip_paise := v_base_rental_paise + v_platform_fee_paise + v_gst_paise;
    v_advance_amount_paise := ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.30)) + v_deposit_paise;
    v_balance_handover_paise := v_total_trip_paise - ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.30));

    -- 8. Insert locked booking
    BEGIN
        INSERT INTO public.bookings (
            listing_id, renter_id, rental_mode, start_date, end_date,
            base_rental_paise, platform_fee_paise, gst_paise, deposit_paise,
            total_trip_paise, advance_amount_paise, balance_handover_paise,
            status, lock_expires_at
        ) VALUES (
            p_listing_id, v_renter_id, p_rental_mode, p_start_date, p_end_date,
            v_base_rental_paise, v_platform_fee_paise, v_gst_paise, v_deposit_paise,
            v_total_trip_paise, v_advance_amount_paise, v_balance_handover_paise,
            'PENDING_PAYMENT', v_lock_expires
        ) RETURNING id INTO v_booking_id;
    EXCEPTION WHEN exclusion_violation THEN
        RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'Dates were just booked by another user.');
    END;

    RETURN jsonb_build_object(
        'success', true,
        'booking_id', v_booking_id,
        'lock_expires_at', v_lock_expires,
        'total_trip_paise', v_total_trip_paise,
        'advance_amount_paise', v_advance_amount_paise
    );
END;
$$;

```

### 1.3 Fast Calendar Availability RPC & Stale Lock Sweeper

```sql
-- Returns all unavailable ranges for a listing without leaking renter PII
CREATE OR REPLACE FUNCTION public.get_listing_unavailable_ranges(
    p_listing_id UUID,
    p_from_date DATE DEFAULT CURRENT_DATE,
    p_to_date DATE DEFAULT (CURRENT_DATE + INTERVAL '180 days')::DATE
) RETURNS TABLE (start_date DATE, end_date DATE, reason TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT b.start_date, (b.end_date - 1) AS end_date, 'BOOKED'::TEXT AS reason
    FROM public.bookings b
    WHERE b.listing_id = p_listing_id
      AND (
          b.status IN ('CONFIRMED', 'IN_USE')
          OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
      )
      AND b.booking_range && daterange(p_from_date, p_to_date, '[]')
    UNION ALL
    SELECT bd.start_date, bd.end_date, 'OWNER_BLOCKED'::TEXT AS reason
    FROM public.blocked_dates bd
    WHERE bd.listing_id = p_listing_id
      AND daterange(bd.start_date, bd.end_date, '[]') && daterange(p_from_date, p_to_date, '[]');
$$;

-- Background sweeper: expire abandoned locks every 5 minutes
SELECT cron.schedule(
    'expire-stale-booking-locks',
    '*/5 * * * *',
    $$UPDATE public.bookings SET status = 'EXPIRED', updated_at = NOW()
      WHERE status = 'PENDING_PAYMENT' AND lock_expires_at < NOW();$$
);

```

---

## Phase 2: Shared Monorepo Core (`packages/booking-core`)

Keep date math, conflict detection, and pricing identical across Next.js and React Native.

### File: `packages/booking-core/src/pricing.ts`

```ts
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

```

### File: `packages/booking-core/src/availability.ts`

```ts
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

```

---

## Phase 3: Frontend Booking Widget & Calendar Matrix (Next.js 15)

Install dependencies in `apps/web`:

```bash
npm install react-day-picker@^9 date-fns clsx tailwind-merge lucide-react

```

### 3.1 Accessible Dual-Month Calendar (`apps/web/components/booking/BookingCalendar.tsx`)

* Uses `react-day-picker` v9 for full keyboard navigation and `aria-disabled` compliance.
* Implements the **2-layer cell architecture** so the half-pill range connector never slices the `bg-brand-600` circle.
* Automatically disables dates past the next blocked barrier once `startDate` is selected.

```tsx
'use client';

import { useMemo } from 'react';
import { DayPicker, DateRange } from 'react-day-picker';
import { parseISO, startOfToday } from 'date-fns';
import { getNextBlockedDateAfter, UnavailableRange } from '@gorentals/booking-core/availability';

interface BookingCalendarProps {
  selected?: DateRange;
  onSelect: (range: DateRange | undefined) => void;
  unavailableRanges: UnavailableRange[];
  numberOfMonths?: 1 | 2;
}

export function BookingCalendar({
  selected,
  onSelect,
  unavailableRanges,
  numberOfMonths = 2,
}: BookingCalendarProps) {
  const disabledMatchers = useMemo(() => {
    const matchers: Array<any> = [
      { before: startOfToday() },
      ...unavailableRanges.map((r) => ({
        from: parseISO(r.start_date),
        to: parseISO(r.end_date),
      })),
    ];

    // If startDate is chosen but endDate isn't, cap selection at the next blocked date
    if (selected?.from && !selected?.to) {
      const barrier = getNextBlockedDateAfter(selected.from, unavailableRanges);
      if (barrier) {
        matchers.push({ after: barrier });
      }
    }
    return matchers;
  }, [unavailableRanges, selected?.from, selected?.to]);

  const hasCompleteRange = Boolean(selected?.from && selected?.to);

  return (
    <DayPicker
      mode="range"
      numberOfMonths={numberOfMonths}
      selected={selected}
      onSelect={onSelect}
      disabled={disabledMatchers}
      excludeDisabled
      classNames={{
        months: 'grid grid-cols-1 lg:grid-cols-2 gap-8',
        month: 'space-y-3',
        month_caption: 'flex items-center justify-between h-11 px-1',
        caption_label: 'text-base font-bold text-slate-900 tracking-tight',
        weekdays: 'grid grid-cols-7',
        weekday: 'h-8 text-[11px] font-semibold text-slate-500 uppercase tracking-wider text-center',
        week: 'grid grid-cols-7 mt-1',
        // Outer cell layer (handles continuous range connector)
        day: 'relative flex items-center justify-center h-11 w-full p-0',
        range_start: hasCompleteRange
          ? 'before:absolute before:inset-y-0 before:right-0 before:w-1/2 before:bg-[#e2dfff]'
          : '',
        range_end: hasCompleteRange
          ? 'before:absolute before:inset-y-0 before:left-0 before:w-1/2 before:bg-[#e2dfff]'
          : '',
        range_middle: 'bg-[#e2dfff]',
        // Inner button layer (sits cleanly above connector at z-10)
        day_button:
          'relative z-10 flex h-11 w-11 items-center justify-center rounded-full text-sm font-medium tabular-nums text-slate-900 hover:bg-slate-100 hover:text-[#3525cd] transition-colors cursor-pointer',
        selected: '[&>button]:bg-[#3525cd] [&>button]:text-white [&>button]:font-bold [&>button]:shadow-sm',
        disabled: '[&>button]:text-slate-400 [&>button]:line-through [&>button]:cursor-not-allowed [&>button]:hover:bg-transparent',
      }}
    />
  );
}

```

### 3.2 Sticky Booking Widget & Checkout Redirect (`apps/web/components/booking/BookingWidget.tsx`)

Implement the widget with these required behaviors:

1. **Dual Mode Toggle (`SELF_DRIVE` | `WITH_DRIVER`)**: Switching modes updates pricing immediately without clearing valid dates.
2. **Clear Pricing Hierarchy**:
* Show **Trip Total** (Base Rental + 5% Protection) separately from **Refundable Security Deposit**.
* Highlight **Payable Now** (`30% Trip Advance + Deposit`) and **Balance at Handover**.


3. **Atomic Lock Submission**:
* Call `supabase.rpc('acquire_booking_lock', { p_listing_id, p_rental_mode, p_start_date, p_end_date })`.
* On `success: true`, redirect to `/checkout/${data.booking_id}`.
* On `DATE_CONFLICT` or `OWNER_BLOCKED`, trigger a toast notification and immediately re-fetch `get_listing_unavailable_ranges` to refresh the calendar grid.


4. **Checkout Countdown Timer (`/checkout/[bookingId]`)**:
* Fetch `lock_expires_at` from the booking row on mount.
* Compute remaining seconds from `Math.max(0, Math.floor((new Date(lock_expires_at).getTime() - Date.now()) / 1000))` so page refreshes never reset the 10-minute hold.



---

## Phase 4: Verification Checklist (Run Before Merging)

Instruct Antigravity to verify the following before marking the task complete:

1. **Concurrency Test:** Fire two simultaneous `acquire_booking_lock` calls for the same `listing_id` and overlapping dates from two different user tokens—verify one returns `success: true` and the second returns `code: 'DATE_CONFLICT'`.
2. **Idempotency Test:** Fire `acquire_booking_lock` twice with the same user token and dates—verify both return the same `booking_id` with `idempotent: true`.
3. **Security Test:** Verify `acquire_booking_lock` accepts **no** price or `renter_id` parameters and rejects unauthenticated calls with `UNAUTHORIZED`.
4. **Visual & Responsive Test:** Inspect the calendar at `1280px` (dual-month popover) and `375px` (bottom-sheet drawer) to confirm start/end circles render cleanly over the `#e2dfff` range pill with zero clipping.
