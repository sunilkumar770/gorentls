-- PR A: Production Launch Audit & Security Hardening
-- 1. Persist Razorpay refund ID on refund_outbox to prevent double-refunds on retry (P0-2)
-- 2. Enforce SET search_path = public, pg_temp on all SECURITY DEFINER functions (P1-1)

ALTER TABLE public.refund_outbox
  ADD COLUMN IF NOT EXISTS rp_refund_id VARCHAR(100);

DO $$
DECLARE
  v_sig TEXT;
  v_sigs TEXT[] := ARRAY[
    'public.archive_owner_listing(uuid, uuid)',
    'public.check_ledger_imbalances()',
    'public.create_booking_transaction(uuid, uuid, date, date, uuid)',
    'public.delete_owner_listing(uuid, uuid)',
    'public.expire_pending_bookings()',
    'public.get_active_blocked_intervals(uuid, date, date)',
    'public.get_owner_inventory(uuid)',
    'public.get_owner_live_order_count(uuid)',
    'public.get_public_user_profiles()',
    'public.listing_has_future_bookings(uuid)',
    'public.process_payout_success(uuid, text)',
    'public.restore_owner_listing(uuid, uuid)',
    'public.search_listings_nearby(numeric, numeric, numeric, integer, integer)',
    'public.sync_listing_kyc_eligible()',
    'public.sync_store_listing_kyc_eligible()',
    'public.transition_booking_status(uuid, character varying)',
    'public.transition_booking_status(uuid, character varying, uuid, character varying)',
    'public.transition_expired_bookings()'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_sigs LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', v_sig);
    END IF;
  END LOOP;
END
$$;
