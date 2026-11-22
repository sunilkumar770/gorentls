-- ==============================================================================
-- Migration: Booking Engine & Availability Matrix
-- Version: 20261122000000
-- Description:
--   Phase 1 of Booking Engine Spec:
--   1. Schema update for public.bookings with GiST exclusion constraint.
--   2. Legacy rupee compatibility: drop NOT NULL & set DEFAULT 0 on total_days,
--      rental_amount, security_deposit, total_amount, advance_amount.
--   3. Backfill integer paise rates on public.listings.
--   4. Hardened atomic lock RPC (acquire_booking_lock) with advisory locks,
--      category validation, dual paise/rupee insertion, and idempotency.
--   5. Fast calendar availability RPC (get_listing_unavailable_ranges).
--   6. Automatic stale lock sweeper.
-- ==============================================================================

BEGIN;

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Ensure required columns on public.listings for integer paise rates and rules
ALTER TABLE public.listings
    ADD COLUMN IF NOT EXISTS self_drive_rate_paise BIGINT,
    ADD COLUMN IF NOT EXISTS with_driver_rate_paise BIGINT,
    ADD COLUMN IF NOT EXISTS deposit_paise BIGINT,
    ADD COLUMN IF NOT EXISTS advance_pct NUMERIC(4, 2) DEFAULT 0.30,
    ADD COLUMN IF NOT EXISTS min_rental_days INT DEFAULT 1;

-- Backfill integer paise from existing price_per_day / security_deposit if null
UPDATE public.listings
SET 
    self_drive_rate_paise = COALESCE(self_drive_rate_paise, ROUND(COALESCE(price_per_day, 0) * 100)),
    with_driver_rate_paise = COALESCE(with_driver_rate_paise, ROUND(COALESCE(price_per_day, 0) * 1.35 * 100)),
    deposit_paise = COALESCE(deposit_paise, ROUND(COALESCE(security_deposit, 0) * 100))
WHERE self_drive_rate_paise IS NULL OR with_driver_rate_paise IS NULL OR deposit_paise IS NULL;

-- 2. Legacy Rupee Compatibility on public.bookings (Drop NOT NULL & Set DEFAULT 0)
ALTER TABLE public.bookings
    ALTER COLUMN total_days DROP NOT NULL,
    ALTER COLUMN total_days SET DEFAULT 0,
    ALTER COLUMN rental_amount DROP NOT NULL,
    ALTER COLUMN rental_amount SET DEFAULT 0,
    ALTER COLUMN security_deposit DROP NOT NULL,
    ALTER COLUMN security_deposit SET DEFAULT 0,
    ALTER COLUMN total_amount DROP NOT NULL,
    ALTER COLUMN total_amount SET DEFAULT 0;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'advance_amount'
    ) THEN
        ALTER TABLE public.bookings ALTER COLUMN advance_amount DROP NOT NULL;
        ALTER TABLE public.bookings ALTER COLUMN advance_amount SET DEFAULT 0;
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'remaining_amount'
    ) THEN
        ALTER TABLE public.bookings ALTER COLUMN remaining_amount DROP NOT NULL;
        ALTER TABLE public.bookings ALTER COLUMN remaining_amount SET DEFAULT 0;
    END IF;
END $$;

-- 3. Ensure new booking engine columns and constraints on public.bookings
ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS rental_mode VARCHAR(20) DEFAULT 'SELF_DRIVE',
    ADD COLUMN IF NOT EXISTS booking_range DATERANGE GENERATED ALWAYS AS (daterange(start_date, end_date, '[)')) STORED,
    ADD COLUMN IF NOT EXISTS base_rental_paise BIGINT,
    ADD COLUMN IF NOT EXISTS platform_fee_paise BIGINT,
    ADD COLUMN IF NOT EXISTS gst_paise BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS deposit_paise BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_trip_paise BIGINT,
    ADD COLUMN IF NOT EXISTS advance_amount_paise BIGINT,
    ADD COLUMN IF NOT EXISTS balance_handover_paise BIGINT,
    ADD COLUMN IF NOT EXISTS lock_expires_at TIMESTAMPTZ;

-- Drop and recreate date validation constraint safely
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS chk_booking_dates;
ALTER TABLE public.bookings ADD CONSTRAINT chk_booking_dates CHECK (end_date > start_date);

-- 4. GiST Exclusion Constraint: Hard guarantee against overlapping active bookings
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS prevent_overlapping_active_bookings;
ALTER TABLE public.bookings
ADD CONSTRAINT prevent_overlapping_active_bookings
EXCLUDE USING gist (
    listing_id WITH =,
    booking_range WITH &&
)
WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'IN_USE'));

-- 5. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_bookings_availability
    ON public.bookings USING gist (listing_id, booking_range)
    WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'IN_USE'));

CREATE INDEX IF NOT EXISTS idx_bookings_stale_locks
    ON public.bookings (lock_expires_at)
    WHERE (status = 'PENDING_PAYMENT');

CREATE INDEX IF NOT EXISTS idx_blocked_dates_range
    ON public.blocked_dates USING gist (listing_id, daterange(start_date, end_date, '[]'));

-- 6. Hardened Atomic Reservation Lock RPC
CREATE OR REPLACE FUNCTION public.acquire_booking_lock(
    p_listing_id UUID,
    p_rental_mode VARCHAR,
    p_start_date DATE,
    p_end_date DATE,
    p_lock_minutes INT DEFAULT 10
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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

    -- 1. Serialize concurrent lock attempts per listing using 64-bit advisory lock
    PERFORM pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));

    -- 2. Fetch authoritative listing rates & rules
    SELECT id, category, self_drive_rate_paise, with_driver_rate_paise, deposit_paise, advance_pct, min_rental_days, price_per_day, security_deposit, status, is_published, driver_option
    INTO v_listing
    FROM public.listings
    WHERE id = p_listing_id AND (status = 'active' OR is_published = true);

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'code', 'LISTING_NOT_FOUND', 'message', 'Listing is unavailable.');
    END IF;

    -- Category Validation: Enforce travel-vehicle constraint
    IF v_listing.category IS NULL OR LOWER(v_listing.category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses') THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_CATEGORY', 'message', 'This vehicle category is not available for booking.');
    END IF;

    -- Driver Option Validation
    IF v_listing.driver_option = 'self_drive' AND p_rental_mode = 'WITH_DRIVER' THEN
        RETURN jsonb_build_object('success', false, 'code', 'MODE_NOT_ALLOWED', 'message', 'This vehicle is available for self-drive only.');
    END IF;
    IF v_listing.driver_option = 'with_driver' AND p_rental_mode = 'SELF_DRIVE' THEN
        RETURN jsonb_build_object('success', false, 'code', 'MODE_NOT_ALLOWED', 'message', 'This vehicle is available with driver only.');
    END IF;

    v_days := p_end_date - p_start_date;
    IF v_days < COALESCE(v_listing.min_rental_days, 1) THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'MIN_DAYS_NOT_MET',
            'message', format('Minimum rental duration is %s days.', COALESCE(v_listing.min_rental_days, 1))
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
    ORDER BY created_at DESC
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

    -- 7. Server-side authoritative pricing calculation with robust fallback
    v_daily_rate_paise := CASE
        WHEN p_rental_mode = 'WITH_DRIVER' THEN COALESCE(v_listing.with_driver_rate_paise, ROUND(COALESCE(v_listing.price_per_day, 0) * 1.35 * 100))
        ELSE COALESCE(v_listing.self_drive_rate_paise, ROUND(COALESCE(v_listing.price_per_day, 0) * 100))
    END;

    IF v_daily_rate_paise <= 0 THEN
        RETURN jsonb_build_object('success', false, 'code', 'RATE_NOT_CONFIGURED', 'message', 'Pricing rate is not configured for this vehicle.');
    END IF;

    v_base_rental_paise := v_days * v_daily_rate_paise;
    v_platform_fee_paise := ROUND(v_base_rental_paise * 0.05);
    v_deposit_paise := COALESCE(v_listing.deposit_paise, ROUND(COALESCE(v_listing.security_deposit, 0) * 100));
    v_total_trip_paise := v_base_rental_paise + v_platform_fee_paise + v_gst_paise;
    v_advance_amount_paise := ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.30)) + v_deposit_paise;
    v_balance_handover_paise := v_total_trip_paise - ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.30));

    -- 8. Insert locked booking row populating BOTH integer paise and legacy rupee columns
    BEGIN
        INSERT INTO public.bookings (
            listing_id, renter_id, rental_mode, start_date, end_date,
            base_rental_paise, platform_fee_paise, gst_paise, deposit_paise,
            total_trip_paise, advance_amount_paise, balance_handover_paise,
            total_days, rental_amount, security_deposit, total_amount,
            advance_amount, remaining_amount, platform_fee, gst_amount,
            status, booking_status, payment_status, escrow_status,
            lock_expires_at
        ) VALUES (
            p_listing_id, v_renter_id, p_rental_mode, p_start_date, p_end_date,
            v_base_rental_paise, v_platform_fee_paise, v_gst_paise, v_deposit_paise,
            v_total_trip_paise, v_advance_amount_paise, v_balance_handover_paise,
            v_days,
            ROUND(v_base_rental_paise / 100.0, 2),
            ROUND(v_deposit_paise / 100.0, 2),
            ROUND((v_total_trip_paise + v_deposit_paise) / 100.0, 2),
            ROUND(v_advance_amount_paise / 100.0, 2),
            ROUND(v_balance_handover_paise / 100.0, 2),
            ROUND(v_platform_fee_paise / 100.0, 2),
            ROUND(v_gst_paise / 100.0, 2),
            'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING', 'PENDING',
            v_lock_expires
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

-- 7. Fast Calendar Availability RPC
CREATE OR REPLACE FUNCTION public.get_listing_unavailable_ranges(
    p_listing_id UUID,
    p_from_date DATE DEFAULT CURRENT_DATE,
    p_to_date DATE DEFAULT (CURRENT_DATE + INTERVAL '180 days')::DATE
) RETURNS TABLE (start_date DATE, end_date DATE, reason TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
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

-- 8. Hardened Atomic Payment Confirmation RPC
CREATE OR REPLACE FUNCTION public.confirm_payment_and_booking(
  p_booking_id UUID,
  p_payment_id TEXT,
  p_razorpay_order_id TEXT,
  p_amount NUMERIC,
  p_payment_kind TEXT,
  p_escrow_status public.escrow_status,
  p_payment_status TEXT,
  p_status TEXT,
  p_booking_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_effective_status TEXT;
  v_effective_booking_status TEXT;
  v_deposit NUMERIC;
BEGIN
  -- Execute everything inside one atomic transaction
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Booking not found');
  END IF;

  -- 1. Validate Paid Amount against expected advance (with 1 rupee rounding tolerance)
  IF p_payment_kind = 'ADVANCE' AND p_amount < (COALESCE(v_booking.advance_amount, (v_booking.advance_amount_paise / 100.0), 0) - 1.0) THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNDERPAID_AMOUNT', 'code', 'PAYMENT_AMOUNT_MISMATCH');
  END IF;

  -- 2. Handle Lock Expiration Edge Cases (e.g., user paid on Razorpay modal right as hold timed out)
  IF v_booking.status = 'EXPIRED' OR (v_booking.lock_expires_at IS NOT NULL AND v_booking.lock_expires_at < now() AND v_booking.status = 'PENDING_PAYMENT') THEN
    -- Check if another booking confirmed these dates in the interim
    IF EXISTS (
      SELECT 1 FROM public.bookings
      WHERE listing_id = v_booking.listing_id
        AND id != v_booking.id
        AND status IN ('CONFIRMED', 'IN_USE')
        AND booking_range && v_booking.booking_range
    ) THEN
      -- Record payment and mark booking as NEEDS_REFUND
      IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
        INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
        VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
      END IF;

      UPDATE public.bookings
      SET 
        status = 'CANCELLED',
        booking_status = 'CANCELLED',
        payment_status = 'NEEDS_REFUND',
        escrow_status = 'REFUND_PENDING',
        razorpay_payment_id = p_payment_id,
        lock_expires_at = NULL,
        updated_at = now()
      WHERE id = p_booking_id;

      RETURN jsonb_build_object(
        'success', false,
        'error', 'LOCK_EXPIRED_DATES_CONFLICT',
        'code', 'NEEDS_REFUND',
        'message', 'Reservation lock expired and dates were booked by another renter. Payment captured and marked for refund.'
      );
    ELSE
      -- No conflicting booking took the dates. Safely salvage and confirm the booking.
      v_effective_status := 'CONFIRMED';
      v_effective_booking_status := 'CONFIRMED';
    END IF;
  ELSE
    -- Normalize status for active instant lock holds
    IF p_status = 'PENDING' OR p_status = 'PENDING_PAYMENT' THEN
      v_effective_status := 'CONFIRMED';
    ELSE
      v_effective_status := p_status;
    END IF;

    IF p_booking_status = 'PENDING' OR p_booking_status = 'PENDING_PAYMENT' THEN
      v_effective_booking_status := 'CONFIRMED';
    ELSE
      v_effective_booking_status := p_booking_status;
    END IF;
  END IF;

  -- Insert payment only if it does not already exist
  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
    INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
    VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
  END IF;

  -- Determine deposit from legacy security_deposit or new deposit_paise
  v_deposit := COALESCE(v_booking.security_deposit, (v_booking.deposit_paise / 100.0), 0);

  -- Split ledger rows for payments only if ledger entry does not exist
  IF NOT EXISTS (SELECT 1 FROM public.ledger_transactions WHERE reference_id = p_payment_id) THEN
    IF p_payment_kind = 'ADVANCE' AND v_deposit > 0 THEN
      IF (p_amount - v_deposit) > 0 THEN
        -- DEBIT Bank Settlement
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount - v_deposit, 'Advance rental payment held in escrow', p_payment_id, now());

        -- CREDIT Renter Escrow
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', p_amount - v_deposit, 'Advance rental payment held in escrow', p_payment_id, now());
      END IF;

      -- DEBIT Bank Settlement for Deposit
      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', v_deposit, 'Security deposit held', p_payment_id, now());

      -- CREDIT Security Hold
      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'SECURITY_HOLD'::public.ledger_account, 'CREDIT', v_deposit, 'Security deposit held', p_payment_id, now());
    ELSE
      -- Handle single-kind payments (either SECURITY_DEPOSIT, ADVANCE, or FINAL)
      DECLARE
        v_target_acct public.ledger_account;
      BEGIN
        IF p_payment_kind = 'SECURITY_DEPOSIT' THEN
          v_target_acct := 'SECURITY_HOLD'::public.ledger_account;
        ELSE
          v_target_acct := 'RENTER_ESCROW'::public.ledger_account;
        END IF;

        -- DEBIT Bank Settlement
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount, 'Funds held for booking ' || p_booking_id, p_payment_id, now());

        -- CREDIT Target Account
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, v_target_acct, 'CREDIT', p_amount, 'Funds held for booking ' || p_booking_id, p_payment_id, now());
      END;
    END IF;
  END IF;

  UPDATE public.bookings
  SET 
    escrow_status = p_escrow_status,
    payment_status = p_payment_status,
    status = v_effective_status,
    booking_status = v_effective_booking_status,
    razorpay_payment_id = p_payment_id,
    lock_expires_at = NULL,
    updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object('success', true, 'booking_id', p_booking_id);
END;
$$;

COMMIT;
