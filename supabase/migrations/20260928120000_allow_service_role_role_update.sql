-- ==============================================================================
-- Migration: Allow service_role to update user_type and log transitions
-- Version: 20260928120000
-- Description: Permits service_role (PostgREST service role / Supabase adminClient)
--              and verified administrators to update public.users.user_type,
--              while recording all role transitions to role_change_log.
-- ==============================================================================

-- 1. Create audit table for role changes
CREATE TABLE IF NOT EXISTS public.role_change_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    old_role TEXT,
    new_role TEXT NOT NULL,
    changed_by TEXT NOT NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.role_change_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS role_change_log_service_role ON public.role_change_log;
CREATE POLICY role_change_log_service_role ON public.role_change_log
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS role_change_log_admin_read ON public.role_change_log;
CREATE POLICY role_change_log_admin_read ON public.role_change_log
    FOR SELECT TO authenticated
    USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- 2. Define hardened trigger function
CREATE OR REPLACE FUNCTION public.protect_user_role_update()
RETURNS TRIGGER AS $$
DECLARE
    v_actor TEXT;
    v_is_authorized BOOLEAN := FALSE;
BEGIN
    -- Check if user_type is actually changing
    IF NEW.user_type IS NOT DISTINCT FROM OLD.user_type THEN
        RETURN NEW;
    END IF;

    -- Determine caller context & authorization
    IF current_setting('request.jwt.claim.role', true) = 'service_role'
       OR (auth.jwt() ->> 'role') = 'service_role'
       OR auth.role() = 'service_role'
       OR current_user IN ('service_role', 'supabase_admin', 'postgres') THEN
        v_is_authorized := TRUE;
        v_actor := 'service_role';
    ELSIF public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN') THEN
        v_is_authorized := TRUE;
        v_actor := COALESCE(auth.uid()::text, 'admin_session');
    END IF;

    -- Guard against non-admin / non-service callers attempting to mutate user_type directly
    IF NOT v_is_authorized THEN
        NEW.user_type := OLD.user_type;
        RETURN NEW;
    END IF;

    -- Record role change event in role_change_log
    INSERT INTO public.role_change_log (
        user_id,
        old_role,
        new_role,
        changed_by,
        changed_at
    ) VALUES (
        NEW.id,
        OLD.user_type,
        NEW.user_type,
        v_actor,
        NOW()
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Ensure trigger is BEFORE UPDATE on public.users
DROP TRIGGER IF EXISTS trg_protect_user_role_update ON public.users;
CREATE TRIGGER trg_protect_user_role_update
    BEFORE UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.protect_user_role_update();

COMMENT ON FUNCTION public.protect_user_role_update() IS
  'Protects user_type from unauthorized modification while permitting service_role and administrators, logging transitions to role_change_log.';
