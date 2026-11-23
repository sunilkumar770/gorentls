-- ==============================================================================
-- Rollback Migration: Owner-Collection Baseline Contracts
-- Version: 20261108000000
-- ==============================================================================

BEGIN;

-- 1. Drop added columns on public.bookings
ALTER TABLE public.bookings
  DROP COLUMN IF EXISTS payment_model,
  DROP COLUMN IF EXISTS handover_otp,
  DROP COLUMN IF EXISTS vehicle_registration_number,
  DROP COLUMN IF EXISTS allocated_at,
  DROP COLUMN IF EXISTS deposit_status,
  DROP COLUMN IF EXISTS deposit_deducted_amount,
  DROP COLUMN IF EXISTS deposit_refunded_amount;

-- 2. Restore previous transition_booking_status (version 20260910100000)
CREATE OR REPLACE FUNCTION public.transition_booking_status(
  p_booking_id UUID,
  p_new_status VARCHAR(50)
) RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_current VARCHAR(50);
  v_caller_id UUID;
  v_is_owner BOOLEAN;
  v_is_renter BOOLEAN;
  v_is_admin BOOLEAN;
  v_is_valid BOOLEAN;
  v_owner_id UUID;
  v_refund_amount NUMERIC(12,2);
BEGIN
  v_caller_id := auth.uid();
  v_is_admin := (auth.role() = 'service_role' OR (v_caller_id IS NOT NULL AND public.is_admin(v_caller_id)));

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  v_current := v_booking.booking_status;
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;

  v_is_owner := (v_caller_id IS NOT NULL AND v_owner_id = v_caller_id);
  v_is_renter := (v_caller_id IS NOT NULL AND v_booking.renter_id = v_caller_id);

  CASE p_new_status
    WHEN 'CONFIRMED', 'IN_USE', 'COMPLETED', 'NO_SHOW', 'DISPUTED' THEN
      IF NOT v_is_owner AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Only the listing owner or admin can perform this action';
      END IF;
    WHEN 'RETURNED' THEN
      IF NOT v_is_owner AND NOT v_is_renter AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Only the listing owner, renter, or admin can perform this action';
      END IF;
    WHEN 'CANCELLED' THEN
      IF NOT v_is_owner AND NOT v_is_renter AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Not authorized to cancel this booking';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported direct status transition to: %', p_new_status;
  END CASE;

  v_is_valid := FALSE;
  CASE v_current
    WHEN 'PENDING_PAYMENT' THEN
      IF p_new_status IN ('PENDING', 'CONFIRMED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
    WHEN 'PENDING' THEN
      IF p_new_status IN ('CONFIRMED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
    WHEN 'CONFIRMED' THEN
      IF p_new_status IN ('IN_USE', 'CANCELLED', 'NO_SHOW') THEN v_is_valid := TRUE; END IF;
    WHEN 'IN_USE' THEN
      IF p_new_status IN ('RETURNED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'RETURNED' THEN
      IF p_new_status IN ('COMPLETED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'DISPUTED' THEN
      IF p_new_status IN ('COMPLETED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
  END CASE;

  IF NOT v_is_valid THEN
    RAISE EXCEPTION 'Invalid booking transition: % -> % (booking: %)', v_current, p_new_status, p_booking_id;
  END IF;

  IF p_new_status = 'CONFIRMED' THEN
    IF NOT EXISTS (SELECT 1 FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id) THEN
      INSERT INTO public.blocked_dates (listing_id, booking_id, start_date, end_date, reason, created_at)
      VALUES (v_booking.listing_id, p_booking_id, v_booking.start_date, v_booking.end_date, 'BOOKING', NOW());
    END IF;
  ELSIF p_new_status = 'CANCELLED' THEN
    DELETE FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id;
  END IF;

  IF p_new_status = 'IN_USE' THEN
    UPDATE public.bookings
    SET escrow_status = 'FULL_HELD',
        booking_status = 'IN_USE',
        status = 'IN_USE',
        handover_at = NOW(),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'RETURNED' THEN
    UPDATE public.bookings
    SET booking_status = 'RETURNED',
        status = 'RETURNED',
        returned_at = NOW(),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'CANCELLED' THEN
    IF v_booking.escrow_status IN ('ADVANCE_HELD', 'FULL_HELD') THEN
      DECLARE
        v_total_held NUMERIC(12,2);
      BEGIN
        IF v_booking.escrow_status = 'FULL_HELD' THEN
          v_total_held := COALESCE(v_booking.advance_amount, 0) + COALESCE(v_booking.remaining_amount, 0);
        ELSE
          v_total_held := COALESCE(v_booking.advance_amount, 0);
        END IF;
        v_refund_amount := v_total_held;
      END;
      IF v_booking.razorpay_payment_id IS NOT NULL AND v_refund_amount > 0 THEN
        INSERT INTO public.refund_outbox (booking_id, payment_id, amount, reason, status, next_retry_at, created_at, updated_at)
        VALUES (p_booking_id, v_booking.razorpay_payment_id, v_refund_amount, 'Booking cancelled by ' || (CASE WHEN v_is_renter THEN 'renter' ELSE 'owner' END), 'PENDING', NOW(), NOW(), NOW());
      ELSE
        UPDATE public.bookings SET escrow_status = 'REFUNDED' WHERE id = p_booking_id;
      END IF;
    END IF;

    UPDATE public.bookings
    SET booking_status = 'CANCELLED',
        status = 'CANCELLED',
        cancellation_reason = COALESCE(cancellation_reason, 
          CASE 
            WHEN v_is_renter THEN 'RENTER_CANCELLED'
            WHEN v_is_owner THEN 'OWNER_CANCELLED'
            ELSE 'ADMIN_CANCELLED'
          END
        ),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSE
    UPDATE public.bookings
    SET booking_status = p_new_status,
        status = p_new_status,
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  END IF;

  RETURN v_booking;
END;
$$;

-- 3. Restore previous create_booking_transaction (version 20260922120001)
CREATE OR REPLACE FUNCTION public.create_booking_transaction(
  p_renter_id UUID,
  p_listing_id UUID,
  p_start_date DATE,
  p_end_date DATE,
  p_quote_id UUID
) RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_overlap BOOLEAN;
  v_is_blocked BOOLEAN;
  v_intent RECORD;
  v_listing RECORD;
  v_booking public.bookings;
  v_base_rental NUMERIC(12,2);
  v_platform_fee NUMERIC(12,2);
  v_gst NUMERIC(12,2);
  v_total_amount NUMERIC(12,2);
  v_deposit NUMERIC(12,2);
  v_advance_amount NUMERIC(12,2);
  v_remaining_amount NUMERIC(12,2);
  v_total_days INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_listing_id::text || ':' || p_start_date::text || ':' || p_end_date::text));

  SELECT * INTO v_booking FROM public.bookings
  WHERE listing_id = p_listing_id
    AND renter_id = p_renter_id
    AND start_date = p_start_date
    AND end_date = p_end_date
    AND status = 'PENDING_PAYMENT'
    AND created_at >= NOW() - INTERVAL '30 minutes'
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN v_booking;
  END IF;

  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.bookings
    WHERE listing_id = p_listing_id
      AND status NOT IN ('CANCELLED', 'REJECTED', 'EXPIRED')
      AND NOT (
        status = 'PENDING_PAYMENT' 
        AND created_at < NOW() - INTERVAL '15 minutes'
      )
      AND (start_date <= p_end_date AND end_date >= p_start_date)
  ) INTO v_has_overlap;

  IF v_has_overlap THEN
    RAISE EXCEPTION 'This item is already booked for the selected dates';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.blocked_dates
    WHERE listing_id = p_listing_id
      AND (start_date <= p_end_date AND end_date >= p_start_date)
  ) INTO v_is_blocked;

  IF v_is_blocked THEN
    RAISE EXCEPTION 'This item is blocked for the selected dates';
  END IF;

  SELECT * INTO v_intent FROM public.booking_intents
  WHERE id = p_quote_id AND renter_id = p_renter_id AND status = 'draft';
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Valid price quote not found for this user';
  END IF;

  IF v_intent.created_at < NOW() - INTERVAL '15 minutes' THEN
    RAISE EXCEPTION 'The price quote has expired. Please request a new quote';
  END IF;

  IF v_intent.listing_id != p_listing_id OR v_intent.start_date != p_start_date OR v_intent.end_date != p_end_date THEN
    RAISE EXCEPTION 'Quote details do not match the booking request';
  END IF;

  v_total_days := p_end_date - p_start_date;
  v_base_rental := v_intent.rental_amount;
  v_deposit := v_intent.security_deposit;
  v_platform_fee := ROUND(v_base_rental * 0.05, 2);
  v_gst := 0.00;
  v_total_amount := v_intent.total_amount;
  v_advance_amount := ROUND((v_base_rental + v_platform_fee + v_gst) * v_intent.advance_pct, 2) + v_deposit;
  v_remaining_amount := v_total_amount - v_advance_amount;

  INSERT INTO public.bookings (
    id,
    listing_id,
    renter_id,
    start_date,
    end_date,
    total_days,
    rental_amount,
    security_deposit,
    total_amount,
    status,
    payment_status,
    booking_status,
    escrow_status,
    advance_amount,
    remaining_amount,
    platform_fee,
    gst_amount,
    rental_mode,
    created_at,
    updated_at
  ) VALUES (
    gen_random_uuid(),
    p_listing_id,
    p_renter_id,
    p_start_date,
    p_end_date,
    v_total_days,
    v_base_rental,
    v_deposit,
    v_total_amount,
    'PENDING_PAYMENT',
    'PENDING',
    'PENDING_PAYMENT',
    'PENDING',
    v_advance_amount,
    v_remaining_amount,
    v_platform_fee,
    v_gst,
    v_intent.rental_mode,
    NOW(),
    NOW()
  ) RETURNING * INTO v_booking;

  RETURN v_booking;
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
