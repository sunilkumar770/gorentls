-- Migration: 20261114170000_reverification_and_policy_hardening.sql
-- Description: Hardens public listings policy, enquiry REST access, regulatory re-verification trigger with admin bypass, KYC verification checks, and booking table INSERT lockdowns.

BEGIN;

-- 1. Regulatory Re-verification Trigger on Listings with Admin Bypass
-- Resets verification_status to 'PENDING' ONLY on regulatory/identification attributes
-- Safe attributes (images, has_ac, daily_km_limit, vehicle_subtype) do NOT force unpublishing.
CREATE OR REPLACE FUNCTION public.reset_listing_verification_on_critical_edit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
BEGIN
  -- Bypass re-verification reset for platform admins, postgres superuser, and backend service_role
  IF (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     OR v_role = 'service_role'
     OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- If listing was VERIFIED and any regulatory or licensing attribute changed:
  IF OLD.verification_status = 'VERIFIED' AND (
    NEW.category IS DISTINCT FROM OLD.category OR
    NEW.seating_capacity IS DISTINCT FROM OLD.seating_capacity OR
    NEW.driver_option IS DISTINCT FROM OLD.driver_option OR
    NEW.registration_number IS DISTINCT FROM OLD.registration_number OR
    NEW.permit_type IS DISTINCT FROM OLD.permit_type OR
    NEW.permit_expiry IS DISTINCT FROM OLD.permit_expiry OR
    NEW.insurance_expiry IS DISTINCT FROM OLD.insurance_expiry OR
    NEW.fitness_expiry IS DISTINCT FROM OLD.fitness_expiry
  ) THEN
    NEW.verification_status := 'PENDING';
    NEW.is_published := false;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reset_listing_verification_on_critical_edit ON public.listings;
CREATE TRIGGER trg_reset_listing_verification_on_critical_edit
  BEFORE UPDATE ON public.listings
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_listing_verification_on_critical_edit();

-- 2. Unified Public Listings SELECT Policy (cleanly drops all legacy variants)
DROP POLICY IF EXISTS "Anyone can view active listings" ON public.listings;
DROP POLICY IF EXISTS "Anyone can view published listings" ON public.listings;

CREATE POLICY "Anyone can view published listings"
  ON public.listings FOR SELECT
  USING (
    (
      (status = 'active')
      AND (is_published = true)
      AND (is_available = true)
      AND (is_bookable = true)
      AND (verification_status = 'VERIFIED')
      AND (owner_kyc_eligible = true)
    )
    OR (auth.uid() = owner_id)
    OR public.is_admin(auth.uid())
  );

-- 3. Restrict booking_enquiries Direct REST Access
-- 3a. Constraint: DPDP 2023 statutory consent MUST be true
ALTER TABLE public.booking_enquiries DROP CONSTRAINT IF EXISTS chk_enquiries_consent_dpdp;
ALTER TABLE public.booking_enquiries ADD CONSTRAINT chk_enquiries_consent_dpdp
  CHECK (consent_dpdp = true);

-- 3b. Inserts ONLY via server route (/api/enquiries) using service_role
DROP POLICY IF EXISTS "Anyone can insert booking enquiries" ON public.booking_enquiries;
DROP POLICY IF EXISTS "Enquiries inserted via server route only" ON public.booking_enquiries;

CREATE POLICY "Enquiries inserted via server route only"
  ON public.booking_enquiries FOR INSERT
  TO service_role
  WITH CHECK (true);

REVOKE INSERT ON public.booking_enquiries FROM anon, authenticated;
GRANT INSERT ON public.booking_enquiries TO service_role;

-- 3c. Owner UPDATE restricted to status column only
DROP POLICY IF EXISTS "Owners can update their received enquiries" ON public.booking_enquiries;
DROP POLICY IF EXISTS "Owners can update enquiry status" ON public.booking_enquiries;

CREATE POLICY "Owners can update enquiry status"
  ON public.booking_enquiries FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = booking_enquiries.listing_id
        AND l.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    status IN ('PENDING', 'CONTACTED', 'QUOTED', 'DECLINED', 'EXPIRED')
  );

REVOKE UPDATE ON public.booking_enquiries FROM authenticated, anon;
GRANT UPDATE (status) ON public.booking_enquiries TO authenticated;

-- 4. Lock down direct client INSERTs on booking_intents and vehicle_bookings
DROP POLICY IF EXISTS "insert_booking_intents" ON public.booking_intents;
DROP POLICY IF EXISTS "authenticated_insert_booking_intents" ON public.booking_intents;

REVOKE INSERT ON public.booking_intents FROM anon, authenticated;
REVOKE INSERT ON public.vehicle_bookings FROM anon, authenticated;
GRANT INSERT ON public.booking_intents TO service_role;
GRANT INSERT ON public.vehicle_bookings TO service_role;

-- 5. Hardened check_listing_kyc_status() using owner_user_id on store_onboarding_profiles
CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_kyc TEXT;
  v_store_approved BOOLEAN := FALSE;
BEGIN
  -- Verify owner personal KYC status in user_profiles
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles
  WHERE user_id = NEW.owner_id;

  -- Verify store onboarding profile approval using owner_user_id
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
  ) THEN
    SELECT COALESCE(bool_and(onboarding_status = 'APPROVED'), false) INTO v_store_approved
    FROM public.store_onboarding_profiles
    WHERE owner_user_id = NEW.owner_id;
  END IF;

  NEW.owner_kyc_eligible := COALESCE(v_kyc = 'APPROVED' AND v_store_approved, false);

  -- Publication check
  IF (NEW.is_published = true OR NEW.status IN ('PUBLISHED', 'active')) AND NOT NEW.owner_kyc_eligible THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_published := false;
      IF NEW.status IN ('PUBLISHED', 'active') THEN
        NEW.status := 'draft';
      END IF;
    ELSE
      RAISE EXCEPTION 'CANNOT_PUBLISH_UNAPPROVED_OWNER: Owner identity and store onboarding must be approved before publishing listings'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 6. Hardened protect_profile_kyc_status_update() supporting admins and service_role
CREATE OR REPLACE FUNCTION public.protect_profile_kyc_status_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF NEW.kyc_status IS NOT DISTINCT FROM OLD.kyc_status THEN
    RETURN NEW;
  END IF;

  -- Allow service_role, postgres, supabase_admin, or active admin users
  IF (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     OR v_role = 'service_role'
     OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unauthorized: only administrators or verification service may update kyc_status'
    USING ERRCODE = '42501';
END;
$function$;

COMMIT;
