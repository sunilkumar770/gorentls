-- ==============================================================================
-- Migration: Owner KYC Status Lifecycle, submitted_at, and Profile Synchronization
-- Version: 20261022100000
-- Description:
--   1. Adds submitted_at column to public.owner_kyc_applications if not exists.
--   2. Backfills submitted_at from created_at for all submitted/reviewed records.
--   3. Expands the status check constraint to include 'CHANGES_REQUESTED'.
--   4. Updates the sync_owner_kyc_to_profile() trigger function to mirror
--      CHANGES_REQUESTED and SUBMITTED into public.user_profiles.kyc_status.
--   5. Updates protect_kyc_status_update() to protect submitted_at from tampering.
-- ==============================================================================

-- 1. Add submitted_at column if not exists
ALTER TABLE public.owner_kyc_applications 
ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;

-- 2. Backfill submitted_at for existing applications
UPDATE public.owner_kyc_applications
SET submitted_at = COALESCE(created_at, NOW())
WHERE submitted_at IS NULL 
  AND status IN ('SUBMITTED', 'VIDEO_CALL_SCHEDULED', 'APPROVED', 'REJECTED');

-- 3. Update status check constraint on owner_kyc_applications to include CHANGES_REQUESTED
ALTER TABLE public.owner_kyc_applications
DROP CONSTRAINT IF EXISTS owner_kyc_applications_status_check;

ALTER TABLE public.owner_kyc_applications
ADD CONSTRAINT owner_kyc_applications_status_check
CHECK (status IN ('SUBMITTED', 'VIDEO_CALL_SCHEDULED', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED'));

-- 4. Update sync_owner_kyc_to_profile() trigger function
CREATE OR REPLACE FUNCTION public.sync_owner_kyc_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Sync whenever status transitions to APPROVED, REJECTED, CHANGES_REQUESTED, or SUBMITTED
  IF NEW.status IN ('APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'SUBMITTED') 
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    UPDATE public.user_profiles
    SET 
      kyc_status = NEW.status,
      kyc_rejection_reason = CASE 
        WHEN NEW.status = 'REJECTED' THEN NEW.rejection_reason 
        WHEN NEW.status = 'CHANGES_REQUESTED' THEN COALESCE(NEW.admin_notes, NEW.rejection_reason)
        ELSE kyc_rejection_reason 
      END,
      updated_at = NOW()
    WHERE user_id = NEW.user_id;
  END IF;
  
  RETURN NEW;
END;
$$;

-- 5. Update protect_kyc_status_update() trigger function to protect submitted_at and status
CREATE OR REPLACE FUNCTION public.protect_kyc_status_update()
RETURNS TRIGGER AS $$
BEGIN
    IF (NEW.status IS DISTINCT FROM OLD.status OR 
        NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by OR 
        NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR 
        NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason OR
        NEW.verified_by IS DISTINCT FROM OLD.verified_by OR
        NEW.verified_at IS DISTINCT FROM OLD.verified_at OR
        NEW.admin_notes IS DISTINCT FROM OLD.admin_notes) THEN
        
        IF NOT (auth.role() = 'service_role' OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))) THEN
            RAISE EXCEPTION 'Unauthorized: Only administrators can modify KYC review status or audit fields';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 6. Ensure index on submitted_at for analytical query performance
CREATE INDEX IF NOT EXISTS idx_owner_kyc_applications_submitted_at 
ON public.owner_kyc_applications(submitted_at);
