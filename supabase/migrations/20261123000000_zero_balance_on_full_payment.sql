-- ==============================================================================
-- Migration: Zero Handover Balance on Full Payment Confirmation
-- Version: 20261123000000
-- ==============================================================================

BEGIN;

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
  v_total_invoice NUMERIC;
  v_is_paid_in_full BOOLEAN;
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

  -- Authoritative invoice calculation (rupees)
  v_total_invoice := COALESCE(
    v_booking.total_amount,
    ((COALESCE(v_booking.total_trip_paise, 0) + COALESCE(v_booking.deposit_paise, 0)) / 100.0),
    0
  );

  -- Determine if booking is paid in full:
  -- Explicit 'PAID' or 'FULL_HELD', paid amount covers invoice (within 1 rupee), or zero remaining balance
  v_is_paid_in_full := (
    p_payment_status = 'PAID'
    OR p_escrow_status = 'FULL_HELD'
    OR (v_total_invoice > 0 AND p_amount >= (v_total_invoice - 1.0))
    OR (COALESCE(v_booking.balance_handover_paise, ROUND(COALESCE(v_booking.remaining_amount, 0) * 100)) <= 0)
  );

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

  -- Explicitly zero balance_handover_paise and remaining_amount when booking is paid in full
  UPDATE public.bookings
  SET 
    escrow_status = CASE WHEN v_is_paid_in_full THEN 'FULL_HELD'::public.escrow_status ELSE p_escrow_status END,
    payment_status = CASE WHEN v_is_paid_in_full THEN 'PAID' ELSE p_payment_status END,
    status = v_effective_status,
    booking_status = v_effective_booking_status,
    razorpay_payment_id = p_payment_id,
    lock_expires_at = NULL,
    remaining_amount = CASE WHEN v_is_paid_in_full THEN 0 ELSE remaining_amount END,
    balance_handover_paise = CASE WHEN v_is_paid_in_full THEN 0 ELSE balance_handover_paise END,
    updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object('success', true, 'booking_id', p_booking_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) TO service_role;

COMMIT;
