-- =============================================================================
-- Migration #129: Track 4 Admin Control Console & Single-Source-of-Truth Parity
-- =============================================================================

BEGIN;

-- 1. Fix check_listing_kyc_status()
--    - Falls back to APPROVED owner_kyc_applications / owner_accounts when 0 rows exist
--      in store_onboarding_profiles (unblocks already-verified owners).
--    - Auto-demotes status -> 'draft' when an UPDATE sets is_published = false, preventing
--      P0001 crashes during KYC revocation, owner suspension, or account deletion.
CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_kyc TEXT;
  v_store_count INTEGER := 0;
  v_store_approved BOOLEAN := FALSE;
BEGIN
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles
  WHERE user_id = NEW.owner_id;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
  ) THEN
    SELECT COUNT(*), COALESCE(bool_and(onboarding_status = 'APPROVED'), false)
    INTO v_store_count, v_store_approved
    FROM public.store_onboarding_profiles
    WHERE owner_user_id = NEW.owner_id;
  END IF;

  IF v_store_count = 0 THEN
    v_store_approved := EXISTS (
      SELECT 1 FROM public.owner_kyc_applications
      WHERE user_id = NEW.owner_id AND status = 'APPROVED'
    ) OR EXISTS (
      SELECT 1 FROM public.owner_accounts
      WHERE user_id = NEW.owner_id AND onboarding_status = 'APPROVED'
    );
  END IF;

  NEW.owner_kyc_eligible := COALESCE(v_kyc = 'APPROVED' AND v_store_approved, false);

  IF TG_OP = 'UPDATE' AND NEW.is_published = false AND NEW.status IN ('PUBLISHED', 'active') AND NOT NEW.owner_kyc_eligible THEN
    NEW.status := 'draft';
  END IF;

  IF (NEW.is_published = true OR NEW.status IN ('PUBLISHED', 'active')) AND NOT NEW.owner_kyc_eligible THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_published := false;
      IF NEW.status IN ('PUBLISHED', 'active') THEN
        NEW.status := 'draft';
      END IF;
    ELSE
      RAISE EXCEPTION 'CANNOT_PUBLISH_UNAPPROVED_OWNER: Owner identity and store onboarding must be approved before publishing listings'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 2. Fix KYC Revocation Cascade Triggers to demote status = 'draft' when unpublishing
CREATE OR REPLACE FUNCTION public.sync_listing_kyc_eligible()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.kyc_status IS DISTINCT FROM OLD.kyc_status THEN
    UPDATE public.listings
    SET owner_kyc_eligible = (NEW.kyc_status = 'APPROVED'),
        is_published = CASE WHEN NEW.kyc_status = 'APPROVED' THEN is_published ELSE false END,
        status = CASE
          WHEN NEW.kyc_status = 'APPROVED' THEN status
          WHEN status IN ('PUBLISHED', 'active') THEN 'draft'
          ELSE status
        END,
        updated_at = NOW()
    WHERE owner_id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_store_listing_kyc_eligible()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.onboarding_status IS DISTINCT FROM OLD.onboarding_status THEN
    UPDATE public.listings
    SET owner_kyc_eligible = (NEW.onboarding_status = 'APPROVED'),
        is_published = CASE WHEN NEW.onboarding_status = 'APPROVED' THEN is_published ELSE false END,
        status = CASE
          WHEN NEW.onboarding_status = 'APPROVED' THEN status
          WHEN status IN ('PUBLISHED', 'active') THEN 'draft'
          ELSE status
        END,
        updated_at = NOW()
    WHERE owner_id = NEW.owner_user_id;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Drop duplicate legacy trigger on owner_kyc_applications & restore pg_trigger_depth()
DROP TRIGGER IF EXISTS trigger_sync_kyc_to_profile ON public.owner_kyc_applications;

CREATE OR REPLACE FUNCTION public.protect_profile_kyc_status_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF NEW.kyc_status IS NOT DISTINCT FROM OLD.kyc_status THEN
    RETURN NEW;
  END IF;

  IF (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     OR v_role = 'service_role'
     OR pg_trigger_depth() > 1
     OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized: only administrators or verification service may update kyc_status'
    USING ERRCODE = '42501';
END;
$function$;

-- 4. Sync store_onboarding_profiles + restore revocation branch in sync_owner_account_to_profiles()
CREATE OR REPLACE FUNCTION public.sync_owner_account_to_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.onboarding_status = 'APPROVED' AND (TG_OP = 'INSERT' OR OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status) THEN
    UPDATE public.user_profiles
    SET kyc_status = 'APPROVED', updated_at = NOW()
    WHERE user_id = NEW.user_id AND kyc_status IS DISTINCT FROM 'APPROVED';

    UPDATE public.store_onboarding_profiles
    SET onboarding_status = 'APPROVED',
        vehicle_gate_status = 'APPROVED',
        listing_gate_status = 'PUBLISHED',
        updated_at = NOW()
    WHERE owner_user_id = NEW.user_id AND onboarding_status IS DISTINCT FROM 'APPROVED';
  ELSIF NEW.onboarding_status IN ('SUSPENDED', 'REJECTED') AND OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status THEN
    UPDATE public.user_profiles
    SET kyc_status = 'REJECTED', updated_at = NOW()
    WHERE user_id = NEW.user_id AND kyc_status IS DISTINCT FROM 'REJECTED';

    UPDATE public.store_onboarding_profiles
    SET onboarding_status = 'REJECTED',
        vehicle_gate_status = 'REJECTED',
        listing_gate_status = 'DRAFT',
        updated_at = NOW()
    WHERE owner_user_id = NEW.user_id AND onboarding_status IS DISTINCT FROM 'REJECTED';
  END IF;
  RETURN NEW;
END;
$$;

-- 5. Fix RESTRICTIVE Financial RLS Policies (block writes only; allow admin/owner SELECT)
DROP POLICY IF EXISTS block_client_writes_payments ON public.payments;
CREATE POLICY block_client_insert_payments ON public.payments AS RESTRICTIVE FOR INSERT TO PUBLIC WITH CHECK (false);
CREATE POLICY block_client_update_payments ON public.payments AS RESTRICTIVE FOR UPDATE TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY block_client_delete_payments ON public.payments AS RESTRICTIVE FOR DELETE TO PUBLIC USING (false);

DROP POLICY IF EXISTS allow_renter_read_payments ON public.payments;
CREATE POLICY allow_renter_read_payments ON public.payments
  FOR SELECT TO authenticated
  USING (
    auth.uid() IN (SELECT renter_id FROM public.bookings WHERE id = booking_id)
    OR public.is_admin(auth.uid())
  );

DROP POLICY IF EXISTS block_client_writes_ledger ON public.ledger_transactions;
CREATE POLICY block_client_insert_ledger ON public.ledger_transactions AS RESTRICTIVE FOR INSERT TO PUBLIC WITH CHECK (false);
CREATE POLICY block_client_update_ledger ON public.ledger_transactions AS RESTRICTIVE FOR UPDATE TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY block_client_delete_ledger ON public.ledger_transactions AS RESTRICTIVE FOR DELETE TO PUBLIC USING (false);

DROP POLICY IF EXISTS allow_renter_read_ledger ON public.ledger_transactions;
CREATE POLICY allow_renter_read_ledger ON public.ledger_transactions
  FOR SELECT TO authenticated
  USING (
    auth.uid() IN (SELECT renter_id FROM public.bookings WHERE id = booking_id)
    OR auth.uid() IN (
      SELECT owner_id FROM public.listings WHERE id = (
        SELECT listing_id FROM public.bookings WHERE id = booking_id
      )
    )
    OR public.is_admin(auth.uid())
  );

DROP POLICY IF EXISTS block_client_writes_payouts ON public.payouts;
CREATE POLICY block_client_insert_payouts ON public.payouts AS RESTRICTIVE FOR INSERT TO PUBLIC WITH CHECK (false);
CREATE POLICY block_client_update_payouts ON public.payouts AS RESTRICTIVE FOR UPDATE TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY block_client_delete_payouts ON public.payouts AS RESTRICTIVE FOR DELETE TO PUBLIC USING (false);

DROP POLICY IF EXISTS allow_owner_read_payouts ON public.payouts;
CREATE POLICY allow_owner_read_payouts ON public.payouts
  FOR SELECT TO authenticated
  USING (auth.uid() = owner_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS block_client_writes_refund ON public.refund_outbox;
CREATE POLICY block_client_insert_refund ON public.refund_outbox AS RESTRICTIVE FOR INSERT TO PUBLIC WITH CHECK (false);
CREATE POLICY block_client_update_refund ON public.refund_outbox AS RESTRICTIVE FOR UPDATE TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY block_client_delete_refund ON public.refund_outbox AS RESTRICTIVE FOR DELETE TO PUBLIC USING (false);

DROP POLICY IF EXISTS allow_admin_read_refund ON public.refund_outbox;
CREATE POLICY allow_admin_read_refund ON public.refund_outbox
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- 6. Fix Reviews Moderation CHECK constraint & Admin SELECT/UPDATE RLS
ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS reviews_moderation_status_check;
ALTER TABLE public.reviews ADD CONSTRAINT reviews_moderation_status_check
  CHECK (moderation_status IN ('APPROVED', 'PENDING_REVIEW', 'REJECTED', 'FLAGGED', 'HIDDEN', 'ARCHIVED', 'DISPUTED'));

DROP POLICY IF EXISTS admin_select_reviews ON public.reviews;
CREATE POLICY admin_select_reviews ON public.reviews
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS admin_moderate_reviews ON public.reviews;
CREATE POLICY admin_moderate_reviews ON public.reviews
  FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- 7. Fix Admin RLS on Reconciliation, owner_tax_profile, payout_methods & verify kyc_document_access_logs
DROP POLICY IF EXISTS admin_manage_reconciliation_issues ON public.payment_reconciliation_issues;
CREATE POLICY admin_manage_reconciliation_issues ON public.payment_reconciliation_issues
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'owner_tax_profile') THEN
    DROP POLICY IF EXISTS admin_select_owner_tax_profile ON public.owner_tax_profile;
    CREATE POLICY admin_select_owner_tax_profile ON public.owner_tax_profile
      FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'payout_methods') THEN
    DROP POLICY IF EXISTS admin_select_payout_methods ON public.payout_methods;
    CREATE POLICY admin_select_payout_methods ON public.payout_methods
      FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'kyc_document_access_logs') THEN
    CREATE INDEX IF NOT EXISTS idx_kyc_doc_access_created_desc ON public.kyc_document_access_logs(created_at DESC);
  END IF;
END $$;

-- 8. Restore Full 15-Key Admin Dashboard Stats RPC
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  stats json;
  is_admin_user boolean;
BEGIN
  is_admin_user := public.is_admin(auth.uid()) OR auth.role() = 'service_role';
  IF is_admin_user IS NOT TRUE THEN
    RAISE EXCEPTION 'Access Denied: Only administrators can access dashboard statistics';
  END IF;

  SELECT json_build_object(
    'totalUsers', (SELECT COUNT(*) FROM public.users),
    'totalOwners', (SELECT COUNT(*) FROM public.users WHERE UPPER(REPLACE(user_type, 'ROLE_', '')) = 'OWNER'),
    'totalRenters', (SELECT COUNT(*) FROM public.users WHERE UPPER(REPLACE(user_type, 'ROLE_', '')) = 'RENTER'),
    'totalListings', (SELECT COUNT(*) FROM public.listings),
    'activeListings', (SELECT COUNT(*) FROM public.listings WHERE is_published = true AND status = 'active'),
    'pendingListings', (SELECT COUNT(*) FROM public.listings WHERE is_published = false AND status NOT IN ('archived', 'deleted', 'rejected')),
    'totalBookings', (SELECT COUNT(*) FROM public.bookings),
    'activeBookings', (SELECT COUNT(*) FROM public.bookings WHERE status IN ('CONFIRMED', 'IN_USE', 'ACTIVE')),
    'completedBookings', (SELECT COUNT(*) FROM public.bookings WHERE status = 'COMPLETED'),
    'totalRevenue', (SELECT COALESCE(SUM(total_amount), 0) FROM public.bookings WHERE status = 'COMPLETED'),
    'platformCommission', (SELECT COALESCE(SUM(platform_fee), 0) FROM public.bookings WHERE status = 'COMPLETED'),
    'activeRentals', (SELECT COUNT(*) FROM public.bookings WHERE status = 'IN_USE'),
    'pendingKYC', (SELECT COUNT(*) FROM public.user_profiles WHERE kyc_status = 'SUBMITTED'),
    'pendingOwnerVerifications', (SELECT COUNT(*) FROM public.owner_kyc_applications WHERE status IN ('SUBMITTED', 'VIDEO_CALL_SCHEDULED')),
    'pendingDisputes', (SELECT COUNT(*) FROM public.disputes WHERE status IN ('OPEN', 'UNDER_REVIEW'))
  ) INTO stats;

  RETURN stats;
END;
$$;

-- 9. Publish Missing Admin Tables to supabase_realtime (idempotent)
DO $$
DECLARE
  t TEXT;
  tables_to_publish TEXT[] := ARRAY[
    'users',
    'store_onboarding_profiles',
    'owner_accounts',
    'payouts',
    'owner_payout_accounts',
    'disputes',
    'booking_enquiries',
    'ledger_transactions',
    'admin_audit_logs',
    'payment_reconciliation_issues'
  ];
BEGIN
  FOREACH t IN ARRAY tables_to_publish LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
