-- ============================================================================
-- GoRentls — Store Owner Onboarding Real-Data Collection Schema & Private Storage RLS
-- File: supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql
-- Purpose: Enables safe, DPDP-compliant real store owner onboarding (Phase 1 Supply
-- Acquisition) while keeping Gate 4 (payment_status = 'PAYMENT_DISABLED') locked.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Store Onboarding Profiles Table (4 Independent Gates Enforced)
CREATE TABLE IF NOT EXISTS public.store_onboarding_profiles (
  store_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL,
  store_slug TEXT UNIQUE NOT NULL,
  store_display_name TEXT NOT NULL CHECK (char_length(trim(store_display_name)) >= 3),
  legal_entity_name TEXT NOT NULL CHECK (char_length(trim(legal_entity_name)) >= 3),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('INDIVIDUAL', 'HUF', 'PARTNERSHIP', 'LLP', 'COMPANY')),
  tax_status TEXT NOT NULL CHECK (
    tax_status IN (
      'GST_UNREGISTERED_DECLARED',
      'GST_UNREGISTERED_VERIFIED',
      'GST_REGULAR_ACTIVE',
      'GST_COMPOSITION_ACTIVE',
      'GST_REGISTRATION_PENDING',
      'GST_SUSPENDED',
      'GST_CANCELLED',
      'GST_REVIEW_REQUIRED'
    )
  ),
  pan_number TEXT NOT NULL CHECK (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$'),
  gstin TEXT CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  state_code TEXT NOT NULL CHECK (state_code ~ '^[0-9]{2}$'),
  city TEXT NOT NULL DEFAULT 'Hyderabad',
  pincode TEXT NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  inventory_category TEXT NOT NULL CHECK (
    inventory_category IN ('GENERAL_GEAR_ONLY', 'COMMERCIAL_VEHICLES', 'BOTH')
  ),
  operator_licence_number TEXT,
  operator_licence_expiry TIMESTAMPTZ,
  bank_account_holder_name TEXT NOT NULL,
  bank_account_number_masked TEXT NOT NULL, -- Store last 4 digits in plain column; full account encrypted/vaulted
  bank_ifsc_code TEXT NOT NULL CHECK (bank_ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  onboarding_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    onboarding_status IN ('DRAFT', 'KYC_SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED')
  ),
  payment_status TEXT NOT NULL DEFAULT 'PAYMENT_DISABLED' CHECK (
    payment_status IN ('PAYMENT_DISABLED', 'PILOT_ENABLED', 'PAYMENT_ENABLED')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_gstin_matches_pan_and_state CHECK (
    tax_status NOT IN ('GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE') OR
    (gstin IS NOT NULL AND substring(gstin from 1 for 2) = state_code AND substring(gstin from 3 for 10) = pan_number)
  )
);

CREATE INDEX IF NOT EXISTS idx_store_onboarding_owner_id ON public.store_onboarding_profiles(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_store_onboarding_status ON public.store_onboarding_profiles(onboarding_status);
CREATE INDEX IF NOT EXISTS idx_store_onboarding_payment_status ON public.store_onboarding_profiles(payment_status);

-- Enable RLS on Store Onboarding Profiles
ALTER TABLE public.store_onboarding_profiles ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  DROP POLICY IF EXISTS "Owners can view own store onboarding profile" ON public.store_onboarding_profiles;
  DROP POLICY IF EXISTS "Owners can insert own store onboarding profile with locked payments" ON public.store_onboarding_profiles;
  DROP POLICY IF EXISTS "Owners can update own draft store onboarding profile" ON public.store_onboarding_profiles;
  DROP POLICY IF EXISTS "Service role has full access to store onboarding profiles" ON public.store_onboarding_profiles;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

CREATE POLICY "Owners can view own store onboarding profile"
  ON public.store_onboarding_profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = owner_user_id);

CREATE POLICY "Owners can insert own store onboarding profile with locked payments"
  ON public.store_onboarding_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = owner_user_id AND
    payment_status = 'PAYMENT_DISABLED' AND
    onboarding_status IN ('DRAFT', 'KYC_SUBMITTED')
  );

CREATE POLICY "Owners can update own draft store onboarding profile"
  ON public.store_onboarding_profiles
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = owner_user_id AND
    onboarding_status IN ('DRAFT', 'CHANGES_REQUESTED')
  )
  WITH CHECK (
    auth.uid() = owner_user_id AND
    payment_status = 'PAYMENT_DISABLED'
  );

CREATE POLICY "Service role has full access to store onboarding profiles"
  ON public.store_onboarding_profiles
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 2. Owner Consent Audit Logs (DPDP Act 2023 D1-D8 Compliance)
CREATE TABLE IF NOT EXISTS public.owner_consent_logs (
  consent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID REFERENCES public.store_onboarding_profiles(store_id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL,
  consent_version TEXT NOT NULL DEFAULT 'v1.0-2026-10-22',
  d1_business_identity BOOLEAN NOT NULL DEFAULT false,
  d2_gst_unregistered BOOLEAN NOT NULL DEFAULT false,
  d3_gst_registered BOOLEAN NOT NULL DEFAULT false,
  d4_commercial_vehicle_compliance BOOLEAN NOT NULL DEFAULT false,
  d5_payment_and_tds_authorisation BOOLEAN NOT NULL DEFAULT false,
  d6_marketplace_intermediary_role BOOLEAN NOT NULL DEFAULT false,
  d7_refund_and_damage_rules BOOLEAN NOT NULL DEFAULT false,
  d8_dpdp_privacy_notice_unbundled BOOLEAN NOT NULL DEFAULT false,
  consent_sha256_hash TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_owner_consent_logs_owner ON public.owner_consent_logs(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_owner_consent_logs_store ON public.owner_consent_logs(store_id);

ALTER TABLE public.owner_consent_logs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  DROP POLICY IF EXISTS "Owners can view own consent logs" ON public.owner_consent_logs;
  DROP POLICY IF EXISTS "Owners can append consent logs" ON public.owner_consent_logs;
  DROP POLICY IF EXISTS "Service role has full access to consent logs" ON public.owner_consent_logs;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

CREATE POLICY "Owners can view own consent logs"
  ON public.owner_consent_logs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = owner_user_id);

CREATE POLICY "Owners can append consent logs"
  ON public.owner_consent_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = owner_user_id);

CREATE POLICY "Service role has full access to consent logs"
  ON public.owner_consent_logs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 3. Private Storage Bucket for KYC Documents (DPDP Act 2023 Compliant)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'kyc-documents-private',
  'kyc-documents-private',
  FALSE,
  5242880, -- 5 MB limit
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

-- Storage bucket access policies
DO $$ BEGIN
  DROP POLICY IF EXISTS "Owners can upload own KYC documents" ON storage.objects;
  DROP POLICY IF EXISTS "Owners can view own KYC documents" ON storage.objects;
  DROP POLICY IF EXISTS "Service role has full access to KYC storage" ON storage.objects;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

CREATE POLICY "Owners can upload own KYC documents"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'kyc-documents-private' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Owners can view own KYC documents"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'kyc-documents-private' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Service role has full access to KYC storage"
  ON storage.objects
  FOR ALL
  TO service_role
  USING (bucket_id = 'kyc-documents-private')
  WITH CHECK (bucket_id = 'kyc-documents-private');
