-- ==============================================================================
-- P0-01 / P0-05: Safe, Unpaid-Hold-Only Booking Expiry & ACL Hardening
-- ==============================================================================
-- Changes:
-- 1. public.transition_expired_bookings():
--    - Removes date-based auto-completion of CONFIRMED/IN_PROGRESS/IN_USE/RETURNED trips.
--    - Expires ONLY unpaid, overdue PENDING_PAYMENT holds with FOR UPDATE SKIP LOCKED.
--    - Guards against any non-terminal-failure payment row (captured, authorized,
--      pending, created, initiated, on_hold, processing, refunded, or unknown/NULL),
--      any recorded razorpay_payment_id, held/non-unheld escrow_status, or non-unpaid
--      bookings.payment_status.
--    - Deletes only blocked_dates rows linked by booking_id to the expired hold itself
--      (never clearing another booking's or manual capacity block).
--    - Pins SET search_path = public, pg_temp and restricts EXECUTE to service_role.
-- 2. public.expire_pending_bookings():
--    - Delegates directly to public.transition_expired_bookings() so pg_cron and API
--      cron share identical unpaid-hold-only transactional rules (updating both status
--      and booking_status to 'EXPIRED').
--    - Pins SET search_path = public, pg_temp and restricts EXECUTE to service_role.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.transition_expired_bookings()
RETURNS TABLE (
  transitioned_count INTEGER,
  cleared_blocks_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  WITH candidate_holds AS (
    SELECT b.id
    FROM public.bookings b
    WHERE b.status = 'PENDING_PAYMENT'
      AND b.booking_status = 'PENDING_PAYMENT'
      AND b.lock_expires_at IS NOT NULL
      AND b.lock_expires_at < NOW()
      AND b.razorpay_payment_id IS NULL
      AND b.escrow_status IN ('PENDING'::public.escrow_status, 'NOT_HELD'::public.escrow_status)
      AND (
        b.payment_status IS NULL
        OR UPPER(b.payment_status) IN ('PENDING', 'UNPAID', 'FAILED')
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.payments p
        WHERE p.booking_id = b.id
          AND (
            p.status IS NULL
            OR UPPER(p.status) NOT IN ('FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED')
          )
      )
    FOR UPDATE OF b SKIP LOCKED
  ),
  expired_holds AS (
    UPDATE public.bookings b
    SET status = 'EXPIRED',
        booking_status = 'EXPIRED',
        cancellation_reason = COALESCE(
          b.cancellation_reason,
          CASE
            WHEN b.razorpay_order_id IS NULL THEN 'PAYMENT_NOT_INITIATED'
            ELSE 'PAYMENT_TIMEOUT'
          END
        ),
        updated_at = NOW()
    FROM candidate_holds c
    WHERE b.id = c.id
      AND b.status = 'PENDING_PAYMENT'
      AND b.booking_status = 'PENDING_PAYMENT'
      AND b.razorpay_payment_id IS NULL
    RETURNING b.id
  ),
  deleted_blocks AS (
    DELETE FROM public.blocked_dates bd
    USING expired_holds e
    WHERE bd.booking_id = e.id
      AND bd.reason = 'BOOKING'
    RETURNING bd.id
  )
  SELECT
    (SELECT COUNT(*)::INTEGER FROM expired_holds),
    (SELECT COUNT(*)::INTEGER FROM deleted_blocks);
END;
$$;

REVOKE ALL ON FUNCTION public.transition_expired_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_expired_bookings() TO service_role;

CREATE OR REPLACE FUNCTION public.expire_pending_bookings()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.transition_expired_bookings();
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_bookings() TO service_role;
