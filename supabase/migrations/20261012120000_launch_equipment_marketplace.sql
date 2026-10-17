-- ==============================================================================
-- Migration: Launch Equipment Marketplace (Cameras & Event Equipment Only)
-- Version: 20261012120000
-- Description:
--   1. Registers feature_flags table with public/service_role grants.
--   2. Updates protect_profile_kyc_status_update to allow sync trigger execution.
--   3. Installs single-writer status sync trigger: owner_accounts -> user_profiles & business_owners.
--   4. Hardens storage.objects with strict folder-level isolation on listing-images:
--      listings/{auth.uid()}/*
-- ==============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. FEATURE FLAGS TABLE, GRANTS & SEEDING
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.feature_flags (
    key VARCHAR(100) PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

-- Explicit grants required for Supabase Data API
GRANT SELECT ON public.feature_flags TO anon, authenticated;
GRANT ALL ON public.feature_flags TO service_role;

DROP POLICY IF EXISTS "Public read feature_flags" ON public.feature_flags;
CREATE POLICY "Public read feature_flags" ON public.feature_flags
    FOR SELECT
    TO public, anon, authenticated
    USING (true);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'feature_flags' AND column_name = 'key'
    ) THEN
        INSERT INTO public.feature_flags (key, enabled, description)
        VALUES 
          ('IS_BETA_ZERO_FEE', true, 'GoRentls takes 0% commission during equipment marketplace beta'),
          ('VEHICLE_LISTINGS_PENDING', true, 'Cars and bikes paused pending Telangana transport regulatory clearance')
        ON CONFLICT (key) DO UPDATE SET 
          enabled = EXCLUDED.enabled,
          description = EXCLUDED.description,
          updated_at = NOW();
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. PROFILE PROTECTION TRIGGER UPDATE (SYNC EXEMPTION)
-- ─────────────────────────────────────────────────────────────────────────────
-- Ensure the profile protection trigger explicitly permits writes from the
-- single-writer sync trigger using session setting 'gorentls.in_sync_trigger'.
CREATE OR REPLACE FUNCTION public.protect_profile_kyc_status_update()
RETURNS TRIGGER AS $$
BEGIN
  IF (NEW.kyc_status IS DISTINCT FROM OLD.kyc_status) THEN
    IF NOT (
      auth.role() = 'service_role' 
      OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))
      OR current_setting('gorentls.in_sync_trigger', true) = 'on'
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Only administrators or system triggers can modify KYC approval status';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. SINGLE-WRITER STATUS SYNC TRIGGER
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sync_owner_account_to_profiles()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Mark execution context to pass profile protection trigger check
  PERFORM set_config('gorentls.in_sync_trigger', 'on', true);

  -- When owner is approved by administration
  IF NEW.onboarding_status = 'APPROVED' AND (TG_OP = 'INSERT' OR OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status) THEN
    -- Synchronize to user_profiles (which cascades to listings.owner_kyc_eligible via trg_sync_listing_kyc_eligible)
    UPDATE public.user_profiles
    SET 
      kyc_status = 'APPROVED',
      updated_at = NOW()
    WHERE user_id = NEW.user_id;

    -- Synchronize to legacy business_owners table if record exists
    UPDATE public.business_owners
    SET 
      is_verified = TRUE,
      updated_at = NOW()
    WHERE user_id = NEW.user_id;

  -- When owner is suspended or rejected
  ELSIF NEW.onboarding_status IN ('SUSPENDED', 'REJECTED') AND (TG_OP = 'INSERT' OR OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status) THEN
    UPDATE public.user_profiles
    SET 
      kyc_status = 'REJECTED',
      updated_at = NOW()
    WHERE user_id = NEW.user_id;

    UPDATE public.business_owners
    SET 
      is_verified = FALSE,
      updated_at = NOW()
    WHERE user_id = NEW.user_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_owner_account_to_profiles ON public.owner_accounts;
CREATE TRIGGER trg_sync_owner_account_to_profiles
  AFTER INSERT OR UPDATE OF onboarding_status ON public.owner_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_owner_account_to_profiles();

COMMENT ON FUNCTION public.sync_owner_account_to_profiles() IS 
  'Single source of truth trigger: automatically cascades owner_accounts.onboarding_status to user_profiles and business_owners. Application code must NEVER manually dual-write.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. STORAGE LANDSCAPE: HARDENED FOLDER LOCK ON listing-images
-- ─────────────────────────────────────────────────────────────────────────────
-- Drop any existing write policies on listing-images
DROP POLICY IF EXISTS "authenticated_insert_listing_images" ON storage.objects;
DROP POLICY IF EXISTS "authenticated_update_listing_images" ON storage.objects;
DROP POLICY IF EXISTS "authenticated_delete_listing_images" ON storage.objects;
DROP POLICY IF EXISTS "owners_insert_only_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "owners_update_only_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "owners_delete_only_own_folder" ON storage.objects;

-- Enforce path pattern: listings/{auth.uid()}/*
CREATE POLICY "owners_insert_only_own_folder" ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
        AND (storage.foldername(name))[1] = 'listings'
        AND (storage.foldername(name))[2] = (auth.uid())::text
    );

CREATE POLICY "owners_update_only_own_folder" ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
        AND (storage.foldername(name))[1] = 'listings'
        AND (storage.foldername(name))[2] = (auth.uid())::text
    )
    WITH CHECK (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
        AND (storage.foldername(name))[1] = 'listings'
        AND (storage.foldername(name))[2] = (auth.uid())::text
    );

CREATE POLICY "owners_delete_only_own_folder" ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
        AND (storage.foldername(name))[1] = 'listings'
        AND (storage.foldername(name))[2] = (auth.uid())::text
    );

COMMIT;
