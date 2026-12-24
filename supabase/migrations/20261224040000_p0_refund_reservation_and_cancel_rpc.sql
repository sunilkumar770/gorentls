-- Phase 1E: Database-enforced pre-dispatch refund capacity reservation (Cases A, B, C, D)
-- and atomic admin cancellation (P0-07, P0-08).

ALTER TABLE public.refund_outbox
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_refund_outbox_idempotency_key_unique
  ON public.refund_outbox (NULLIF(BTRIM(idempotency_key), ''))
  WHERE NULLIF(BTRIM(idempotency_key), '') IS NOT NULL;

CREATE OR REPLACE FUNCTION public.reserve_refund_obligation(
  p_booking_id UUID,
  p_payment_id TEXT,
  p_amount_paise BIGINT,
  p_reason TEXT,
  p_idempotency_key TEXT
)
RETURNS TABLE(applied BOOLEAN, reason TEXT, outbox_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_norm_payment_id TEXT;
  v_norm_key TEXT;
  v_existing public.refund_outbox%ROWTYPE;
  v_captured NUMERIC := 0;
  v_committed NUMERIC := 0;
  v_captured_paise BIGINT := 0;
  v_committed_paise BIGINT := 0;
  v_available_paise BIGINT := 0;
  v_new_id UUID;
BEGIN
  v_norm_payment_id := NULLIF(BTRIM(p_payment_id), '');
  v_norm_key := NULLIF(BTRIM(p_idempotency_key), '');

  IF p_booking_id IS NULL OR v_norm_payment_id IS NULL OR v_norm_key IS NULL THEN
    RETURN QUERY SELECT false, 'MISSING_REQUIRED_IDENTIFIER'::TEXT, NULL::UUID;
    RETURN;
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RETURN QUERY SELECT false, 'INVALID_REFUND_AMOUNT'::TEXT, NULL::UUID;
    RETURN;
  END IF;

  -- Lock booking then parent captured payment(s) in deterministic order
  PERFORM 1 FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'BOOKING_NOT_FOUND'::TEXT, NULL::UUID;
    RETURN;
  END IF;

  PERFORM 1
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND NULLIF(BTRIM(razorpay_payment_id), '') = v_norm_payment_id
    AND UPPER(status) = 'CAPTURED'
  ORDER BY id
  FOR UPDATE;

  -- Idempotency check under lock
  SELECT * INTO v_existing
  FROM public.refund_outbox
  WHERE NULLIF(BTRIM(idempotency_key), '') = v_norm_key
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.booking_id = p_booking_id
       AND NULLIF(BTRIM(v_existing.payment_id), '') = v_norm_payment_id
       AND ROUND(v_existing.amount * 100)::BIGINT = p_amount_paise THEN
      RETURN QUERY SELECT true, 'IDEMPOTENT_REPLAY'::TEXT, v_existing.id;
      RETURN;
    END IF;
    RETURN QUERY SELECT false, 'IDEMPOTENCY_CONFLICT'::TEXT, NULL::UUID;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_captured
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND NULLIF(BTRIM(razorpay_payment_id), '') = v_norm_payment_id
    AND UPPER(status) = 'CAPTURED';

  IF v_captured <= 0 OR ROUND(v_captured * 100) <> (v_captured * 100) THEN
    RETURN QUERY SELECT false, 'CAPTURED_PAYMENT_NOT_FOUND'::TEXT, NULL::UUID;
    RETURN;
  END IF;
  v_captured_paise := ROUND(v_captured * 100)::BIGINT;

  -- Fail closed: FAILED rows (even without rp_refund_id) continue consuming capacity until audited resolution
  SELECT COALESCE(SUM(ro.amount), 0) INTO v_committed
  FROM public.refund_outbox ro
  WHERE NULLIF(BTRIM(ro.payment_id), '') = v_norm_payment_id
    AND ro.status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

  IF ROUND(v_committed * 100) <> (v_committed * 100) THEN
    RETURN QUERY SELECT false, 'INVALID_COMMITTED_OBLIGATION_PRECISION'::TEXT, NULL::UUID;
    RETURN;
  END IF;
  v_committed_paise := ROUND(v_committed * 100)::BIGINT;
  v_available_paise := v_captured_paise - v_committed_paise;

  IF p_amount_paise > v_available_paise THEN
    RETURN QUERY SELECT false, 'INSUFFICIENT_REFUND_CAPACITY'::TEXT, NULL::UUID;
    RETURN;
  END IF;

  INSERT INTO public.refund_outbox (
    booking_id,
    payment_id,
    amount,
    reason,
    status,
    idempotency_key,
    retry_count,
    next_retry_at,
    created_at,
    updated_at
  ) VALUES (
    p_booking_id,
    v_norm_payment_id,
    (p_amount_paise::NUMERIC / 100.0),
    COALESCE(NULLIF(BTRIM(p_reason), ''), 'Refund reservation'),
    'PENDING',
    v_norm_key,
    0,
    clock_timestamp(),
    clock_timestamp(),
    clock_timestamp()
  )
  RETURNING id INTO v_new_id;

  RETURN QUERY SELECT true, 'RESERVED'::TEXT, v_new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_cancel_booking_and_reserve_refund(
  p_booking_id UUID,
  p_reason TEXT,
  p_enqueue_refund BOOLEAN,
  p_idempotency_key TEXT
)
RETURNS TABLE(applied BOOLEAN, reason TEXT, outbox_id UUID, reserved_paise BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_norm_key TEXT;
  v_existing public.refund_outbox%ROWTYPE;
  v_pay_rec RECORD;
  v_payment_id TEXT := NULL;
  v_captured NUMERIC := 0;
  v_committed NUMERIC := 0;
  v_available_paise BIGINT := 0;
  v_new_outbox_id UUID := NULL;
  v_clean_reason TEXT;
BEGIN
  v_norm_key := NULLIF(BTRIM(p_idempotency_key), '');
  v_clean_reason := COALESCE(NULLIF(BTRIM(p_reason), ''), 'Admin cancellation');

  IF p_booking_id IS NULL OR v_norm_key IS NULL THEN
    RETURN QUERY SELECT false, 'MISSING_REQUIRED_IDENTIFIER'::TEXT, NULL::UUID, 0::BIGINT;
    RETURN;
  END IF;

  -- Lock booking row first
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'BOOKING_NOT_FOUND'::TEXT, NULL::UUID, 0::BIGINT;
    RETURN;
  END IF;

  -- Idempotency check for already-processed retry under same key
  SELECT * INTO v_existing
  FROM public.refund_outbox
  WHERE NULLIF(BTRIM(idempotency_key), '') = v_norm_key
  LIMIT 1;

  IF FOUND AND v_existing.booking_id = p_booking_id AND v_booking.status = 'CANCELLED' THEN
    RETURN QUERY SELECT true, 'IDEMPOTENT_REPLAY'::TEXT, v_existing.id, ROUND(v_existing.amount * 100)::BIGINT;
    RETURN;
  END IF;

  IF v_booking.status IN ('CANCELLED', 'COMPLETED') THEN
    RETURN QUERY SELECT false, 'BOOKING_NOT_CANCELLABLE'::TEXT, NULL::UUID, 0::BIGINT;
    RETURN;
  END IF;

  IF COALESCE(p_enqueue_refund, false) AND (
    UPPER(COALESCE(v_booking.payment_status, '')) = 'PAID'
    OR EXISTS (
      SELECT 1 FROM public.payments
      WHERE booking_id = p_booking_id AND UPPER(status) = 'CAPTURED'
    )
  ) THEN
    -- Lock all captured payments for this booking in deterministic order
    PERFORM 1
    FROM public.payments
    WHERE booking_id = p_booking_id AND UPPER(status) = 'CAPTURED'
    ORDER BY id
    FOR UPDATE;

    SELECT razorpay_payment_id INTO v_pay_rec
    FROM public.payments
    WHERE booking_id = p_booking_id
      AND UPPER(status) = 'CAPTURED'
      AND NULLIF(BTRIM(razorpay_payment_id), '') IS NOT NULL
    ORDER BY created_at DESC, id DESC
    LIMIT 1;

    v_payment_id := COALESCE(NULLIF(BTRIM(v_pay_rec.razorpay_payment_id), ''), NULLIF(BTRIM(v_booking.razorpay_payment_id), ''));

    IF v_payment_id IS NOT NULL THEN
      SELECT COALESCE(SUM(amount), 0) INTO v_captured
      FROM public.payments
      WHERE booking_id = p_booking_id
        AND NULLIF(BTRIM(razorpay_payment_id), '') = v_payment_id
        AND UPPER(status) = 'CAPTURED';

      -- Fail closed: FAILED rows (even without rp_refund_id) continue consuming capacity until audited resolution
      SELECT COALESCE(SUM(ro.amount), 0) INTO v_committed
      FROM public.refund_outbox ro
      WHERE NULLIF(BTRIM(ro.payment_id), '') = v_payment_id
        AND ro.status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

      IF ROUND(v_captured * 100) <> (v_captured * 100) OR ROUND(v_committed * 100) <> (v_committed * 100) THEN
        RAISE EXCEPTION 'INVALID_REFUND_PRECISION for booking %', p_booking_id USING ERRCODE = 'P0001';
      END IF;

      v_available_paise := GREATEST(0::BIGINT, ROUND(v_captured * 100)::BIGINT - ROUND(v_committed * 100)::BIGINT);

      IF v_available_paise > 0 THEN
        INSERT INTO public.refund_outbox (
          booking_id,
          payment_id,
          amount,
          reason,
          status,
          idempotency_key,
          retry_count,
          next_retry_at,
          created_at,
          updated_at
        ) VALUES (
          p_booking_id,
          v_payment_id,
          (v_available_paise::NUMERIC / 100.0),
          'ADMIN_CANCEL: ' || v_clean_reason,
          'PENDING',
          v_norm_key,
          0,
          clock_timestamp(),
          clock_timestamp(),
          clock_timestamp()
        )
        RETURNING id INTO v_new_outbox_id;
      END IF;
    END IF;
  END IF;

  UPDATE public.bookings
  SET status = 'CANCELLED',
      booking_status = 'CANCELLED',
      updated_at = clock_timestamp()
  WHERE id = p_booking_id
    AND status NOT IN ('CANCELLED', 'COMPLETED');

  RETURN QUERY SELECT true, 'CANCELLED'::TEXT, v_new_outbox_id, v_available_paise;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_refund_obligation(UUID, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_refund_obligation(UUID, TEXT, BIGINT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.admin_cancel_booking_and_reserve_refund(UUID, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_booking_and_reserve_refund(UUID, TEXT, BOOLEAN, TEXT) TO service_role;
