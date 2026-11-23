-- Migration: 20261114163000_hotfix_protect_user_role_security.sql
-- Description: Comprehensive hotfix hardening user_type mutation, signup injection, invited sync removal, and table/column update permissions.

BEGIN;

-- 1. Hardened protect_user_role_update trigger function (allow-list RENTER <-> OWNER, blocks ADMIN/SUPER_ADMIN)
CREATE OR REPLACE FUNCTION public.protect_user_role_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_jwt_role TEXT;
  v_is_service_or_admin BOOLEAN := FALSE;
BEGIN
  -- If user_type is not changing, proceed without action
  IF NEW.user_type IS NOT DISTINCT FROM OLD.user_type THEN
    RETURN NEW;
  END IF;

  -- Determine JWT role
  BEGIN
    v_jwt_role := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), auth.jwt()->>'role', '');
  EXCEPTION WHEN OTHERS THEN
    v_jwt_role := '';
  END;

  -- 1. Trust true database superusers (with no user claims) and service_role callers
  IF v_jwt_role = 'service_role'
     OR (session_user IN ('postgres', 'supabase_admin', 'service_role') AND auth.uid() IS NULL) THEN
    v_is_service_or_admin := TRUE;
  END IF;

  IF v_is_service_or_admin THEN
    INSERT INTO public.role_change_log (user_id, old_role, new_role, changed_by)
    VALUES (NEW.id, OLD.user_type, NEW.user_type, COALESCE(auth.uid()::text, session_user));
    RETURN NEW;
  END IF;

  -- 2. Allow-list transitions: unprivileged callers can ONLY switch between RENTER and OWNER
  IF OLD.user_type IN ('RENTER', 'OWNER') AND NEW.user_type IN ('RENTER', 'OWNER') THEN
    INSERT INTO public.role_change_log (user_id, old_role, new_role, changed_by)
    VALUES (NEW.id, OLD.user_type, NEW.user_type, COALESCE(auth.uid()::text, session_user));
    RETURN NEW;
  END IF;

  -- 3. Hard-reject any attempt to set or mutate ADMIN, SUPER_ADMIN, or arbitrary roles
  RAISE EXCEPTION 'user_type change not permitted'
    USING ERRCODE = '42501';
END;
$function$;

-- 2. Hardened handle_new_user trigger function (sanitizes user metadata on signup)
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

  -- STRICT SANITIZATION: Client-supplied user_type may ONLY be RENTER or OWNER.
  -- Defaults to RENTER. Never allow ADMIN or SUPER_ADMIN on signup.
  v_user_type := COALESCE(
    NULLIF(new.raw_user_meta_data->>'user_type', ''),
    'RENTER'
  );

  IF v_user_type NOT IN ('RENTER', 'OWNER') THEN
    v_user_type := 'RENTER';
  END IF;

  -- Insert into public.users
  INSERT INTO public.users (id, email, full_name, phone, user_type)
  VALUES (new.id, new.email, v_full_name, v_phone, v_user_type)
  ON CONFLICT (id) DO NOTHING;

  -- Insert into public.user_profiles
  INSERT INTO public.user_profiles (user_id, kyc_status)
  VALUES (new.id, 'PENDING')
  ON CONFLICT (user_id) DO NOTHING;

  -- Insert into public.user_settings
  INSERT INTO public.user_settings (user_id)
  VALUES (new.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$function$;

-- 3. Insert guard trigger on public.users to block direct insertions with admin roles
CREATE OR REPLACE FUNCTION public.protect_user_role_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_jwt_role TEXT;
BEGIN
  BEGIN
    v_jwt_role := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), auth.jwt()->>'role', '');
  EXCEPTION WHEN OTHERS THEN
    v_jwt_role := '';
  END;

  IF v_jwt_role = 'service_role'
     OR (session_user IN ('postgres', 'supabase_admin', 'service_role') AND auth.uid() IS NULL) THEN
    RETURN NEW;
  END IF;

  IF NEW.user_type NOT IN ('RENTER', 'OWNER') THEN
    RAISE EXCEPTION 'user_type insert not permitted'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_protect_user_role_insert ON public.users;
CREATE TRIGGER trg_protect_user_role_insert
  BEFORE INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_user_role_insert();

-- 4. Neutralize legacy vulnerable invited sync trigger from auth.users
DROP TRIGGER IF EXISTS trg_handle_invited_user_sync ON auth.users;
DROP FUNCTION IF EXISTS public.handle_invited_user_sync();

-- 5. True Table-Level UPDATE Revocation and Principle of Least Privilege Column Grants
-- Revoke wide table-level UPDATE from unprivileged roles
REVOKE UPDATE ON public.users FROM authenticated, anon;
REVOKE UPDATE ON public.user_profiles FROM authenticated, anon;
REVOKE UPDATE ON public.listings FROM authenticated, anon;

-- Ensure required address and banking columns exist before granting column-level UPDATE
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS postal_code TEXT,
  ADD COLUMN IF NOT EXISTS unit_number TEXT,
  ADD COLUMN IF NOT EXISTS building_name TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_last4 TEXT;

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS unit_number TEXT,
  ADD COLUMN IF NOT EXISTS building_name TEXT;

-- Grant UPDATE ONLY on safe, non-sensitive columns to authenticated role
GRANT UPDATE (full_name, phone) ON public.users TO authenticated;

GRANT UPDATE (
  profile_picture, date_of_birth, address, city, state, pincode, postal_code,
  formatted_address, place_id, latitude, longitude, locality, landmark,
  address_source, unit_number, building_name, kyc_document_type,
  kyc_document_id, kyc_document_url, pan_ciphertext, pan_hash, pan_last4,
  aadhaar_last4, bank_account_last4
) ON public.user_profiles TO authenticated;

GRANT UPDATE (
  title, description, category, type, price_per_day, security_deposit,
  location, city, state, latitude, longitude, specifications, images,
  is_available, is_published, status, map_url, formatted_address, place_id,
  locality, postal_code, landmark, address_source, unit_number, building_name,
  is_bookable, offers_self_drive, offers_with_driver, self_drive_price_per_day,
  with_driver_price_per_day, driver_notes, vehicle_subtype, seating_capacity,
  has_ac, driver_option, daily_km_limit, extra_km_rate, fuel_type, transmission,
  registration_number, permit_type, permit_expiry, insurance_expiry, fitness_expiry,
  previous_status
) ON public.listings TO authenticated;

COMMIT;
