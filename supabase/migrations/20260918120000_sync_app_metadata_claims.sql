-- ==============================================================================
-- Migration: Synchronize user_type and kyc_status to auth.users.raw_app_meta_data
-- Version: 20260918120000
-- Description: Ensures Supabase Auth JWTs carry authoritative user_type and 
--              kyc_status claims at edge/middleware level.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.sync_user_claims_to_auth()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  target_user_id UUID;
  current_role TEXT;
  current_kyc TEXT;
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    target_user_id := NEW.id;
  ELSIF TG_TABLE_NAME = 'user_profiles' THEN
    target_user_id := NEW.user_id;
  ELSIF TG_TABLE_NAME = 'owner_kyc_applications' THEN
    target_user_id := NEW.user_id;
  END IF;

  IF target_user_id IS NOT NULL THEN
    SELECT user_type INTO current_role FROM public.users WHERE id = target_user_id;
    SELECT kyc_status INTO current_kyc FROM public.user_profiles WHERE user_id = target_user_id;

    UPDATE auth.users
    SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || 
      jsonb_build_object(
        'user_type', COALESCE(current_role, 'RENTER'),
        'role', COALESCE(current_role, 'RENTER'),
        'kyc_status', COALESCE(current_kyc, 'NOT_SUBMITTED')
      )
    WHERE id = target_user_id;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Non-blocking resiliency in case auth schema writes are restricted
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_user_claims_to_auth() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_user_claims_to_auth() TO postgres, service_role;

DROP TRIGGER IF EXISTS trg_sync_claims_on_users ON public.users;
CREATE TRIGGER trg_sync_claims_on_users
  AFTER INSERT OR UPDATE OF user_type ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_user_claims_to_auth();

DROP TRIGGER IF EXISTS trg_sync_claims_on_profiles ON public.user_profiles;
CREATE TRIGGER trg_sync_claims_on_profiles
  AFTER INSERT OR UPDATE OF kyc_status ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_user_claims_to_auth();
