-- Final Launch Security Hardening:
-- 1. Enforce uniqueness on persisted Razorpay refund IDs to guarantee 1-to-1 ledger idempotency.
-- 2. Dynamically enforce SET search_path = public, pg_temp on EVERY SECURITY DEFINER function
--    in public schema (covers all 12 earlier functions missed by the static array in 20261211000000,
--    including handle_new_user, is_admin, get_admin_dashboard_stats, sync_kyc_to_profile,
--    handle_new_message_sync, sync_listing_ratings, sync_booking_status_column,
--    check_and_increment_rate_limit, cleanup_rate_limit_buckets, notify_booking_event,
--    sync_listing_review_stats, and reset_listing_review_stats).

CREATE UNIQUE INDEX IF NOT EXISTS idx_refund_outbox_rp_refund_id
  ON public.refund_outbox (rp_refund_id)
  WHERE rp_refund_id IS NOT NULL;

DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT
      n.nspname AS schema_name,
      p.proname AS func_name,
      pg_get_function_identity_arguments(p.oid) AS arg_list
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = TRUE
      AND p.prokind = 'f'
      AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.objid = p.oid AND d.deptype = 'e'
      )
  LOOP
    EXECUTE format(
      'ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp;',
      fn.schema_name,
      fn.func_name,
      fn.arg_list
    );
  END LOOP;
END
$$;
