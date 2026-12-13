-- Migration: 20261213220000_fix_store_onboarding_unique_and_payout_trigger.sql
-- Purpose:
--   1. Add UNIQUE index on store_onboarding_profiles(owner_user_id) so
--      .upsert(..., { onConflict: 'owner_user_id' }) succeeds instead of failing with 42P10.
--   2. Remove non-existent NEW.razorpay_contact_id / OLD.razorpay_contact_id references
--      from public.protect_payout_account_status_update() (fixes latent SQLSTATE 42703).

-- 1. Deduplicate any stray duplicate owner_user_id rows (keep most recently updated) before adding UNIQUE index
DELETE FROM public.store_onboarding_profiles a
USING public.store_onboarding_profiles b
WHERE a.owner_user_id = b.owner_user_id
  AND (
    a.updated_at < b.updated_at
    OR (a.updated_at = b.updated_at AND a.store_id::text < b.store_id::text)
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_store_onboarding_profiles_owner_user_id
  ON public.store_onboarding_profiles (owner_user_id);

-- 2. Fix protect_payout_account_status_update() (owner_payout_accounts has no razorpay_contact_id column)
CREATE OR REPLACE FUNCTION public.protect_payout_account_status_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_privileged BOOLEAN;
BEGIN
  v_is_privileged := (
    current_setting('request.jwt.claim.role', true) = 'service_role'
    OR ((SELECT auth.uid()) IS NOT NULL AND public.is_admin((SELECT auth.uid())))
  );

  IF NOT v_is_privileged THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IS DISTINCT FROM 'PENDING'
         OR NEW.verified_at IS NOT NULL
         OR NEW.fund_account_id IS NOT NULL
         OR NEW.account_number_ciphertext IS NOT NULL
         OR NEW.account_number_hash IS NOT NULL
         OR NEW.bank_account_number_masked IS NOT NULL THEN
        RAISE EXCEPTION 'Unauthorized: Only service_role or administrators can set protected payout account fields'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.status IS DISTINCT FROM OLD.status
         OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
         OR NEW.fund_account_id IS DISTINCT FROM OLD.fund_account_id
         OR NEW.account_number_ciphertext IS DISTINCT FROM OLD.account_number_ciphertext
         OR NEW.account_number_hash IS DISTINCT FROM OLD.account_number_hash
         OR NEW.bank_account_number_masked IS DISTINCT FROM OLD.bank_account_number_masked THEN
        RAISE EXCEPTION 'Unauthorized: Only service_role or administrators can modify protected payout account fields'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
