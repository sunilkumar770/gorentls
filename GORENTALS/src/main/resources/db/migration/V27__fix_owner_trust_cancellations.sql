-- Migration: Fix Owner Trust Score Cancellation Rate Calculations
-- Path: GORENTALS/src/main/resources/db/migration/V27__fix_owner_trust_cancellations.sql

-- 1. Redefine public.recalculate_user_trust_score to compute role-specific cancellation rates
CREATE OR REPLACE FUNCTION public.recalculate_user_trust_score(p_user_id UUID)
RETURNS VOID AS $$
DECLARE
    v_avg_rating NUMERIC(3,2);
    v_total_reviews INTEGER;
    v_total_bookings INTEGER;
    v_completed_bookings INTEGER;
    v_cancelled_bookings INTEGER;
    v_disputed_bookings INTEGER;
    v_completion_rate NUMERIC(5,2);
    v_cancellation_rate NUMERIC(5,2);
    v_dispute_rate NUMERIC(5,2);
    v_kyc_approved BOOLEAN;
    v_reputation_score NUMERIC(5,2);
    v_is_owner BOOLEAN;
BEGIN
    -- Get review metrics (only approved reviews)
    SELECT AVG(rating), COUNT(*)
    INTO v_avg_rating, v_total_reviews
    FROM public.reviews
    WHERE reviewee_id = p_user_id AND moderation_status = 'APPROVED';

    -- Check if the user is an owner (has listings)
    SELECT EXISTS(SELECT 1 FROM public.listings WHERE owner_id = p_user_id) INTO v_is_owner;

    IF v_is_owner THEN
        -- Calculate as OWNER (for bookings of their listings)
        -- Exclude draft/abandoned checkouts (unpaid booking intents)
        SELECT 
            COUNT(*),
            COUNT(*) FILTER (WHERE b.booking_status = 'COMPLETED'),
            COUNT(*) FILTER (WHERE b.booking_status = 'CANCELLED' AND b.cancellation_reason IN ('OWNER_CANCELLED', 'OWNER_REJECTED')),
            COUNT(*) FILTER (WHERE b.booking_status = 'DISPUTED')
        INTO 
            v_total_bookings,
            v_completed_bookings,
            v_cancelled_bookings,
            v_disputed_bookings
        FROM public.bookings b
        JOIN public.listings l ON b.listing_id = l.id
        WHERE l.owner_id = p_user_id
          AND b.booking_status != 'PENDING_PAYMENT'
          AND NOT (b.status = 'CANCELLED' AND b.cancellation_reason IN ('USER_DISMISSED', 'PAYMENT_FAILED', 'PAYMENT_NOT_INITIATED', 'PAYMENT_TIMEOUT'));
    ELSE
        -- Calculate as RENTER (for bookings they rented)
        SELECT 
            COUNT(*),
            COUNT(*) FILTER (WHERE b.booking_status = 'COMPLETED'),
            COUNT(*) FILTER (WHERE b.booking_status = 'CANCELLED' AND b.cancellation_reason = 'RENTER_CANCELLED'),
            COUNT(*) FILTER (WHERE b.booking_status = 'DISPUTED')
        INTO 
            v_total_bookings,
            v_completed_bookings,
            v_cancelled_bookings,
            v_disputed_bookings
        FROM public.bookings b
        WHERE b.renter_id = p_user_id
          AND b.booking_status != 'PENDING_PAYMENT'
          AND NOT (b.status = 'CANCELLED' AND b.cancellation_reason IN ('USER_DISMISSED', 'PAYMENT_FAILED', 'PAYMENT_NOT_INITIATED', 'PAYMENT_TIMEOUT'));
    END IF;

    -- Require at least 3 bookings to calculate public reputation metrics
    IF v_total_bookings >= 3 THEN
        v_completion_rate := (v_completed_bookings::NUMERIC / v_total_bookings) * 100;
        v_cancellation_rate := (v_cancelled_bookings::NUMERIC / v_total_bookings) * 100;
        v_dispute_rate := (v_disputed_bookings::NUMERIC / v_total_bookings) * 100;
        
        -- Check KYC status
        SELECT (kyc_status = 'APPROVED')
        INTO v_kyc_approved
        FROM public.user_profiles
        WHERE user_id = p_user_id;

        v_kyc_approved := COALESCE(v_kyc_approved, FALSE);

        -- Reputation Score formula (Updated KYC contribution to +30)
        v_reputation_score := (COALESCE(v_avg_rating, 5.0) / 5.0) * 40 
                              + (v_completion_rate / 100.0) * 20 
                              - (v_cancellation_rate / 100.0) * 15 
                              - (v_dispute_rate / 100.0) * 15;

        -- Apply KYC Bonus (+30 pts)
        IF v_kyc_approved THEN
            v_reputation_score := v_reputation_score + 30;
        END IF;

        -- Clamp Reputation Score
        IF v_reputation_score > 100 THEN
            v_reputation_score := 100.00;
        ELSIF v_reputation_score < 0 THEN
            v_reputation_score := 0.00;
        END IF;
    ELSE
        -- Insufficient data outputs default values or defaults + KYC
        SELECT (kyc_status = 'APPROVED')
        INTO v_kyc_approved
        FROM public.user_profiles
        WHERE user_id = p_user_id;
        
        v_kyc_approved := COALESCE(v_kyc_approved, FALSE);
        v_completion_rate := NULL;
        v_cancellation_rate := NULL;
        v_dispute_rate := NULL;
        v_reputation_score := CASE WHEN v_kyc_approved THEN 100.00 ELSE 85.00 END;
    END IF;

    -- Upsert trust score
    INSERT INTO public.trust_scores (
        user_id, average_rating, total_reviews, completion_rate, 
        cancellation_rate, dispute_rate, reputation_score, updated_at
    )
    VALUES (
        p_user_id, v_avg_rating, v_total_reviews, v_completion_rate, 
        v_cancellation_rate, v_dispute_rate, v_reputation_score, NOW()
    )
    ON CONFLICT (user_id) DO UPDATE
    SET 
        average_rating = EXCLUDED.average_rating,
        total_reviews = EXCLUDED.total_reviews,
        completion_rate = EXCLUDED.completion_rate,
        cancellation_rate = EXCLUDED.cancellation_rate,
        dispute_rate = EXCLUDED.dispute_rate,
        reputation_score = EXCLUDED.reputation_score,
        updated_at = EXCLUDED.updated_at;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 2. Redefine public.transition_booking_status to correctly set the cancellation_reason initiator
CREATE OR REPLACE FUNCTION public.transition_booking_status(
  p_booking_id UUID,
  p_new_status VARCHAR(50),
  p_caller_id UUID,
  p_caller_role VARCHAR(50)
) RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_current VARCHAR(50);
  v_is_owner BOOLEAN;
  v_is_renter BOOLEAN;
  v_is_admin BOOLEAN;
  v_is_valid BOOLEAN;
  v_owner_id UUID;
  v_refund_amount NUMERIC(12,2);
BEGIN
  -- A. Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  v_current := v_booking.booking_status;
  
  -- Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;

  v_is_owner := (v_owner_id = p_caller_id);
  v_is_renter := (v_booking.renter_id = p_caller_id);
  v_is_admin := (p_caller_role IN ('ADMIN', 'SUPER_ADMIN'));

  -- B. RBAC Validation on state transition authorization
  CASE p_new_status
    WHEN 'CONFIRMED', 'IN_USE', 'RETURNED', 'COMPLETED', 'NO_SHOW', 'DISPUTED' THEN
      IF NOT v_is_owner AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Only the listing owner or admin can perform this action';
      END IF;
    WHEN 'CANCELLED' THEN
      IF NOT v_is_owner AND NOT v_is_renter AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Not authorized to cancel this booking';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported direct status transition to: %', p_new_status;
  END CASE;

  -- C. Validate state machine transition pathway
  v_is_valid := FALSE;
  CASE v_current
    WHEN 'PENDING_PAYMENT' THEN
      IF p_new_status IN ('PENDING', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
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

  -- D. Execute state transition side-effects
  -- Blocked date calendar updates
  IF p_new_status = 'CONFIRMED' THEN
    IF NOT EXISTS (SELECT 1 FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id) THEN
      INSERT INTO public.blocked_dates (listing_id, booking_id, start_date, end_date, reason, created_at)
      VALUES (v_booking.listing_id, p_booking_id, v_booking.start_date, v_booking.end_date, 'BOOKING', NOW());
    END IF;
  ELSIF p_new_status = 'CANCELLED' THEN
    DELETE FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id;
  END IF;

  -- E. Handle Escrow status updates and refund outbox enqueue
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
      -- Apply renter cancellation time-bands
      IF v_is_renter THEN
        DECLARE
          v_hours_until_start INTEGER;
          v_advance_refund_fraction NUMERIC(4,2);
          v_advance_refund NUMERIC(12,2);
        BEGIN
          v_hours_until_start := EXTRACT(EPOCH FROM (v_booking.start_date::timestamp - NOW())) / 3600;
          
          IF v_hours_until_start >= 72 THEN
            v_advance_refund_fraction := 1.00;
          ELSIF v_hours_until_start >= 24 THEN
            v_advance_refund_fraction := 0.50;
          ELSE
            v_advance_refund_fraction := 0.00;
          END IF;

          v_advance_refund := ROUND(COALESCE(v_booking.advance_amount, 0) * v_advance_refund_fraction, 2);
          v_refund_amount := v_advance_refund + COALESCE(v_booking.security_deposit, 0) + COALESCE(v_booking.remaining_amount, 0);
        END;
      ELSE
        -- Owner or Admin cancels: 100% refund of advance + deposit + remaining
        v_refund_amount := COALESCE(v_booking.advance_amount, 0) + COALESCE(v_booking.security_deposit, 0) + COALESCE(v_booking.remaining_amount, 0);
      END IF;

      -- Enqueue outbox job if there is a refund amount and payment ID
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
