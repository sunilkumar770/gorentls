-- ============================================================================
-- GoRentls — P0 Owner Remediation & Security Enforcement Migration
-- File: supabase/migrations/20261022160000_p0_owner_remediation_security.sql
-- Purpose:
--   1. Replace raw PAN with pan_ciphertext, pan_hash, pan_last4 in store_onboarding_profiles.
--   2. Add admin review columns to store_onboarding_profiles.
--   3. Tighten RLS on store_onboarding_profiles to prevent self-approval.
--   4. Mask bank account persistence in owner_payout_accounts.
--   5. Synchronize listing publishing gates to store_onboarding_profiles.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Upgrade store_onboarding_profiles for encrypted PAN and admin governance
DO $$ BEGIN
  -- Add ciphertext, hash, and last4 columns
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'store_onboarding_profiles' AND column_name = 'pan_ciphertext'
  ) THEN
    ALTER TABLE public.store_onboarding_profiles 
      ADD COLUMN pan_ciphertext TEXT,
      ADD COLUMN pan_hash TEXT,
      ADD COLUMN pan_last4 TEXT CHECK (pan_last4 IS NULL OR char_length(pan_last4) = 4);
  END IF;

  -- Add admin review columns
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'store_onboarding_profiles' AND column_name = 'admin_notes'
  ) THEN
    ALTER TABLE public.store_onboarding_profiles 
      ADD COLUMN admin_notes TEXT,
      ADD COLUMN rejection_reason TEXT,
      ADD COLUMN reviewed_at TIMESTAMPTZ,
      ADD COLUMN reviewed_by UUID REFERENCES public.users(id);
  END IF;

  -- Relax raw pan_number constraint to allow phased sunset
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'store_onboarding_profiles' AND column_name = 'pan_number'
  ) THEN
    ALTER TABLE public.store_onboarding_profiles ALTER COLUMN pan_number DROP NOT NULL;
  END IF;
END $$;

-- Drop old check constraint that compared raw pan_number with GSTIN
ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_gstin_matches_pan_and_state;

-- Add updated constraint comparing GSTIN's embedded PAN last 4 characters with pan_last4
ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_gstin_matches_pan_and_state CHECK (
  tax_status NOT IN ('GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE') OR
  (
    gstin IS NOT NULL 
    AND substring(gstin from 1 for 2) = state_code 
    AND (pan_last4 IS NULL OR substring(gstin from 9 for 4) = pan_last4)
  )
);

-- Harden RLS UPDATE policy: owners can NEVER set onboarding_status to APPROVED or modify payment_status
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
    payment_status = 'PAYMENT_DISABLED' AND
    onboarding_status IN ('DRAFT', 'KYC_SUBMITTED')
  );

-- 2. Upgrade owner_payout_accounts to prevent plaintext bank account persistence
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'owner_payout_accounts' AND column_name = 'bank_account_number_masked'
  ) THEN
    ALTER TABLE public.owner_payout_accounts 
      ADD COLUMN bank_account_number_masked VARCHAR(20),
      ADD COLUMN account_number_hash VARCHAR(64);
  END IF;

  -- Backfill existing rows if account_number exists
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'owner_payout_accounts' AND column_name = 'account_number'
  ) THEN
    UPDATE public.owner_payout_accounts
    SET bank_account_number_masked = COALESCE(bank_account_number_masked, CONCAT('••••', RIGHT(account_number, 4))),
        account_number_hash = COALESCE(account_number_hash, encode(digest(account_number, 'sha256'), 'hex'))
    WHERE account_number IS NOT NULL AND (bank_account_number_masked IS NULL OR account_number_hash IS NULL);

    -- Make account_number nullable
    ALTER TABLE public.owner_payout_accounts ALTER COLUMN account_number DROP NOT NULL;
  END IF;
END $$;

-- 3. Synchronize listing publishing gates to store_onboarding_profiles
CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kyc text;
  v_store_status text;
  v_is_eligible boolean := false;
BEGIN
  -- Check user_profiles
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles WHERE user_id = NEW.owner_id;

  -- Check store_onboarding_profiles (latest profile takes precedence)
  SELECT onboarding_status INTO v_store_status
  FROM public.store_onboarding_profiles 
  WHERE owner_user_id = NEW.owner_id
  ORDER BY updated_at DESC LIMIT 1;

  IF v_store_status = 'APPROVED' THEN
    v_is_eligible := true;
  ELSIF v_store_status IS NULL AND v_kyc = 'APPROVED' THEN
    v_is_eligible := true;
  ELSE
    v_is_eligible := false;
  END IF;

  NEW.owner_kyc_eligible := v_is_eligible;

  IF NEW.is_published = true AND NOT NEW.owner_kyc_eligible THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_published := false;
    ELSE
      RAISE EXCEPTION 'KYC_NOT_APPROVED: Complete identity verification and compliance onboarding before publishing'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_listing_kyc_status ON public.listings;
CREATE TRIGGER trg_check_listing_kyc_status
BEFORE INSERT OR UPDATE ON public.listings
FOR EACH ROW
EXECUTE FUNCTION public.check_listing_kyc_status();

-- Trigger to cascade store_onboarding_profiles status updates to listings
CREATE OR REPLACE FUNCTION public.sync_store_listing_kyc_eligible()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.listings
  SET owner_kyc_eligible = (NEW.onboarding_status = 'APPROVED'),
      is_published = CASE 
        WHEN NEW.onboarding_status = 'APPROVED' THEN is_published
        ELSE false
      END
  WHERE owner_id = NEW.owner_user_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_store_listing_kyc_eligible ON public.store_onboarding_profiles;
CREATE TRIGGER trg_sync_store_listing_kyc_eligible
AFTER UPDATE OF onboarding_status ON public.store_onboarding_profiles
FOR EACH ROW
EXECUTE FUNCTION public.sync_store_listing_kyc_eligible();
