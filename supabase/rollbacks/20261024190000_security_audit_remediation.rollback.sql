-- ============================================================================
-- GoRentls — Rollback for Security Audit Remediation Migration
-- File: supabase/rollbacks/20261024190000_security_audit_remediation.rollback.sql
-- ============================================================================

-- 1. Revert check constraints on store_onboarding_profiles and owner_payout_accounts
DO $$ 
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
  ) THEN
    ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_pan_plaintext_must_be_null;
    ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_pan_ciphertext_required;
    ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_pan_plaintext_or_ciphertext CHECK (
      pan_number IS NOT NULL OR (pan_ciphertext IS NOT NULL AND pan_hash IS NOT NULL AND pan_last4 IS NOT NULL)
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'owner_payout_accounts'
  ) THEN
    ALTER TABLE public.owner_payout_accounts DROP CONSTRAINT IF EXISTS chk_bank_account_plaintext_must_be_null;
  END IF;
END $$;

-- 2. Revert view permissions
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'active_rental_bookings'
  ) THEN
    GRANT SELECT ON public.active_rental_bookings TO anon;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'user_effective_kyc'
  ) THEN
    GRANT SELECT ON public.user_effective_kyc TO anon;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'schema_columns'
  ) THEN
    GRANT SELECT ON public.schema_columns TO anon, authenticated;
  END IF;
END $$;

-- 3. Revert Listings update policy to previous state
DROP POLICY IF EXISTS "Owners can update their listings" ON public.listings;
CREATE POLICY "Owners can update their listings" ON public.listings
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = owner_id)
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND (is_published = false OR owner_kyc_eligible = true)
  );

-- 4. Restore public execute on functions if needed
GRANT EXECUTE ON FUNCTION public.protect_profile_kyc_status_update() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_owner_account_to_profiles() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_listing_kyc_status() TO PUBLIC;
