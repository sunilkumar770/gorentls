-- ============================================================================
-- GoRentls — Phase 2 (P1) Onboarding Consolidation, Schema Gaps & Audit Migration
-- File: supabase/migrations/20261024130000_p1_onboarding_consolidation_and_audit.sql
-- Purpose:
--   1. [GAP-01] Drop NOT NULL on pan_number, add chk_pan_plaintext_or_ciphertext,
--      and update chk_gstin_matches_pan_and_state to support pan_last4 when pan_number is NULL.
--   2. [GAP-02] Reconcile owner_consent_logs wide columns and declaration_code constraint.
--   3. [GAP-03] Add account_number_ciphertext to owner_payout_accounts for reversible vaulting.
--   4. [P1-03]  Create immutable kyc_document_access_logs for 15-minute presigned document audit.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. [GAP-01 Fix] Upgrade store_onboarding_profiles PAN constraints
DO $$ BEGIN
  -- Relax NOT NULL on pan_number so pan_ciphertext + pan_hash + pan_last4 can be used exclusively
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'store_onboarding_profiles' AND column_name = 'pan_number'
  ) THEN
    ALTER TABLE public.store_onboarding_profiles ALTER COLUMN pan_number DROP NOT NULL;
  END IF;
END $$;

-- Add check constraint ensuring either plaintext pan_number OR complete ciphertext vaulting exists
ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_pan_plaintext_or_ciphertext;
ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_pan_plaintext_or_ciphertext CHECK (
  pan_number IS NOT NULL OR (pan_ciphertext IS NOT NULL AND pan_hash IS NOT NULL AND pan_last4 IS NOT NULL)
);

-- Reconcile GSTIN check constraint to validate against pan_last4 when pan_number is NULL
ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_gstin_matches_pan_and_state;
ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_gstin_matches_pan_and_state CHECK (
  tax_status NOT IN ('GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE') OR
  (
    gstin IS NOT NULL AND
    substring(gstin FROM 1 FOR 2) = state_code AND
    (
      (pan_number IS NOT NULL AND substring(gstin FROM 3 FOR 10) = pan_number) OR
      (pan_number IS NULL AND pan_last4 IS NOT NULL AND substring(gstin FROM 9 FOR 4) = pan_last4)
    )
  )
);

-- 2. [GAP-02 Fix] Reconcile owner_consent_logs wide columns and declaration_code
DO $$ BEGIN
  -- If declaration_code exists, drop not null and default to 'D1_TO_D8_BUNDLE'
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'owner_consent_logs' AND column_name = 'declaration_code'
  ) THEN
    ALTER TABLE public.owner_consent_logs ALTER COLUMN declaration_code DROP NOT NULL;
    ALTER TABLE public.owner_consent_logs ALTER COLUMN declaration_code SET DEFAULT 'D1_TO_D8_BUNDLE';
  ELSE
    ALTER TABLE public.owner_consent_logs ADD COLUMN declaration_code TEXT DEFAULT 'D1_TO_D8_BUNDLE';
  END IF;

  -- Relax legacy columns to nullable if they exist
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'owner_consent_logs' AND column_name = 'document_version'
  ) THEN
    ALTER TABLE public.owner_consent_logs ALTER COLUMN document_version DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'owner_consent_logs' AND column_name = 'document_sha256_hash'
  ) THEN
    ALTER TABLE public.owner_consent_logs ALTER COLUMN document_sha256_hash DROP NOT NULL;
  END IF;
END $$;

-- Update declaration_code constraint to support D1_TO_D8_BUNDLE
ALTER TABLE public.owner_consent_logs DROP CONSTRAINT IF EXISTS owner_consent_logs_declaration_code_check;
ALTER TABLE public.owner_consent_logs ADD CONSTRAINT owner_consent_logs_declaration_code_check CHECK (
  declaration_code IS NULL OR
  declaration_code IN ('D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8_DPDP', 'D1_TO_D8_BUNDLE')
);

-- Ensure all wide unbundled DPDP columns exist
ALTER TABLE public.owner_consent_logs
  ADD COLUMN IF NOT EXISTS d1_business_identity BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS d2_gst_unregistered BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS d3_gst_registered BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS d4_commercial_vehicle_compliance BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS d5_payment_and_tds_authorisation BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS d6_marketplace_intermediary_role BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS d7_refund_and_damage_rules BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS d8_dpdp_privacy_notice_unbundled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS consent_version TEXT,
  ADD COLUMN IF NOT EXISTS consent_sha256_hash TEXT,
  ADD COLUMN IF NOT EXISTS ip_address TEXT,
  ADD COLUMN IF NOT EXISTS user_agent TEXT;

-- 3. [GAP-03 Fix] Add reversible ciphertext vaulting to owner_payout_accounts
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'owner_payout_accounts'
  ) THEN
    ALTER TABLE public.owner_payout_accounts
      ADD COLUMN IF NOT EXISTS account_number_ciphertext TEXT,
      ADD COLUMN IF NOT EXISTS bank_account_number_masked TEXT,
      ADD COLUMN IF NOT EXISTS account_number_hash TEXT;
  END IF;
END $$;

-- 4. [P1-03 Fix] Immutable Admin KYC Document Access Audit Log
CREATE TABLE IF NOT EXISTS public.kyc_document_access_logs (
  access_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL,
  store_id UUID REFERENCES public.store_onboarding_profiles(store_id) ON DELETE SET NULL,
  object_path TEXT NOT NULL,
  signed_url_ttl_seconds INTEGER NOT NULL CHECK (signed_url_ttl_seconds <= 900),
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kyc_doc_access_admin ON public.kyc_document_access_logs(admin_user_id);
CREATE INDEX IF NOT EXISTS idx_kyc_doc_access_store ON public.kyc_document_access_logs(store_id);
CREATE INDEX IF NOT EXISTS idx_kyc_doc_access_created ON public.kyc_document_access_logs(created_at DESC);

ALTER TABLE public.kyc_document_access_logs ENABLE ROW LEVEL SECURITY;

-- Revoke direct table manipulation from anon and authenticated; only service_role has access
REVOKE ALL ON public.kyc_document_access_logs FROM anon, authenticated;

DO $$ BEGIN
  DROP POLICY IF EXISTS "Service role has full access to kyc document access logs" ON public.kyc_document_access_logs;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

CREATE POLICY "Service role has full access to kyc document access logs"
  ON public.kyc_document_access_logs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
