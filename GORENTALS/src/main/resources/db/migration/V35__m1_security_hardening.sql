-- Migration: V35__m1_security_hardening
-- Author: @sunilkumar770
-- Date: 2026-08-29
-- Description: M1 Database and Security Hardening (VULN-01, VULN-02, VULN-03, VULN-05, VULN-06)

-- 1. Redefine transition_booking_status SP without client-supplied roles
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
  -- Derive caller identity and admin status strictly from session
  v_caller_id := auth.uid();
  v_is_admin := (auth.role() = 'service_role' OR (v_caller_id IS NOT NULL AND public.is_admin(v_caller_id)));

  -- Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  v_current := v_booking.booking_status;
  
  -- Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;

  v_is_owner := (v_caller_id IS NOT NULL AND v_owner_id = v_caller_id);
  v_is_renter := (v_caller_id IS NOT NULL AND v_booking.renter_id = v_caller_id);

  -- RBAC Validation on state transition authorization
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

  -- Validate state machine transition pathway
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

  -- Execute state transition side-effects
  IF p_new_status = 'CONFIRMED' THEN
    IF NOT EXISTS (SELECT 1 FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id) THEN
      INSERT INTO public.blocked_dates (listing_id, booking_id, start_date, end_date, reason, created_at)
      VALUES (v_booking.listing_id, p_booking_id, v_booking.start_date, v_booking.end_date, 'BOOKING', NOW());
    END IF;
  ELSIF p_new_status = 'CANCELLED' THEN
    DELETE FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id;
  END IF;

  -- Handle Escrow status updates and refund outbox enqueue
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
    SET escrow_status = 'READY_FOR_PAYOUT',
        booking_status = 'RETURNED',
        status = 'RETURNED',
        returned_at = NOW(),
        dispute_window_ends_at = NOW() + INTERVAL '24 hours',
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;

  ELSIF p_new_status = 'CANCELLED' THEN
    IF v_booking.escrow_status IN ('ADVANCE_HELD', 'FULL_HELD') THEN
      IF v_is_renter THEN
        DECLARE
          v_hours_until_start INTEGER;
          v_advance_refund_fraction NUMERIC(4,2);
          v_advance_rental NUMERIC(12,2);
          v_paid_rental NUMERIC(12,2);
          v_rental_refund NUMERIC(12,2);
          v_security_deposit NUMERIC(12,2);
        BEGIN
          v_hours_until_start := EXTRACT(EPOCH FROM (v_booking.start_date::timestamp - NOW())) / 3600;
          
          IF v_hours_until_start >= 72 THEN
            v_advance_refund_fraction := 1.00;
          ELSIF v_hours_until_start >= 24 THEN
            v_advance_refund_fraction := 0.50;
          ELSE
            v_advance_refund_fraction := 0.00;
          END IF;

          v_security_deposit := COALESCE(v_booking.security_deposit, 0);
          v_advance_rental := GREATEST(0.00, COALESCE(v_booking.advance_amount, 0) - v_security_deposit);
          
          IF v_booking.escrow_status = 'FULL_HELD' THEN
            v_paid_rental := v_advance_rental + COALESCE(v_booking.remaining_amount, 0);
          ELSE
            v_paid_rental := v_advance_rental;
          END IF;

          v_rental_refund := ROUND(v_paid_rental * v_advance_refund_fraction, 2);
          v_refund_amount := v_rental_refund + v_security_deposit;
        END;
      ELSE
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
      END IF;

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

-- 2. Create store_public_ratings secure view
CREATE OR REPLACE VIEW public.store_public_ratings
WITH (security_barrier = true) AS
SELECT 
    user_id,
    store_name,
    store_type,
    google_rating,
    google_review_count,
    google_business_url
FROM public.owner_kyc_applications
WHERE status = 'APPROVED';
