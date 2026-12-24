-- Sprint 1C follow-up: Atomic transactional finalization for refund_outbox claims
-- Locks refund_outbox row, verifies active PROCESSING claim_token & lease, executes
-- process_refund_split, and marks COMPLETED in a single PostgreSQL transaction.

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
BEGIN
  SELECT * INTO v_row
  FROM public.refund_outbox
  WHERE id = p_outbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'OUTBOX_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  IF v_row.status <> 'PROCESSING' OR v_row.claim_token IS DISTINCT FROM p_claim_token THEN
    RETURN QUERY SELECT false, 'CLAIM_OWNERSHIP_LOST'::TEXT;
    RETURN;
  END IF;

  -- Evaluate lease expiry using clock_timestamp() AFTER acquiring FOR UPDATE row lock
  IF v_row.claim_expires_at IS NOT NULL AND v_row.claim_expires_at <= clock_timestamp() THEN
    RETURN QUERY SELECT false, 'CLAIM_LEASE_EXPIRED'::TEXT;
    RETURN;
  END IF;

  IF v_row.booking_id IS DISTINCT FROM p_booking_id THEN
    RETURN QUERY SELECT false, 'BOOKING_MISMATCH'::TEXT;
    RETURN;
  END IF;

  PERFORM public.process_refund_split(
    p_booking_id,
    p_refund_amount,
    p_reason,
    p_rp_refund_id
  );

  UPDATE public.refund_outbox
  SET status = 'COMPLETED',
      rp_refund_id = COALESCE(NULLIF(BTRIM(p_rp_refund_id), ''), rp_refund_id),
      claim_token = NULL,
      claim_expires_at = NULL,
      updated_at = NOW()
  WHERE id = p_outbox_id
    AND status = 'PROCESSING'
    AND claim_token = p_claim_token;

  RETURN QUERY SELECT true, 'COMPLETED'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_refund_claim_and_split(UUID, UUID, UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_refund_claim_and_split(UUID, UUID, UUID, NUMERIC, TEXT, TEXT) TO service_role;
