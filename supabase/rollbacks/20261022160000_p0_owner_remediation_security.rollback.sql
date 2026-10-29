-- ============================================================================
-- GoRentls — Rollback Script for 20261022160000_p0_owner_remediation_security.sql
-- File: supabase/rollbacks/20261022160000_p0_owner_remediation_security.rollback.sql
-- ============================================================================

-- 1. Remove store sync trigger
DROP TRIGGER IF EXISTS trg_sync_store_listing_kyc_eligible ON public.store_onboarding_profiles;
DROP FUNCTION IF EXISTS public.sync_store_listing_kyc_eligible();

-- 2. Restore check_listing_kyc_status to user_profiles-only check
CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kyc text;
BEGIN
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles WHERE user_id = NEW.owner_id;

  NEW.owner_kyc_eligible := COALESCE(v_kyc = 'APPROVED', false);

  IF NEW.is_published = true AND NOT NEW.owner_kyc_eligible THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_published := false;
    ELSE
      RAISE EXCEPTION 'KYC_NOT_APPROVED: Complete identity verification before publishing'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Restore store_onboarding_profiles RLS
DROP POLICY IF EXISTS "Owners can update own draft store onboarding profile" ON public.store_onboarding_profiles;
CREATE POLICY "Owners can update own draft store onboarding profile"
  ON public.store_onboarding_profiles
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = owner_user_id AND
    onboarding_status IN ('DRAFT', 'CHANGES_REQUESTED')
  )
  WITH CHECK (
    auth.uid() = owner_user_id AND
    payment_status = 'PAYMENT_DISABLED'
  );
