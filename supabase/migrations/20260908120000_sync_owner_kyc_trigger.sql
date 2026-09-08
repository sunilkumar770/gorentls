-- ==============================================================================
-- Migration: Synchronize Store KYC Status to User Profiles via Database Trigger
-- Version: 20260908120000
-- Description: Establishes public.user_profiles.kyc_status as the single source
--              of truth for user KYC approval state. Automatically synchronizes
--              approvals and rejections from public.owner_kyc_applications.
-- ==============================================================================

-- 1. Create or replace the synchronization trigger function
CREATE OR REPLACE FUNCTION public.sync_owner_kyc_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Sync whenever status transitions to APPROVED or REJECTED
  IF NEW.status IN ('APPROVED', 'REJECTED') AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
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

-- 2. Restrict direct function invocation to administrative roles
REVOKE EXECUTE ON FUNCTION public.sync_owner_kyc_to_profile() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_owner_kyc_to_profile() TO postgres, service_role;

-- 3. Attach trigger to owner_kyc_applications for both INSERT and UPDATE
DROP TRIGGER IF EXISTS trg_sync_owner_kyc ON public.owner_kyc_applications;
CREATE TRIGGER trg_sync_owner_kyc
  AFTER INSERT OR UPDATE ON public.owner_kyc_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_owner_kyc_to_profile();

-- 4. Create authoritative read-only view for consumers
CREATE OR REPLACE VIEW public.user_effective_kyc AS
SELECT
  up.user_id,
  CASE
    WHEN up.kyc_status = 'APPROVED' THEN 'APPROVED'
    ELSE COALESCE(up.kyc_status, 'NOT_SUBMITTED')
  END AS kyc_status
FROM public.user_profiles up;

GRANT SELECT ON public.user_effective_kyc TO authenticated, anon, service_role;

COMMENT ON FUNCTION public.sync_owner_kyc_to_profile() IS 
  'Single source of truth trigger: automatically synchronizes store KYC approval and rejection status from owner_kyc_applications to user_profiles.kyc_status. Do NOT manually dual-write in application code.';
