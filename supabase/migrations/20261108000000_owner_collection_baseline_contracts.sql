-- ==============================================================================
-- Migration: Owner-Collection Baseline Contracts & Fictitious Escrow Remediation
-- Version: 20261108000000
-- Description:
--   1. Adds owner-collection contract columns to public.bookings:
--      payment_model, handover_otp, vehicle_registration_number, allocated_at,
--      deposit_status, deposit_deducted_amount, deposit_refunded_amount.
--   2. Updates transition_booking_status:
--      - Enforces escrow_status = 'NOT_HELD' on 'IN_USE' for OWNER_COLLECTS.
--      - Unblocks calendar dates in public.blocked_dates when status = 'COMPLETED'.
--   3. Updates create_booking_transaction:
--      - Generates 6-digit handover_otp.
--      - Defaults status = 'PENDING', payment_status = 'UNPAID', escrow_status = 'NOT_HELD'.
--   4. Reloads PostgREST schema cache.
-- ==============================================================================

BEGIN;

-- 1. Add missing contract columns to public.bookings
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payment_model VARCHAR(50) DEFAULT 'OWNER_COLLECTS',
  ADD COLUMN IF NOT EXISTS handover_otp VARCHAR(10),
  ADD COLUMN IF NOT EXISTS vehicle_registration_number VARCHAR(50),
  ADD COLUMN IF NOT EXISTS allocated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deposit_status VARCHAR(50) DEFAULT 'UNPAID',
  ADD COLUMN IF NOT EXISTS deposit_deducted_amount NUMERIC(12,2) DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS deposit_refunded_amount NUMERIC(12,2) DEFAULT 0.00;

-- 2. Backfill existing NULLs to OWNER_COLLECTS
UPDATE public.bookings
SET payment_model = 'OWNER_COLLECTS'
WHERE payment_model IS NULL;

-- 3. Update transition_booking_status to fix fictitious FULL_HELD escrow & unblock on completion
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
      IF p_new_status IN ('RETURNED', 'COMPLETED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'RETURNED' THEN
      IF p_new_status IN ('COMPLETED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'DISPUTED' THEN
      IF p_new_status IN ('COMPLETED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
  END CASE;

  IF NOT v_is_valid THEN
    RAISE EXCEPTION 'Invalid booking transition: % -> % (booking: %)', v_current, p_new_status, p_booking_id;
  END IF;

  -- Blocked date side effects: reserve calendar on CONFIRMED, free calendar on CANCELLED, COMPLETED, or NO_SHOW
  IF p_new_status = 'CONFIRMED' THEN
    IF NOT EXISTS (SELECT 1 FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id) THEN
      INSERT INTO public.blocked_dates (listing_id, booking_id, start_date, end_date, reason, created_at)
      VALUES (v_booking.listing_id, p_booking_id, v_booking.start_date, v_booking.end_date, 'BOOKING', NOW());
    END IF;
  ELSIF p_new_status IN ('CANCELLED', 'COMPLETED', 'NO_SHOW') THEN
    DELETE FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id;
  END IF;

  -- Status update and escrow handling
  IF p_new_status = 'IN_USE' THEN
    UPDATE public.bookings
    SET escrow_status = (CASE 
          WHEN COALESCE(payment_model, 'OWNER_COLLECTS') = 'OWNER_COLLECTS' THEN 'NOT_HELD'
          ELSE 'FULL_HELD'
        END)::public.escrow_status,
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
  ELSIF p_new_status = 'COMPLETED' THEN
    UPDATE public.bookings
    SET booking_status = 'COMPLETED',
        status = 'COMPLETED',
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

-- 4. Update create_booking_transaction to default to PENDING & OWNER_COLLECTS with 6-digit OTP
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
  v_handover_otp VARCHAR(10);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('listing:' || p_listing_id::text));

  -- Atomic duplicate check: resume pending request if identical listing and dates created < 30m ago
  SELECT * INTO v_booking FROM public.bookings
  WHERE listing_id = p_listing_id
    AND renter_id = p_renter_id
    AND start_date = p_start_date
    AND end_date = p_end_date
    AND status IN ('PENDING', 'PENDING_PAYMENT')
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

  -- Overlapping active bookings check
  SELECT EXISTS (
    SELECT 1 FROM public.bookings
    WHERE listing_id = p_listing_id
      AND status NOT IN ('CANCELLED', 'REJECTED', 'EXPIRED')
      AND NOT (
        status IN ('PENDING', 'PENDING_PAYMENT')
        AND created_at < NOW() - INTERVAL '15 minutes'
      )
      AND (start_date <= p_end_date AND end_date >= p_start_date)
  ) INTO v_has_overlap;

  IF v_has_overlap THEN
    RAISE EXCEPTION 'This item is already booked for the selected dates';
  END IF;

  -- Check manual blocks in blocked_dates table
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_dates
    WHERE listing_id = p_listing_id
      AND (start_date <= p_end_date AND end_date >= p_start_date)
  ) INTO v_is_blocked;

  IF v_is_blocked THEN
    RAISE EXCEPTION 'This item is blocked for the selected dates';
  END IF;

  -- Retrieve and validate the pricing intent quote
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
  v_platform_fee := 0.00; -- 0% platform fee in Beta
  v_gst := 0.00;
  v_total_amount := v_intent.total_amount;
  v_advance_amount := 0.00; -- ₹0 platform advance in OWNER_COLLECTS
  v_remaining_amount := v_total_amount;
  v_handover_otp := lpad(floor(random() * 900000 + 100000)::text, 6, '0');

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
    payment_model,
    handover_otp,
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
    'PENDING',
    'UNPAID',
    'PENDING',
    'NOT_HELD',
    'OWNER_COLLECTS',
    v_handover_otp,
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

-- 5. Ensure execution privileges
GRANT EXECUTE ON FUNCTION public.transition_booking_status(UUID, VARCHAR) TO service_role, authenticated;
GRANT EXECUTE ON FUNCTION public.create_booking_transaction(UUID, UUID, DATE, DATE, UUID) TO service_role;

COMMIT;

-- 6. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
