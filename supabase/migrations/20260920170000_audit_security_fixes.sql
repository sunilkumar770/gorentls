-- ==============================================================================
-- Migration: Post-Audit Security Remediation (SEC-01, SEC-02, SEC-03, SEC-04)
-- Version: 20260920170000
-- NOTE: Prepared per audit stop condition. Requires explicit admin approval 
--       before applying to live production Supabase instance.
-- ==============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. SEC-01: Revoke Execute on confirm_payment_and_booking from Authenticated
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'confirm_payment_and_booking') THEN
    REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking(
      UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT
    ) FROM PUBLIC, anon, authenticated;

    GRANT EXECUTE ON FUNCTION public.confirm_payment_and_booking(
      UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT
    ) TO service_role;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. SEC-02: Drop Permissive Direct Client Write Policies on public.bookings
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Renters can create bookings" ON public.bookings;
DROP POLICY IF EXISTS "Participants can update bookings" ON public.bookings;
DROP POLICY IF EXISTS block_client_direct_writes_bookings ON public.bookings;
DROP POLICY IF EXISTS no_client_direct_insert_bookings ON public.bookings;
DROP POLICY IF EXISTS no_client_direct_update_bookings ON public.bookings;
DROP POLICY IF EXISTS no_client_direct_delete_bookings ON public.bookings;

-- Block direct INSERT, UPDATE, and DELETE writes from authenticated client sessions.
-- Legitimate writes proceed exclusively via service_role client in Server Actions
-- or security definer stored procedures (create_booking_transaction, transition_booking_status).
CREATE POLICY no_client_direct_insert_bookings ON public.bookings
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (false);

CREATE POLICY no_client_direct_update_bookings ON public.bookings
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (false);

CREATE POLICY no_client_direct_delete_bookings ON public.bookings
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (false);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. SEC-03: Prevent KYC Self-Approval on public.user_profiles
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.protect_profile_kyc_status_update()
RETURNS TRIGGER AS $$
BEGIN
  IF (NEW.kyc_status IS DISTINCT FROM OLD.kyc_status) THEN
    IF NOT (auth.role() = 'service_role' OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))) THEN
      RAISE EXCEPTION 'Unauthorized: Only administrators or system triggers can modify KYC approval status';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_protect_profile_kyc_status_update ON public.user_profiles;
CREATE TRIGGER trg_protect_profile_kyc_status_update
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_kyc_status_update();

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. SEC-04: Prevent Self-Verification on public.owner_payout_accounts
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.protect_payout_account_status_update()
RETURNS TRIGGER AS $$
BEGIN
  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW.verified_at IS DISTINCT FROM OLD.verified_at) THEN
    IF NOT (auth.role() = 'service_role' OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))) THEN
      RAISE EXCEPTION 'Unauthorized: Only administrators can modify payout account verification status';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_protect_payout_account_status_update ON public.owner_payout_accounts;
CREATE TRIGGER trg_protect_payout_account_status_update
  BEFORE UPDATE ON public.owner_payout_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_payout_account_status_update();

COMMIT;

-- Reload schema cache
NOTIFY pgrst, 'reload schema';
