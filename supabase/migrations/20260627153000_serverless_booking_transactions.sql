-- Migration: 20260627153000_serverless_booking_transactions.sql
-- Description: Atomic stored procedures for serverless booking creation, status transitions, refund splits, and payout executions.

-- Recreate ledger_transactions table locally if it has diverged columns (e.g. payment_id)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'ledger_transactions' AND column_name = 'payment_id'
  ) THEN
    DROP TABLE IF EXISTS public.ledger_transactions CASCADE;
  END IF;
END $$;

-- Recreate correct ledger_transactions structure if dropped or missing
CREATE TABLE IF NOT EXISTS public.ledger_transactions (
    id              UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id      UUID            NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
    account         public.ledger_account  NOT NULL,
    direction       VARCHAR(10)     NOT NULL,
    amount          NUMERIC(14,2)   NOT NULL CHECK (amount > 0),
    description     VARCHAR(500)    NOT NULL,
    reference_id    VARCHAR(255),
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

-- Ensure required enum values exist in public.ledger_account
ALTER TYPE public.ledger_account ADD VALUE IF NOT EXISTS 'BANK_SETTLEMENT';
ALTER TYPE public.ledger_account ADD VALUE IF NOT EXISTS 'SECURITY_HOLD';
ALTER TYPE public.ledger_account ADD VALUE IF NOT EXISTS 'TAX_TDS';
ALTER TYPE public.ledger_account ADD VALUE IF NOT EXISTS 'TAX_TCS';

-- 1. Atomic Booking Creation and Overlap Lock Check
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

  -- B. Check overlapping bookings (excluding cancelled/rejected, and excluding expired PENDING_PAYMENT drafts > 15m)
  SELECT EXISTS (
    SELECT 1 FROM public.bookings
    WHERE listing_id = p_listing_id
      AND booking_status NOT IN ('CANCELLED', 'REJECTED')
      AND NOT (
        booking_status = 'PENDING_PAYMENT' 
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
    'PENDING',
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

-- 2. Unified Booking Status Lifecycle State Machine Stored Procedure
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

-- 3. Atomic Cancellation / Refund Splits and Ledger Posting
CREATE OR REPLACE FUNCTION public.process_refund_split(
  p_booking_id UUID,
  p_refund_amount NUMERIC,
  p_reason TEXT,
  p_rp_refund_id TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_security_deposit NUMERIC(12,2);
  v_advance_amount NUMERIC(12,2);
  v_remaining_amount NUMERIC(12,2);
  v_total_held NUMERIC(12,2);
  v_cancellation_fee NUMERIC(12,2);
  v_platform_fee NUMERIC(12,2);
  v_owner_amount NUMERIC(12,2);
  v_owner_id UUID;
  v_security_deposit_bal NUMERIC(12,2);
  v_to_refund_from_security NUMERIC(12,2);
  v_to_refund_from_escrow NUMERIC(12,2);
  v_owner_ytd_payouts NUMERIC(12,2);
  v_tds_amount NUMERIC(12,2);
  v_net_payout_amount NUMERIC(12,2);
  v_fund_account_id VARCHAR(100);
BEGIN
  -- A. Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  IF v_booking.escrow_status NOT IN ('ADVANCE_HELD', 'FULL_HELD') THEN
    RAISE EXCEPTION 'Cannot refund booking: No funds held in escrow';
  END IF;

  -- B. Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing owner not found';
  END IF;

  v_security_deposit := COALESCE(v_booking.security_deposit, 0);
  v_advance_amount := COALESCE(v_booking.advance_amount, 0);
  v_remaining_amount := COALESCE(v_booking.remaining_amount, 0);
  
  IF v_booking.escrow_status = 'FULL_HELD' THEN
    v_total_held := v_advance_amount + v_remaining_amount + v_security_deposit;
  ELSE
    v_total_held := v_advance_amount;
  END IF;

  v_cancellation_fee := GREATEST(0.00, v_total_held - p_refund_amount);

  -- C. Ledger Posts: Refund to Renter
  -- Determine current security deposit balance in ledger
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_security_deposit_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'SECURITY_HOLD';

  v_to_refund_from_security := LEAST(v_security_deposit_bal, p_refund_amount);
  v_to_refund_from_escrow := p_refund_amount - v_to_refund_from_security;

  -- Write Security Deposit Refund splits
  IF v_to_refund_from_security > 0 THEN
    -- DEBIT SECURITY_HOLD
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'SECURITY_HOLD', 'DEBIT', v_to_refund_from_security, 'Refund security deposit portion to renter: ' || p_reason, p_rp_refund_id, NOW());
    -- CREDIT BANK_SETTLEMENT
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT', 'CREDIT', v_to_refund_from_security, 'Refund security deposit portion to renter: ' || p_reason, p_rp_refund_id, NOW());
  END IF;

  -- Write Escrow Rental Refund splits
  IF v_to_refund_from_escrow > 0 THEN
    -- DEBIT RENTER_ESCROW
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_to_refund_from_escrow, 'Refund renter escrow portion to renter: ' || p_reason, p_rp_refund_id, NOW());
    -- CREDIT BANK_SETTLEMENT
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT', 'CREDIT', v_to_refund_from_escrow, 'Refund renter escrow portion to renter: ' || p_reason, p_rp_refund_id, NOW());
  END IF;

  -- D. Ledger Posts: Cancellation forfeit fee splits
  IF v_cancellation_fee > 0 THEN
    v_platform_fee := ROUND(v_cancellation_fee * 0.05, 2);
    v_owner_amount := v_cancellation_fee - v_platform_fee;

    -- Platform fee: DEBIT RENTER_ESCROW, CREDIT PLATFORM_FEE
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_platform_fee, 'Platform cancellation fee commission', p_rp_refund_id, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'PLATFORM_FEE', 'CREDIT', v_platform_fee, 'Platform cancellation fee commission', p_rp_refund_id, NOW());

    -- Owner portion: DEBIT RENTER_ESCROW, CREDIT OWNER_ESCROW
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_owner_amount, 'Owner cancellation fee share', p_rp_refund_id, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'CREDIT', v_owner_amount, 'Owner cancellation fee share', p_rp_refund_id, NOW());

    -- E. Payout Queueing: Schedule Owner cancellation share transfer
    -- Resolve owner YTD payouts for TDS check (₹5,00,000 threshold)
    SELECT COALESCE(SUM(net_amount), 0) INTO v_owner_ytd_payouts
    FROM public.payouts
    WHERE owner_id = v_owner_id AND status = 'SUCCESS'
      AND created_at >= date_trunc('year', NOW());

    -- Apply 0.1% TDS if YTD + current share > ₹5,00,000
    IF (v_owner_ytd_payouts + v_owner_amount) > 500000.00 THEN
      v_tds_amount := ROUND(v_owner_amount * 0.001, 2);
    ELSE
      v_tds_amount := 0.00;
    END IF;

    v_net_payout_amount := v_owner_amount - v_tds_amount;

    IF v_net_payout_amount > 0 THEN
      SELECT fund_account_id INTO v_fund_account_id
      FROM public.owner_payout_accounts
      WHERE owner_id = v_owner_id AND status = 'VERIFIED'
      LIMIT 1;

      INSERT INTO public.payouts (
        booking_id,
        owner_id,
        status,
        gross_amount,
        tds_amount,
        net_amount,
        fund_account_id,
        scheduled_at,
        created_at,
        updated_at
      ) VALUES (
        p_booking_id,
        v_owner_id,
        'PENDING',
        v_owner_amount,
        v_tds_amount,
        v_net_payout_amount,
        COALESCE(v_fund_account_id, 'MOCK_ACCOUNT'),
        NOW(),
        NOW(),
        NOW()
      );
    END IF;
  END IF;

  -- F. Update final Booking states
  UPDATE public.bookings
  SET escrow_status = 'REFUNDED',
      booking_status = 'CANCELLED',
      status = 'CANCELLED',
      updated_at = NOW()
  WHERE id = p_booking_id;
END;
$$;

-- 4. Atomic Payout Splits and Platform Deductions
CREATE OR REPLACE FUNCTION public.process_payout_split(
  p_booking_id UUID,
  p_owner_annual_running NUMERIC
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_base NUMERIC(12,2);
  v_platform_fee NUMERIC(12,2);
  v_tcs_amount NUMERIC(12,2);
  v_tds_amount NUMERIC(12,2);
  v_deposit_bal NUMERIC(12,2);
  v_owner_gross NUMERIC(12,2);
  v_net_payout_amount NUMERIC(12,2);
  v_fund_account_id VARCHAR(100);
  v_owner_id UUID;
  v_escrow_bal NUMERIC(12,2);
  v_tcs_rate NUMERIC(4,2) := 0.01; -- 1.00% TCS
  v_tds_rate NUMERIC(4,3) := 0.001; -- 0.10% TDS
BEGIN
  -- A. Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  -- B. Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing owner not found';
  END IF;

  -- C. Validate RENTER_ESCROW balance matches total rental subtotal
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_escrow_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'RENTER_ESCROW';

  IF v_escrow_bal != (v_booking.total_amount - v_booking.security_deposit) THEN
    RAISE EXCEPTION 'Escrow balance % does not match expected % for booking %', v_escrow_bal, (v_booking.total_amount - v_booking.security_deposit), p_booking_id;
  END IF;

  v_base := v_booking.total_amount - v_booking.security_deposit - v_booking.platform_fee - v_booking.gst_amount;
  v_platform_fee := v_booking.platform_fee;
  
  -- TCS is 1% of net taxable value (base + GST)
  v_tcs_amount := ROUND((v_base + v_booking.gst_amount) * v_tcs_rate, 2);
  
  -- Resolve SECURITY_HOLD balance
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_deposit_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'SECURITY_HOLD';

  v_owner_gross := v_base;
  
  -- TDS calculation (0.1% of gross if YTD + gross > 5L)
  IF (p_owner_annual_running + v_owner_gross) > 500000.00 THEN
    v_tds_amount := ROUND(v_owner_gross * v_tds_rate, 2);
  ELSE
    v_tds_amount := 0.00;
  END IF;

  v_net_payout_amount := v_base - v_tcs_amount - v_tds_amount;

  -- D. Ledger Posts: Platform Fee & Taxes Splits
  -- Allocate base to owner escrow: DEBIT RENTER_ESCROW, CREDIT OWNER_ESCROW
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'OWNER_ESCROW', 'CREDIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());

  -- Platform commission: DEBIT RENTER_ESCROW, CREDIT PLATFORM_FEE
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'PLATFORM_FEE', 'CREDIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());

  -- TCS withholding: DEBIT OWNER_ESCROW, CREDIT TAX_TCS
  IF v_tcs_amount > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'DEBIT', v_tcs_amount, 'TCS collected under CGST Section 52', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'TAX_TCS', 'CREDIT', v_tcs_amount, 'TCS collected under CGST Section 52', NULL, NOW());
  END IF;

  -- TDS withholding: DEBIT OWNER_ESCROW, CREDIT TAX_TDS
  IF v_tds_amount > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'DEBIT', v_tds_amount, 'TDS withheld under Section 194-O', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'TAX_TDS', 'CREDIT', v_tds_amount, 'TDS withheld under Section 194-O', NULL, NOW());
  END IF;

  -- Refund security deposit back to renter (released to bank): DEBIT SECURITY_HOLD, CREDIT BANK_SETTLEMENT
  IF v_deposit_bal > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'SECURITY_HOLD', 'DEBIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT', 'CREDIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());
  END IF;

  -- E. Queue Payout Job
  SELECT fund_account_id INTO v_fund_account_id
  FROM public.owner_payout_accounts
  WHERE owner_id = v_owner_id AND status = 'VERIFIED'
  LIMIT 1;

  INSERT INTO public.payouts (
    booking_id,
    owner_id,
    status,
    gross_amount,
    tds_amount,
    net_amount,
    fund_account_id,
    scheduled_at,
    created_at,
    updated_at
  ) VALUES (
    p_booking_id,
    v_owner_id,
    'PENDING',
    v_owner_gross,
    v_tds_amount,
    v_net_payout_amount,
    COALESCE(v_fund_account_id, 'MOCK_ACCOUNT'),
    NOW(),
    NOW(),
    NOW()
  );

  -- Transition final booking states
  UPDATE public.bookings
  SET escrow_status = 'READY_FOR_PAYOUT',
      booking_status = 'COMPLETED',
      status = 'COMPLETED',
      updated_at = NOW()
  WHERE id = p_booking_id;
END;
$$;

-- 5. Atomic Payout Confirmation Split Posting
CREATE OR REPLACE FUNCTION public.process_payout_success(
  p_booking_id UUID,
  p_rp_payout_id TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_payout public.payouts%ROWTYPE;
BEGIN
  -- A. Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  -- B. Fetch and lock payout record
  SELECT * INTO v_payout FROM public.payouts WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout record not found';
  END IF;

  IF v_payout.status = 'SUCCESS' THEN
    RETURN; -- Already processed
  END IF;

  -- C. Update Payout status
  UPDATE public.payouts
  SET status = 'SUCCESS',
      rp_payout_id = p_rp_payout_id,
      executed_at = NOW(),
      updated_at = NOW()
  WHERE id = v_payout.id;

  -- D. Ledger Posts: Debit OWNER_ESCROW, Credit BANK_SETTLEMENT for the transfer
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'OWNER_ESCROW', 'DEBIT', v_payout.net_amount, 'Net payout transferred to owner bank/UPI', p_rp_payout_id, NOW());

  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'BANK_SETTLEMENT', 'CREDIT', v_payout.net_amount, 'Net payout transferred to owner bank/UPI', p_rp_payout_id, NOW());

  -- E. Update final Booking escrow state
  UPDATE public.bookings
  SET escrow_status = 'PAID_OUT',
      updated_at = NOW()
  WHERE id = p_booking_id;
END;
$$;

-- 6. Atomic Payment Confirmation splits posting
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
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
BEGIN
  -- Execute everything inside one atomic transaction
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Booking not found');
  END IF;

  -- Insert payment only if it does not already exist
  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
    INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
    VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
  END IF;

  -- Split ledger rows for payments only if ledger entry does not exist
  IF NOT EXISTS (SELECT 1 FROM public.ledger_transactions WHERE reference_id = p_payment_id) THEN
    IF p_payment_kind = 'ADVANCE' AND COALESCE(v_booking.security_deposit, 0) > 0 THEN
      IF (p_amount - v_booking.security_deposit) > 0 THEN
        -- DEBIT Bank Settlement
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount - v_booking.security_deposit, 'Advance rental payment held in escrow', p_payment_id, now());

        -- CREDIT Renter Escrow
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', p_amount - v_booking.security_deposit, 'Advance rental payment held in escrow', p_payment_id, now());
      END IF;

      -- DEBIT Bank Settlement for Deposit
      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', v_booking.security_deposit, 'Security deposit held', p_payment_id, now());

      -- CREDIT Security Hold
      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'SECURITY_HOLD'::public.ledger_account, 'CREDIT', v_booking.security_deposit, 'Security deposit held', p_payment_id, now());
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
    status = p_status,
    booking_status = p_booking_status,
    razorpay_payment_id = p_payment_id,
    updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object('success', true, 'booking_id', p_booking_id);
END;
$$;

-- 7. pg_cron Schedulers Configuration (Optional/Dynamic enablement)
DO $$ 
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    
    -- Unschedule existing jobs to avoid duplicates during schema re-runs
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cron' AND c.relname = 'job') THEN
      IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'payout-engine-job') THEN
        PERFORM cron.unschedule('payout-engine-job');
      END IF;
      IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'refund-retry-job') THEN
        PERFORM cron.unschedule('refund-retry-job');
      END IF;
    END IF;

    -- Schedule payout engine every 15 minutes using $job$ quoting
    PERFORM cron.schedule(
      'payout-engine-job',
      '*/15 * * * *',
      $job$SELECT net.http_post(
          url := 'http://localhost:3000/api/jobs/payout-engine',
          headers := '{"Content-Type": "application/json", "X-Cron-Secret": "cron_test_secret"}'::jsonb
        )$job$
    );

    -- Schedule refund retry every 1 minute using $job$ quoting
    PERFORM cron.schedule(
      'refund-retry-job',
      '* * * * *',
      $job$SELECT net.http_post(
          url := 'http://localhost:3000/api/jobs/refund-retry',
          headers := '{"Content-Type": "application/json", "X-Cron-Secret": "cron_test_secret"}'::jsonb
        )$job$
    );
  ELSE
    RAISE NOTICE 'pg_cron extension not available. Skipping cron scheduling.';
  END IF;
END $$;
