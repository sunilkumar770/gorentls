-- Migration: 20260629000001_fix_ghost_bookings.sql
-- Description: Releases dates on failed/abandoned payments — ghost booking bug

-- ─────────────────────────────────────────────────
-- 1. Add cancellation_reason column to bookings
-- ─────────────────────────────────────────────────
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

-- ─────────────────────────────────────────────────
-- 2. Add EXPIRED to the bookings status CHECK constraint
-- ─────────────────────────────────────────────────
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_status_check;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_status_check
  CHECK (status IN (
    'PENDING_PAYMENT',
    'CONFIRMED',
    'CANCELLED',
    'EXPIRED',
    'IN_PROGRESS',
    'IN_USE',
    'COMPLETED',
    'DISPUTED',
    'PENDING',
    'ACTIVE'
  ));

-- ─────────────────────────────────────────────────
-- 3. Update create_booking_transaction to exclude
--    EXPIRED status from overlap checks
-- ─────────────────────────────────────────────────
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
  -- A. Lock listing using FOR UPDATE to serialize booking attempts for this listing
  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  -- B. Check overlapping bookings (excluding cancelled/rejected/expired, and excluding expired PENDING_PAYMENT drafts > 15m)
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

  -- C. Check manual blocks in blocked_dates table
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_dates
    WHERE listing_id = p_listing_id
      AND (start_date <= p_end_date AND end_date >= p_start_date)
  ) INTO v_is_blocked;

  IF v_is_blocked THEN
    RAISE EXCEPTION 'This item is blocked for the selected dates';
  END IF;

  -- D. Retrieve and validate the pricing intent quote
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

  -- E. Perform final calculation splits
  v_total_days := p_end_date - p_start_date;
  v_base_rental := v_intent.rental_amount;
  v_deposit := v_intent.security_deposit;
  v_platform_fee := ROUND(v_base_rental * 0.05, 2);
  v_gst := 0.00; -- GST is 0% in Phase 1
  v_total_amount := v_intent.total_amount;
  
  -- Deposit is always collected upfront; advancePct applies only to the subtotal
  v_advance_amount := ROUND((v_base_rental + v_platform_fee + v_gst) * v_intent.advance_pct, 2) + v_deposit;
  v_remaining_amount := v_total_amount - v_advance_amount;

  -- F. Create booking record in PENDING_PAYMENT status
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
    NOW(),
    NOW()
  ) RETURNING * INTO v_booking;

  -- G. Mark the booking intent as converted to prevent reuse
  UPDATE public.booking_intents SET status = 'converted' WHERE id = p_quote_id;

  RETURN v_booking;
END;
$$;

-- ─────────────────────────────────────────────────
-- 4. Create expire_pending_bookings() sweep function
-- ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.expire_pending_bookings()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expired_no_order INT := 0;
  v_expired_no_payment INT := 0;
BEGIN
  -- Pass 1: PENDING_PAYMENT with no Razorpay order created after 15 minutes
  UPDATE public.bookings
  SET
    status = 'EXPIRED',
    cancellation_reason = 'PAYMENT_NOT_INITIATED',
    updated_at = NOW()
  WHERE status = 'PENDING_PAYMENT'
    AND razorpay_order_id IS NULL
    AND created_at < NOW() - INTERVAL '15 minutes';

  GET DIAGNOSTICS v_expired_no_order = ROW_COUNT;

  -- Pass 2: PENDING_PAYMENT with Razorpay order but no captured payment after 30 minutes
  UPDATE public.bookings b
  SET
    status = 'EXPIRED',
    cancellation_reason = 'PAYMENT_TIMEOUT',
    updated_at = NOW()
  WHERE b.status = 'PENDING_PAYMENT'
    AND b.razorpay_order_id IS NOT NULL
    AND b.created_at < NOW() - INTERVAL '30 minutes'
    AND NOT EXISTS (
      SELECT 1
      FROM public.payments p
      WHERE p.booking_id = b.id
        AND p.status = 'CAPTURED'
    );

  GET DIAGNOSTICS v_expired_no_payment = ROW_COUNT;

  RAISE NOTICE '[expire_pending_bookings] Expired % (no order) + % (payment timeout) bookings',
    v_expired_no_order, v_expired_no_payment;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cron' AND c.relname = 'job') THEN
      IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'expire-pending-bookings') THEN
        PERFORM cron.unschedule('expire-pending-bookings');
      END IF;
    END IF;

    PERFORM cron.schedule(
      'expire-pending-bookings',
      '*/5 * * * *',
      'SELECT public.expire_pending_bookings();'
    );
  ELSE
    RAISE NOTICE 'pg_cron extension not found, skipping expire-pending-bookings scheduling';
  END IF;
END $$;

-- ─────────────────────────────────────────────────
-- 6. Immediately clean up existing ghost bookings
-- ─────────────────────────────────────────────────
SELECT public.expire_pending_bookings();
