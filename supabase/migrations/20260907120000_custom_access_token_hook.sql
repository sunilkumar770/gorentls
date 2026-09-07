-- ==============================================================================
-- Migration: Supabase Custom Access Token Hook & Role Single Source of Truth
-- Version: 20260907120000
-- ==============================================================================
-- Makes public.users.user_type the single source of truth for user roles.
-- The custom access token hook reads user_type from public.users and injects it
-- into the JWT's claims.app_metadata.user_type during token issuance, refresh,
-- and rotation.
-- ==============================================================================

-- 1. Create the Custom Access Token Hook function
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  claims jsonb;
  user_role text;
  v_user_id text;
BEGIN
  v_user_id := event->>'user_id';

  -- Defensive check: safely query public.users if user_id is provided
  IF v_user_id IS NOT NULL THEN
    BEGIN
      SELECT user_type INTO user_role
      FROM public.users
      WHERE id = v_user_id::uuid;
    EXCEPTION WHEN OTHERS THEN
      user_role := 'RENTER';
    END;
  END IF;

  claims := COALESCE(event->'claims', '{}'::jsonb);

  -- Ensure claims.app_metadata object exists before setting child keys
  IF NOT (claims ? 'app_metadata') OR claims->'app_metadata' IS NULL OR jsonb_typeof(claims->'app_metadata') <> 'object' THEN
    claims := jsonb_set(claims, '{app_metadata}', '{}'::jsonb, true);
  END IF;

  -- Inject user_type into app_metadata (single source of truth)
  claims := jsonb_set(
    claims,
    '{app_metadata,user_type}',
    to_jsonb(COALESCE(UPPER(user_role), 'RENTER'))
  );

  -- Also set app_metadata.role for backwards compatibility with legacy claim readers
  claims := jsonb_set(
    claims,
    '{app_metadata,role}',
    to_jsonb(COALESCE(UPPER(user_role), 'RENTER'))
  );

  event := jsonb_set(event, '{claims}', claims);
  RETURN event;
EXCEPTION WHEN OTHERS THEN
  -- Fail-safe: never crash Supabase Auth token issuance on unexpected hook error
  RETURN event;
END;
$$;

-- Grant execution to the supabase_auth_admin role (required for Supabase Auth Hooks)
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook TO supabase_auth_admin;
REVOKE EXECUTE ON FUNCTION public.custom_access_token_hook FROM authenticated, anon, public;

-- 2. Add documentation comment to handle_new_user()
COMMENT ON FUNCTION public.handle_new_user() IS
  'Default new users to RENTER. OWNER role, when explicitly requested at signup,
   is applied by /auth/callback via direct UPDATE immediately after this trigger fires.
   Do NOT rely on OAuth provider metadata for role — Supabase does not forward
   custom metadata through signInWithOAuth.';

-- 3. Harden protect_user_role_update trigger function
-- Allows service_role and RENTER <-> OWNER role switches while preserving protection on ADMIN roles
CREATE OR REPLACE FUNCTION public.protect_user_role_update()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.user_type IS DISTINCT FROM OLD.user_type THEN
    -- Allow service_role to update any role
    IF auth.role() = 'service_role' THEN
      RETURN NEW;
    END IF;

    -- Only admins can promote to or demote from ADMIN / SUPER_ADMIN
    IF (NEW.user_type IN ('ADMIN', 'SUPER_ADMIN') OR OLD.user_type IN ('ADMIN', 'SUPER_ADMIN')) THEN
      IF public.get_auth_user_type() NOT IN ('ADMIN', 'SUPER_ADMIN') THEN
        NEW.user_type := OLD.user_type;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
