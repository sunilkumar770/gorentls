-- Migration: 20261213190000_sync_user_type_to_auth_app_metadata.sql
-- Purpose: Keep auth.users.raw_app_meta_data (user_type & role) automatically synchronized
--          with public.users.user_type on every INSERT or UPDATE (including direct SQL upserts),
--          eliminating split-brain RBAC redirect loops between Edge Middleware and Node RSC.

CREATE OR REPLACE FUNCTION public.sync_user_type_to_auth_app_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
DECLARE
  v_role text;
BEGIN
  IF NEW.user_type IS NULL THEN
    RETURN NEW;
  END IF;

  v_role := UPPER(REGEXP_REPLACE(NEW.user_type::text, '^ROLE_', ''));

  UPDATE auth.users
  SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('user_type', v_role, 'role', v_role)
  WHERE id = NEW.id
    AND (
      (raw_app_meta_data->>'user_type') IS DISTINCT FROM v_role
      OR (raw_app_meta_data->>'role') IS DISTINCT FROM v_role
    );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_type_to_auth_app_metadata() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_user_type_to_auth_app_metadata ON public.users;

CREATE TRIGGER trg_sync_user_type_to_auth_app_metadata
AFTER INSERT OR UPDATE OF user_type ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.sync_user_type_to_auth_app_metadata();

-- One-time idempotent backfill for any existing drifted accounts (e.g., SQL-promoted admins/owners)
UPDATE auth.users AS au
SET raw_app_meta_data = COALESCE(au.raw_app_meta_data, '{}'::jsonb)
  || jsonb_build_object(
       'user_type', UPPER(REGEXP_REPLACE(pu.user_type::text, '^ROLE_', '')),
       'role', UPPER(REGEXP_REPLACE(pu.user_type::text, '^ROLE_', ''))
     )
FROM public.users AS pu
WHERE au.id = pu.id
  AND pu.user_type IS NOT NULL
  AND (
    (au.raw_app_meta_data->>'user_type') IS DISTINCT FROM UPPER(REGEXP_REPLACE(pu.user_type::text, '^ROLE_', ''))
    OR (au.raw_app_meta_data->>'role') IS DISTINCT FROM UPPER(REGEXP_REPLACE(pu.user_type::text, '^ROLE_', ''))
  );
