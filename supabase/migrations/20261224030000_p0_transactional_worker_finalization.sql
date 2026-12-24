-- Sprint 1C follow-up: Atomic transactional finalization for refund_outbox claims
-- Enforces P0-01 (non-null active claim & post-lock lease), P0-02 (ROW_COUNT = 1 or rollback),
-- and P0-03 (authoritative obligation binding: booking, payment, exact integer-paise amount, rp_refund_id).

CREATE OR REPLACE FUNCTION public.finalize_refund_claim_and_split(
  p_outbox_id UUID,
  p_claim_token UUID,
  p_booking_id UUID,
  p_refund_amount NUMERIC,
  p_reason TEXT,
  p_rp_refund_id TEXT
)
RETURNS TABLE(applied BOOLEAN, reason TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.refund_outbox%ROWTYPE;
  v_updated INTEGER := 0;
  v_req_paise BIGINT;
  v_stored_paise BIGINT;
  v_payment_captured NUMERIC(14,2) := 0;
  v_payment_committed NUMERIC(14,2) := 0;
  v_norm_rp_id TEXT;
  v_stored_rp_id TEXT;
BEGIN
  IF p_outbox_id IS NULL OR p_claim_token IS NULL OR p_booking_id IS NULL THEN
    RETURN QUERY SELECT false, 'MISSING_REQUIRED_IDENTIFIER'::TEXT;
    RETURN;
  END IF;

  v_norm_rp_id := NULLIF(BTRIM(p_rp_refund_id), '');
  IF v_norm_rp_id IS NULL THEN
    RETURN QUERY SELECT false, 'MISSING_PROVIDER_REFUND_ID'::TEXT;
    RETURN;
  END IF;

  IF p_refund_amount IS NULL OR p_refund_amount <= 0 OR ROUND(p_refund_amount * 100) <> (p_refund_amount * 100) THEN
    RETURN QUERY SELECT false, 'INVALID_REFUND_AMOUNT_PRECISION'::TEXT;
    RETURN;
  END IF;
  v_req_paise := ROUND(p_refund_amount * 100)::BIGINT;

  SELECT * INTO v_row
  FROM public.refund_outbox
  WHERE id = p_outbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'OUTBOX_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  -- P0-01: Require null-safe active PROCESSING status, non-null matching claim_token, and non-null unexpired lease
  IF v_row.status IS DISTINCT FROM 'PROCESSING'
     OR v_row.claim_token IS NULL
     OR v_row.claim_token <> p_claim_token THEN
    RETURN QUERY SELECT false, 'CLAIM_OWNERSHIP_LOST'::TEXT;
    RETURN;
  END IF;

  IF v_row.claim_expires_at IS NULL OR v_row.claim_expires_at <= clock_timestamp() THEN
    RETURN QUERY SELECT false, 'CLAIM_LEASE_EXPIRED'::TEXT;
    RETURN;
  END IF;

  -- P0-03: Bind completion strictly to the locked outbox obligation
  IF v_row.booking_id IS NULL OR v_row.booking_id <> p_booking_id THEN
    RETURN QUERY SELECT false, 'BOOKING_MISMATCH'::TEXT;
    RETURN;
  END IF;

  IF v_row.amount IS NULL OR v_row.amount <= 0 OR ROUND(v_row.amount * 100) <> (v_row.amount * 100) THEN
    RETURN QUERY SELECT false, 'INVALID_STORED_OBLIGATION_AMOUNT'::TEXT;
    RETURN;
  END IF;
  v_stored_paise := ROUND(v_row.amount * 100)::BIGINT;

  IF v_req_paise <> v_stored_paise THEN
    RETURN QUERY SELECT false, 'AMOUNT_MISMATCH'::TEXT;
    RETURN;
  END IF;

  v_stored_rp_id := NULLIF(BTRIM(v_row.rp_refund_id), '');
  IF v_stored_rp_id IS NULL OR v_stored_rp_id <> v_norm_rp_id THEN
    RETURN QUERY SELECT false, 'PROVIDER_REFUND_ID_MISMATCH'::TEXT;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.refund_outbox ro
    WHERE ro.id <> p_outbox_id
      AND NULLIF(BTRIM(ro.rp_refund_id), '') = v_norm_rp_id
  ) THEN
    RETURN QUERY SELECT false, 'PROVIDER_REFUND_ID_CONFLICT'::TEXT;
    RETURN;
  END IF;

  IF NULLIF(BTRIM(v_row.payment_id), '') IS NULL THEN
    RETURN QUERY SELECT false, 'MISSING_PARENT_PAYMENT_ID'::TEXT;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_payment_captured
  FROM public.payments
  WHERE booking_id = v_row.booking_id
    AND razorpay_payment_id = v_row.payment_id
    AND UPPER(status) = 'CAPTURED';

  IF v_payment_captured <= 0 THEN
    RETURN QUERY SELECT false, 'CAPTURED_PAYMENT_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(ro.amount), 0) INTO v_payment_committed
  FROM public.refund_outbox ro
  WHERE ro.booking_id = v_row.booking_id
    AND ro.payment_id = v_row.payment_id
    AND ro.id <> v_row.id
    AND ro.status IN ('PENDING', 'PROCESSING', 'COMPLETED');

  IF v_stored_paise > (ROUND(v_payment_captured * 100)::BIGINT - ROUND(v_payment_committed * 100)::BIGINT) THEN
    RETURN QUERY SELECT false, 'PAYMENT_CAP_EXCEEDED'::TEXT;
    RETURN;
  END IF;

  -- Execute financial split using authoritative stored obligation values
  PERFORM public.process_refund_split(
    v_row.booking_id,
    v_row.amount,
    COALESCE(NULLIF(BTRIM(p_reason), ''), NULLIF(BTRIM(v_row.reason), ''), 'Cancelled booking'),
    v_stored_rp_id
  );

  -- P0-02: Require exactly 1 updated row; otherwise raise exception to roll back the entire transaction
  UPDATE public.refund_outbox
  SET status = 'COMPLETED',
      claim_token = NULL,
      claim_expires_at = NULL,
      updated_at = clock_timestamp()
  WHERE id = p_outbox_id
    AND status = 'PROCESSING'
    AND claim_token = p_claim_token
    AND claim_expires_at IS NOT NULL
    AND claim_expires_at > clock_timestamp();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'REFUND_FINALIZE_UPDATE_CONFLICT: expected 1 updated refund_outbox row for %, got %', p_outbox_id, v_updated
      USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY SELECT true, 'COMPLETED'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_refund_claim_and_split(UUID, UUID, UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_refund_claim_and_split(UUID, UUID, UUID, NUMERIC, TEXT, TEXT) TO service_role;
