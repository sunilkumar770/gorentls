-- ==============================================================================
-- PAY-12 / REF-07: Late-Capture Recovery (No Nonexistent REFUND_PENDING Enum)
-- ==============================================================================
-- Verified schema fact:
--   public.escrow_status (20260520105541 + 20261107235959) does NOT contain
--   'REFUND_PENDING'. Setting escrow_status = 'REFUND_PENDING' in
--   confirm_payment_and_booking (20261210000000:1400) fails at runtime (22P02).
--
-- Fix (uses existing enum 'ON_HOLD' + payment_status = 'NEEDS_REFUND' + durable
-- refund_outbox — keeping custody separate from refund progress):
-- 1. confirm_payment_and_booking(): on LOCK_EXPIRED_DATES_CONFLICT:
--    - Records CAPTURED payment (idempotent on razorpay_payment_id).
--    - Posts balanced DEBIT BANK_SETTLEMENT / CREDIT RENTER_ESCROW for p_amount
--      (NO fabricated SECURITY_HOLD / platform deposit).
--    - Enqueues ONE durable public.refund_outbox row (status='PENDING',
--      idempotent per payment_id).
--    - Updates booking to CANCELLED / NEEDS_REFUND / ON_HOLD::escrow_status.
-- 2. process_refund_split():
--    - Allows ON_HOLD ONLY when payment_status = 'NEEDS_REFUND' (in addition to
--      ADVANCE_HELD / FULL_HELD).
--    - Computes total held from captured public.payments when NEEDS_REFUND or
--      FULL_HELD so full-payment legacy rows (advance_amount < captured) never
--      under-calculate refunds.
--    - Guards ledger inserts idempotently by reference_id = p_rp_refund_id.
--
-- Rollback: Pause automated expiry/refund workers and handle in-flight rows via
-- staffed manual queue. Never restore REFUND_PENDING or date-only completion.
-- ==============================================================================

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
  v_cap RECORD;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Booking not found');
  END IF;

  -- Lock listing fleet capacity before re-checking expired locks
  PERFORM pg_advisory_xact_lock(hashtextextended(v_booking.listing_id::text, 0));
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;

  IF p_payment_kind = 'ADVANCE' AND p_amount < (COALESCE(v_booking.advance_amount, (v_booking.advance_amount_paise / 100.0), 0) - 1.0) THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNDERPAID_AMOUNT', 'code', 'PAYMENT_AMOUNT_MISMATCH');
  END IF;

  v_total_invoice := COALESCE(
    v_booking.total_amount,
    ((COALESCE(v_booking.total_trip_paise, 0) + COALESCE(v_booking.deposit_paise, 0)) / 100.0),
    0
  );

  v_is_paid_in_full := (
    p_payment_status = 'PAID'
    OR p_escrow_status = 'FULL_HELD'
    OR (v_total_invoice > 0 AND p_amount >= (v_total_invoice - 1.0))
    OR (COALESCE(v_booking.balance_handover_paise, ROUND(COALESCE(v_booking.remaining_amount, 0) * 100)) <= 0)
  );

  -- Salvage expired lock ONLY if fleet capacity still supports this booking
  IF v_booking.status = 'EXPIRED' OR (v_booking.lock_expires_at IS NOT NULL AND v_booking.lock_expires_at < now() AND v_booking.status = 'PENDING_PAYMENT') THEN
    SELECT * INTO v_cap
    FROM public._check_fleet_interval_capacity(
      v_booking.listing_id,
      v_booking.start_date,
      GREATEST(v_booking.end_date, v_booking.start_date + 1),
      COALESCE(v_booking.units_requested, 1),
      v_booking.id,
      NULL
    );

    IF NOT COALESCE(v_cap.has_capacity, false) THEN
      -- 1. Record verified external capture once
      IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
        INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
        VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
      END IF;

      -- 2. Post balanced liability once (no fabricated SECURITY_HOLD deposit)
      IF NOT EXISTS (SELECT 1 FROM public.ledger_transactions WHERE reference_id = p_payment_id) THEN
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount, 'Late capture awaiting full refund (lock expired)', p_payment_id, now());

        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', p_amount, 'Late capture awaiting full refund (lock expired)', p_payment_id, now());
      END IF;

      -- 3. Enqueue one durable refund obligation (idempotent per payment_id)
      IF NOT EXISTS (SELECT 1 FROM public.refund_outbox WHERE payment_id = p_payment_id) THEN
        INSERT INTO public.refund_outbox (
          id, booking_id, payment_id, amount, reason, status, retry_count, next_retry_at, created_at, updated_at
        )
        VALUES (
          gen_random_uuid(), p_booking_id, p_payment_id, p_amount,
          'LOCK_EXPIRED_DATES_CONFLICT', 'PENDING', 0, now(), now(), now()
        );
      END IF;

      -- 4. Keep existing valid enum ON_HOLD; track refund need via payment_status
      UPDATE public.bookings
      SET
        status = 'CANCELLED',
        booking_status = 'CANCELLED',
        payment_status = 'NEEDS_REFUND',
        escrow_status = 'ON_HOLD'::public.escrow_status,
        razorpay_payment_id = COALESCE(razorpay_payment_id, p_payment_id),
        lock_expires_at = NULL,
        updated_at = now()
      WHERE id = p_booking_id;

      RETURN jsonb_build_object(
        'success', false,
        'error', 'LOCK_EXPIRED_DATES_CONFLICT',
        'code', 'NEEDS_REFUND',
        'escrow_status', 'ON_HOLD',
        'message', 'Reservation lock expired and all fleet units were booked by other renters. Payment captured, journaled, and queued for refund.'
      );
    ELSE
      v_effective_status := 'CONFIRMED';
      v_effective_booking_status := 'CONFIRMED';
    END IF;
  ELSE
    IF p_status IN ('PENDING', 'PENDING_PAYMENT') THEN
      v_effective_status := 'CONFIRMED';
    ELSE
      v_effective_status := p_status;
    END IF;

    IF p_booking_status IN ('PENDING', 'PENDING_PAYMENT') THEN
      v_effective_booking_status := 'CONFIRMED';
    ELSE
      v_effective_booking_status := p_booking_status;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
    INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
    VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
  END IF;

  v_deposit := COALESCE(v_booking.security_deposit, (v_booking.deposit_paise / 100.0), 0);

  IF NOT EXISTS (SELECT 1 FROM public.ledger_transactions WHERE reference_id = p_payment_id) THEN
    IF p_payment_kind = 'ADVANCE' AND v_deposit > 0 THEN
      IF (p_amount - v_deposit) > 0 THEN
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount - v_deposit, 'Advance rental payment held in escrow', p_payment_id, now());

        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', p_amount - v_deposit, 'Advance rental payment held in escrow', p_payment_id, now());
      END IF;

      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', v_deposit, 'Security deposit held', p_payment_id, now());

      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'SECURITY_HOLD'::public.ledger_account, 'CREDIT', v_deposit, 'Security deposit held', p_payment_id, now());
    ELSE
      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount, 'Rental payment held in escrow', p_payment_id, now());

      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', p_amount, 'Rental payment held in escrow', p_payment_id, now());
    END IF;
  END IF;

  UPDATE public.bookings
  SET
    escrow_status = CASE WHEN v_is_paid_in_full THEN 'FULL_HELD'::public.escrow_status ELSE p_escrow_status END,
    payment_status = CASE WHEN v_is_paid_in_full THEN 'PAID' ELSE p_payment_status END,
    status = v_effective_status,
    booking_status = v_effective_booking_status,
    remaining_amount = CASE WHEN v_is_paid_in_full THEN 0 ELSE remaining_amount END,
    balance_handover_paise = CASE WHEN v_is_paid_in_full THEN 0 ELSE balance_handover_paise END,
    razorpay_payment_id = COALESCE(razorpay_payment_id, p_payment_id),
    payment_method = COALESCE(payment_method, 'razorpay'),
    lock_expires_at = NULL,
    updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', p_booking_id,
    'status', v_effective_status,
    'paid_in_full', v_is_paid_in_full
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.process_refund_split(
  p_booking_id UUID,
  p_refund_amount NUMERIC,
  p_reason TEXT,
  p_rp_refund_id TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_security_deposit NUMERIC(12,2);
  v_advance_amount NUMERIC(12,2);
  v_remaining_amount NUMERIC(12,2);
  v_captured_total NUMERIC(12,2);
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

  IF NOT (
    v_booking.escrow_status IN ('ADVANCE_HELD'::public.escrow_status, 'FULL_HELD'::public.escrow_status)
    OR (v_booking.escrow_status = 'ON_HOLD'::public.escrow_status AND v_booking.payment_status = 'NEEDS_REFUND')
  ) THEN
    RAISE EXCEPTION 'Cannot refund booking: No funds held in escrow';
  END IF;

  -- Idempotency guard: if this provider refund ID is already journaled, return cleanly
  IF p_rp_refund_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.ledger_transactions WHERE reference_id = p_rp_refund_id
  ) THEN
    RETURN;
  END IF;

  -- B. Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing owner not found';
  END IF;

  v_security_deposit := COALESCE(v_booking.security_deposit, 0);
  v_advance_amount := COALESCE(v_booking.advance_amount, 0);
  v_remaining_amount := COALESCE(v_booking.remaining_amount, 0);

  SELECT COALESCE(SUM(amount), 0) INTO v_captured_total
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND UPPER(status) = 'CAPTURED';

  IF v_booking.payment_status = 'NEEDS_REFUND' AND v_captured_total > 0 THEN
    v_total_held := v_captured_total;
  ELSIF v_booking.escrow_status = 'FULL_HELD'::public.escrow_status THEN
    v_total_held := GREATEST(v_advance_amount + v_remaining_amount, v_captured_total);
  ELSE
    v_total_held := v_advance_amount;
  END IF;

  v_cancellation_fee := GREATEST(0.00, v_total_held - p_refund_amount);

  -- C. Ledger Posts: Refund to Renter
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_security_deposit_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'SECURITY_HOLD'::public.ledger_account;

  v_to_refund_from_security := LEAST(GREATEST(0, v_security_deposit_bal), p_refund_amount);
  v_to_refund_from_escrow := p_refund_amount - v_to_refund_from_security;

  IF v_to_refund_from_security > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'SECURITY_HOLD'::public.ledger_account, 'DEBIT', v_to_refund_from_security, 'Refund security deposit portion to renter: ' || p_reason, p_rp_refund_id, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'CREDIT', v_to_refund_from_security, 'Refund security deposit portion to renter: ' || p_reason, p_rp_refund_id, NOW());
  END IF;

  IF v_to_refund_from_escrow > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'DEBIT', v_to_refund_from_escrow, 'Refund rental portion to renter: ' || p_reason, p_rp_refund_id, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'CREDIT', v_to_refund_from_escrow, 'Refund rental portion to renter: ' || p_reason, p_rp_refund_id, NOW());
  END IF;

  -- D. Cancellation fee split only when forfeit > 0 and NOT a late-capture full refund
  IF v_cancellation_fee > 0 AND v_booking.payment_status IS DISTINCT FROM 'NEEDS_REFUND' THEN
    v_platform_fee := ROUND(v_cancellation_fee * 0.05, 2);
    v_owner_amount := v_cancellation_fee - v_platform_fee;

    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'DEBIT', v_cancellation_fee, 'Cancellation fee forfeited', p_rp_refund_id, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'PLATFORM_FEE'::public.ledger_account, 'CREDIT', v_platform_fee, 'Platform fee on cancellation forfeit', p_rp_refund_id, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW'::public.ledger_account, 'CREDIT', v_owner_amount, 'Owner share on cancellation forfeit', p_rp_refund_id, NOW());

    SELECT COALESCE(SUM(gross_amount), 0) INTO v_owner_ytd_payouts
    FROM public.payouts
    WHERE owner_id = v_owner_id
      AND created_at >= date_trunc('year', NOW());

    IF (v_owner_ytd_payouts + v_owner_amount) > 500000 THEN
      v_tds_amount := ROUND(v_owner_amount * 0.001, 2);
    ELSE
      v_tds_amount := 0.00;
    END IF;

    v_net_payout_amount := v_owner_amount - v_tds_amount;
    SELECT razorpayx_fund_account_id INTO v_fund_account_id FROM public.user_profiles WHERE user_id = v_owner_id;

    INSERT INTO public.payouts (
      owner_id, booking_id, gross_amount, tds_amount, net_amount, status, fund_account_id, created_at, updated_at
    ) VALUES (
      v_owner_id, p_booking_id, v_owner_amount, v_tds_amount, v_net_payout_amount, 'PENDING',
      v_fund_account_id, NOW(), NOW()
    );
  END IF;

  -- E. Update booking refund state cleanly
  UPDATE public.bookings
  SET
    escrow_status = 'REFUNDED'::public.escrow_status,
    payment_status = CASE WHEN v_booking.payment_status = 'NEEDS_REFUND' THEN 'REFUNDED' ELSE payment_status END,
    updated_at = NOW()
  WHERE id = p_booking_id;
END;
$$;

REVOKE ALL ON FUNCTION public.process_refund_split(UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_refund_split(UUID, NUMERIC, TEXT, TEXT) TO service_role;
