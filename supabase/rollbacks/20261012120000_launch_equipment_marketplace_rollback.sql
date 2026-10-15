-- ==============================================================================
-- Rollback Migration: Launch Equipment Marketplace
-- Version: 20261012120000_rollback
-- Description:
--   1. Restores storage policies on listing-images to authenticated uid check.
--   2. Drops sync trigger trg_sync_owner_account_to_profiles and function.
--   3. Restores original protect_profile_kyc_status_update function.
--   4. Drops feature_flags table.
-- ==============================================================================

BEGIN;

-- 1. RESTORE STORAGE POLICIES
DROP POLICY IF EXISTS "owners_insert_only_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "owners_update_only_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "owners_delete_only_own_folder" ON storage.objects;

CREATE POLICY "authenticated_insert_listing_images" ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'listing-images' 
        AND owner = auth.uid()
    );

CREATE POLICY "authenticated_update_listing_images" ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
    )
    WITH CHECK (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
    );

CREATE POLICY "authenticated_delete_listing_images" ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
    );

-- 2. DROP SYNC TRIGGER & FUNCTION
DROP TRIGGER IF EXISTS trg_sync_owner_account_to_profiles ON public.owner_accounts;
DROP FUNCTION IF EXISTS public.sync_owner_account_to_profiles();

-- 3. RESTORE PROFILE PROTECTION TRIGGER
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

-- 4. DROP FEATURE FLAGS TABLE
DROP TABLE IF EXISTS public.feature_flags;

COMMIT;
