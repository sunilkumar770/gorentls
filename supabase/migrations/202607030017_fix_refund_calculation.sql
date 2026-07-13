-- Migration: Fix Refund Calculation Overages and Double-Refunds
-- Created: 2026-07-13
-- Scope: public.transition_booking_status and public.process_refund_split

-- 1. Redefine process_refund_split to correct total held calculation (prevent double-counting security deposit)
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
  
  -- Correction: v_advance_amount already includes v_security_deposit. Do not add it again.
  IF v_booking.escrow_status = 'FULL_HELD' THEN
    v_total_held := v_advance_amount + v_remaining_amount;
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


-- 2. Redefine transition_booking_status to correct cancellation refund calculation logic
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
          -- advance_amount already includes security_deposit. Subtract it to isolate the rental portion.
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
        -- Owner or Admin cancels: 100% refund of all paid amounts (advance_amount already contains deposit)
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
