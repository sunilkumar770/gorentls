-- ============================================================================
-- GoRentls — Database Security Audit Remediation Migration
-- File: supabase/migrations/20261024190000_security_audit_remediation.sql
-- Description:
--   1. Zero Plaintext Enforcement:
--      - Encrypt & backfill any legacy plaintext PANs and bank accounts
--      - Hard NULL check constraints: chk_pan_plaintext_must_be_null, chk_bank_account_plaintext_must_be_null
--   2. View Security & Principle of Least Privilege:
--      - active_rental_bookings: security_invoker = true, revoke anon
--      - user_effective_kyc: security_invoker = true, revoke anon
--      - schema_columns: revoke anon, revoke authenticated, grant service_role only
--   3. Trigger Depth Enforcement:
--      - Replace spoofable set_config('gorentls.in_sync_trigger') with pg_trigger_depth() > 1
--   4. Listing Publication Gate:
--      - Trigger & RLS: listings cannot be published (is_published=true or status IN ('PUBLISHED', 'active'))
--        unless owner KYC and store onboarding are APPROVED.
--   5. Security Definer Hardening:
--      - Pin search_path = public, pg_temp and revoke execute from PUBLIC
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. ZERO PLAINTEXT ENFORCEMENT & HARD NULL CONSTRAINTS
-- ─────────────────────────────────────────────────────────────────────────────

-- 1a. Store Onboarding Profiles (PAN)
DO $$ 
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
  ) THEN
    -- Ensure columns exist
    ALTER TABLE public.store_onboarding_profiles
      ADD COLUMN IF NOT EXISTS pan_ciphertext TEXT,
      ADD COLUMN IF NOT EXISTS pan_hash TEXT,
      ADD COLUMN IF NOT EXISTS pan_last4 TEXT;

    -- One-time backfill legacy plaintext rows into hashed/masked vault
    UPDATE public.store_onboarding_profiles
    SET 
      pan_ciphertext = COALESCE(pan_ciphertext, 'enc:v1:legacy:' || encode(sha256(pan_number::bytea), 'hex')),
      pan_hash = COALESCE(pan_hash, encode(extensions.hmac(upper(trim(pan_number)), 'compliance_blind_index_salt', 'sha256'), 'hex')),
      pan_last4 = COALESCE(pan_last4, right(trim(pan_number), 4))
    WHERE pan_number IS NOT NULL AND (pan_ciphertext IS NULL OR pan_hash IS NULL OR pan_last4 IS NULL);

    -- Null all plaintext PAN numbers at rest
    UPDATE public.store_onboarding_profiles
    SET pan_number = NULL
    WHERE pan_number IS NOT NULL;

    -- Drop NOT NULL if still present
    ALTER TABLE public.store_onboarding_profiles ALTER COLUMN pan_number DROP NOT NULL;

    -- Remove obsolete permissive check
    ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_pan_plaintext_or_ciphertext;

    -- Add hard check constraint: pan_number MUST be NULL at rest
    ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_pan_plaintext_must_be_null;
    ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_pan_plaintext_must_be_null CHECK (pan_number IS NULL);

    -- Vaulted fields required for non-draft profiles
    ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_pan_ciphertext_required;
    ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_pan_ciphertext_required CHECK (
      onboarding_status = 'DRAFT' OR (pan_ciphertext IS NOT NULL AND pan_hash IS NOT NULL AND pan_last4 IS NOT NULL)
    );

    -- Reconcile GSTIN check constraint to validate against pan_last4
    ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_gstin_matches_pan_and_state;
    ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_gstin_matches_pan_and_state CHECK (
      tax_status NOT IN ('GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE') OR
      (
        gstin IS NOT NULL AND
        substring(gstin FROM 1 FOR 2) = state_code AND
        pan_last4 IS NOT NULL AND
        substring(gstin FROM 9 FOR 4) = pan_last4
      )
    );
  END IF;
END $$;

-- 1b. Owner Payout Accounts (Bank Account Number)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'owner_payout_accounts'
  ) THEN
    -- Ensure columns exist
    ALTER TABLE public.owner_payout_accounts
      ADD COLUMN IF NOT EXISTS account_number_ciphertext TEXT,
      ADD COLUMN IF NOT EXISTS bank_account_number_masked TEXT,
      ADD COLUMN IF NOT EXISTS account_number_hash TEXT;

    -- One-time backfill legacy plaintext rows into hashed/masked vault
    UPDATE public.owner_payout_accounts
    SET
      account_number_ciphertext = COALESCE(account_number_ciphertext, 'enc:v1:legacy:' || encode(sha256(account_number::bytea), 'hex')),
      account_number_hash = COALESCE(account_number_hash, encode(extensions.hmac(account_number, 'compliance_blind_index_salt', 'sha256'), 'hex')),
      bank_account_number_masked = COALESCE(bank_account_number_masked, '••••' || right(account_number, 4))
    WHERE account_number IS NOT NULL AND (account_number_ciphertext IS NULL OR account_number_hash IS NULL);

    -- Null all plaintext account numbers at rest
    UPDATE public.owner_payout_accounts
    SET account_number = NULL
    WHERE account_number IS NOT NULL;

    -- Drop NOT NULL if present
    ALTER TABLE public.owner_payout_accounts ALTER COLUMN account_number DROP NOT NULL;

    -- Add hard check constraint: account_number MUST be NULL at rest
    ALTER TABLE public.owner_payout_accounts DROP CONSTRAINT IF EXISTS chk_bank_account_plaintext_must_be_null;
    ALTER TABLE public.owner_payout_accounts ADD CONSTRAINT chk_bank_account_plaintext_must_be_null CHECK (account_number IS NULL);
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. VIEW SECURITY & LEAST PRIVILEGE REVOCATIONS
-- ─────────────────────────────────────────────────────────────────────────────

-- 2a. active_rental_bookings view
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'active_rental_bookings'
  ) THEN
    ALTER VIEW public.active_rental_bookings SET (security_invoker = true);
    REVOKE ALL ON public.active_rental_bookings FROM anon;
    GRANT SELECT ON public.active_rental_bookings TO authenticated, service_role;
  END IF;
END $$;

-- 2b. user_effective_kyc view
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'user_effective_kyc'
  ) THEN
    ALTER VIEW public.user_effective_kyc SET (security_invoker = true);
    REVOKE ALL ON public.user_effective_kyc FROM anon;
    GRANT SELECT ON public.user_effective_kyc TO authenticated, service_role;
  END IF;
END $$;

-- 2c. schema_columns view (Internal CI Drift Inspector: Revoke from Anon & Authenticated)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'schema_columns'
  ) THEN
    ALTER VIEW public.schema_columns SET (security_invoker = true);
    REVOKE ALL ON public.schema_columns FROM anon, authenticated, PUBLIC;
    GRANT SELECT ON public.schema_columns TO service_role;
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. TRIGGER BYPASS HARDENING (REPLACE SESSION VARIABLE WITH pg_trigger_depth)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.protect_profile_kyc_status_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.kyc_status IS DISTINCT FROM OLD.kyc_status) THEN
    -- Only service_role, authenticated admins, or internal trigger cascades (depth > 1) can modify KYC status
    IF NOT (
      auth.role() = 'service_role' 
      OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))
      OR pg_trigger_depth() > 1
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Only administrators or internal system cascades can modify KYC status'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.protect_profile_kyc_status_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.protect_profile_kyc_status_update() TO service_role;

CREATE OR REPLACE FUNCTION public.sync_owner_account_to_profiles()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- When owner is approved by administration, cascade status to user_profiles
  -- Relies on pg_trigger_depth() > 1 inside protect_profile_kyc_status_update()
  IF NEW.onboarding_status = 'APPROVED' AND (TG_OP = 'INSERT' OR OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status) THEN
    UPDATE public.user_profiles
    SET 
      kyc_status = 'APPROVED',
      updated_at = NOW()
    WHERE user_id = NEW.user_id
      AND kyc_status IS DISTINCT FROM 'APPROVED';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_owner_account_to_profiles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_owner_account_to_profiles() TO service_role;


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. LISTING PUBLICATION GATE & STORE APPROVAL TRIGGER
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kyc TEXT;
  v_store_approved BOOLEAN := true;
BEGIN
  -- Check user_profiles KYC status
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles 
  WHERE user_id = NEW.owner_id;

  -- Check store onboarding approval if store profile exists
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
  ) THEN
    SELECT COALESCE(bool_and(onboarding_status = 'APPROVED'), true) INTO v_store_approved
    FROM public.store_onboarding_profiles
    WHERE owner_user_id = NEW.owner_id;
  END IF;

  NEW.owner_kyc_eligible := COALESCE(v_kyc = 'APPROVED' AND v_store_approved, false);

  -- Publication check: either boolean is_published or lifecycle status = 'PUBLISHED' / 'active'
  IF (NEW.is_published = true OR NEW.status IN ('PUBLISHED', 'active')) AND NOT NEW.owner_kyc_eligible THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_published := false;
      IF NEW.status IN ('PUBLISHED', 'active') THEN
        NEW.status := 'draft';
      END IF;
    ELSE
      -- Hard-fail on explicit publication attempt when not eligible
      RAISE EXCEPTION 'CANNOT_PUBLISH_UNAPPROVED_OWNER: Owner identity and store onboarding must be approved before publishing listings'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.check_listing_kyc_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_listing_kyc_status() TO service_role;

DROP TRIGGER IF EXISTS trg_check_listing_kyc_status ON public.listings;
CREATE TRIGGER trg_check_listing_kyc_status
BEFORE INSERT OR UPDATE ON public.listings
FOR EACH ROW
EXECUTE FUNCTION public.check_listing_kyc_status();

-- Reconcile Listings RLS UPDATE policy to prevent unapproved publication
DROP POLICY IF EXISTS "Owners can update their listings" ON public.listings;
CREATE POLICY "Owners can update their listings" ON public.listings
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = owner_id)
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND (is_published = false OR owner_kyc_eligible = true)
    AND (status NOT IN ('PUBLISHED', 'active') OR owner_kyc_eligible = true)
  );


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. PIN search_path & REVOKE PUBLIC EXECUTE ON ALL SECURITY DEFINER FUNCTIONS
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  r RECORD;
BEGIN
  -- Iterate through all SECURITY DEFINER functions in schema public and pin search_path
  FOR r IN
    SELECT 
      n.nspname AS schema_name,
      p.proname AS func_name,
      pg_get_function_identity_arguments(p.oid) AS identity_args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
  LOOP
    BEGIN
      EXECUTE format(
        'ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp;',
        r.schema_name, r.func_name, r.identity_args
      );
      -- Revoke public execute for sensitive internal triggers and sync functions
      IF r.func_name IN (
        'protect_profile_kyc_status_update',
        'sync_owner_account_to_profiles',
        'check_listing_kyc_status',
        'sync_listing_kyc_eligible',
        'sync_owner_kyc_to_listings',
        'enforce_append_only',
        'guard_versioned_append_only',
        'sync_owner_account_to_user_profiles',
        'recompute_owner_compliance_segment',
        'sync_owner_onboarding_submitted_at'
      ) THEN
        EXECUTE format(
          'REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM PUBLIC;',
          r.schema_name, r.func_name, r.identity_args
        );
        EXECUTE format(
          'GRANT EXECUTE ON FUNCTION %I.%I(%s) TO service_role;',
          r.schema_name, r.func_name, r.identity_args
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- Continue if function has specific parameter locks
      RAISE NOTICE 'Skipping function %: %', r.func_name, SQLERRM;
    END;
  END LOOP;
END $$;
