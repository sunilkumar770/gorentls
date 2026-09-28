-- ==============================================================================
-- Migration: Allow service_role to update user_type in protect_user_role_update
-- Version: 20260928120000
-- Description: Permits service_role (PostgREST service role / Supabase adminClient)
--              and verified administrators to update public.users.user_type without
--              requiring interactive admin login credentials or JWT impersonation.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.protect_user_role_update()
RETURNS TRIGGER AS $$
BEGIN
    -- 1. Permit service_role callers (Supabase Admin client / PostgREST service_role key)
    IF current_setting('request.jwt.claim.role', true) = 'service_role'
       OR (auth.jwt() ->> 'role') = 'service_role' THEN
        RETURN NEW;
    END IF;

    -- 2. Guard against non-admin callers attempting to mutate user_type directly
    IF NEW.user_type IS DISTINCT FROM OLD.user_type THEN
        IF public.get_auth_user_type() NOT IN ('ADMIN', 'SUPER_ADMIN') THEN
            NEW.user_type := OLD.user_type;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

COMMENT ON FUNCTION public.protect_user_role_update() IS
  'Protects user_type from unauthorized modification, while explicitly permitting service_role callers and administrators.';
