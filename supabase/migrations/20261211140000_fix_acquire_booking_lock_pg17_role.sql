-- Migration: 20261211140000_fix_acquire_booking_lock_pg17_role.sql
-- Purpose: Export the Postgres 17 / Supabase PostgREST role-resolution fix for
--          public.acquire_booking_lock from staging (edzjiusewnywczlybvss).
--          Falls back to COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.role(), '')
--          so service_role invocations work reliably across PG17 and PostgREST contexts.

CREATE OR REPLACE FUNCTION public.acquire_booking_lock(
  p_listing_id uuid,
  p_rental_mode character varying,
  p_start_date date,
  p_end_date date,
  p_lock_minutes integer DEFAULT 10,
  p_renter_id uuid DEFAULT NULL::uuid,
  p_quantity integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_jwt_role TEXT := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.role(), '');
  v_caller UUID := (SELECT auth.uid());
  v_renter_id UUID;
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
  v_booking_id UUID;
  v_lock_expires TIMESTAMPTZ;
  v_requested_range DATERANGE;
  v_cap RECORD;
  v_eff_lock_mins INT := LEAST(60, GREATEST(1, COALESCE(p_lock_minutes, 10)));
BEGIN
  IF v_jwt_role = 'service_role' OR (session_user IN ('postgres', 'supabase_admin') AND v_caller IS NULL) THEN
    v_renter_id := COALESCE(v_caller, p_renter_id);
  ELSE
    v_renter_id := v_caller;
  END IF;

  IF v_renter_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Please sign in to reserve.');
  END IF;

  IF COALESCE(p_quantity, 1) <> 1 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_QUANTITY', 'message', 'Each booking reserves 1 physical vehicle.');
  END IF;

  IF p_rental_mode NOT IN ('SELF_DRIVE', 'WITH_DRIVER') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_MODE', 'message', 'Invalid rental mode.');
  END IF;

  IF p_end_date <= p_start_date THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_DATES', 'message', 'Drop-off date must be after pickup date.');
  END IF;

  v_requested_range := daterange(p_start_date, p_end_date, '[)');
  v_lock_expires := NOW() + make_interval(mins => v_eff_lock_mins);

  PERFORM pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));

  SELECT id, owner_id, category, self_drive_rate_paise, with_driver_rate_paise,
         deposit_paise, advance_pct, min_rental_days, price_per_day,
         security_deposit, status, is_published, is_available, is_bookable,
         verification_status, owner_kyc_eligible, driver_option, fleet_active_units
  INTO v_listing
  FROM public.listings
  WHERE id = p_listing_id
    AND status = 'active'
    AND is_published = true
    AND is_available = true
    AND is_bookable = true
    AND verification_status = 'VERIFIED'
    AND owner_kyc_eligible = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'LISTING_NOT_ELIGIBLE', 'message', 'Listing is unavailable.');
  END IF;

  IF v_listing.owner_id = v_renter_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'SELF_BOOKING', 'message', 'Owners cannot book their own listings.');
  END IF;

  IF v_listing.category IS NULL OR LOWER(v_listing.category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_CATEGORY', 'message', 'This vehicle category is not available for booking.');
  END IF;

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

  UPDATE public.bookings
  SET status = 'EXPIRED', booking_status = 'EXPIRED', updated_at = NOW()
  WHERE listing_id = p_listing_id
    AND status = 'PENDING_PAYMENT'
    AND lock_expires_at < NOW();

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

  SELECT * INTO v_cap
  FROM public._check_fleet_interval_capacity(
    p_listing_id,
    p_start_date,
    p_end_date,
    1,
    NULL,
    NULL
  );

  IF COALESCE(v_cap.active_verified_units, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'NO_ACTIVE_UNITS', 'message', 'No verified active vehicles available in this fleet.');
  END IF;

  IF NOT COALESCE(v_cap.has_capacity, false) THEN
    RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'All vehicles in this fleet are booked or blocked for the selected dates.');
  END IF;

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
  v_advance_amount_paise := ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.20)) + v_deposit_paise;
  v_balance_handover_paise := v_total_trip_paise - ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.20));

  BEGIN
    INSERT INTO public.bookings (
      listing_id, renter_id, rental_mode, start_date, end_date,
      base_rental_paise, platform_fee_paise, gst_paise, deposit_paise,
      total_trip_paise, advance_amount_paise, balance_handover_paise,
      total_days, rental_amount, security_deposit, total_amount,
      advance_amount, remaining_amount, platform_fee, gst_amount,
      units_requested, status, booking_status, payment_status, escrow_status,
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
      1, 'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING', 'PENDING',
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
    'advance_amount_paise', v_advance_amount_paise,
    'balance_handover_paise', v_balance_handover_paise,
    'deposit_paise', v_deposit_paise,
    'platform_fee_paise', v_platform_fee_paise
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID, INT) TO service_role;
