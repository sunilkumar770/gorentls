-- Rollback: 20261114163000_hotfix_protect_user_role_security.rollback.sql
-- Description: Safely reverts table-level grants and drops insert guard.
-- IMPORTANT: Does NOT restore the vulnerable current_user privilege escalation function.

BEGIN;

-- 1. Restore table-level UPDATE grants if necessary
GRANT UPDATE ON public.users TO authenticated;
GRANT UPDATE ON public.user_profiles TO authenticated;
GRANT UPDATE ON public.listings TO authenticated;

-- 2. Drop insert guard trigger
DROP TRIGGER IF EXISTS trg_protect_user_role_insert ON public.users;
DROP FUNCTION IF EXISTS public.protect_user_role_insert();

-- 3. Restore previous handle_new_user definition
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_full_name TEXT;
  v_phone     TEXT;
  v_user_type TEXT;
BEGIN
  v_full_name := COALESCE(
    NULLIF(new.raw_user_meta_data->>'fullName', ''),
    NULLIF(new.raw_user_meta_data->>'full_name', ''),
    NULLIF(new.raw_user_meta_data->>'name', ''),
    ''
  );
  v_phone := COALESCE(NULLIF(new.raw_user_meta_data->>'phone', ''), '');
  v_user_type := COALESCE(NULLIF(new.raw_user_meta_data->>'user_type', ''), 'RENTER');

  INSERT INTO public.users (id, email, full_name, phone, user_type)
  VALUES (new.id, new.email, v_full_name, v_phone, v_user_type)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_profiles (user_id, kyc_status)
  VALUES (new.id, 'PENDING')
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_settings (user_id)
  VALUES (new.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$function$;

COMMIT;
