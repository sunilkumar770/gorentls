-- ==============================================================================
-- Migration Rollback: Owner KYC Status Lifecycle, submitted_at, and Profile Synchronization
-- Version: 20261022100000_rollback
-- ==============================================================================

-- 1. Drop index on submitted_at
DROP INDEX IF EXISTS public.idx_owner_kyc_applications_submitted_at;

-- 2. Restore protect_kyc_status_update() without submitted_at check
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

-- 3. Restore sync_owner_kyc_to_profile() without CHANGES_REQUESTED
CREATE OR REPLACE FUNCTION public.sync_owner_kyc_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('APPROVED', 'REJECTED') 
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    UPDATE public.user_profiles
    SET 
      kyc_status = NEW.status,
      kyc_rejection_reason = CASE 
        WHEN NEW.status = 'REJECTED' THEN NEW.rejection_reason 
        ELSE kyc_rejection_reason 
      END,
      updated_at = NOW()
    WHERE user_id = NEW.user_id;
  END IF;
  
  RETURN NEW;
END;
$$;

-- 4. Restore original status check constraint
ALTER TABLE public.owner_kyc_applications
DROP CONSTRAINT IF EXISTS owner_kyc_applications_status_check;

ALTER TABLE public.owner_kyc_applications
ADD CONSTRAINT owner_kyc_applications_status_check
CHECK (status IN ('SUBMITTED', 'VIDEO_CALL_SCHEDULED', 'APPROVED', 'REJECTED'));

-- 5. Drop submitted_at column
ALTER TABLE public.owner_kyc_applications 
DROP COLUMN IF EXISTS submitted_at;
