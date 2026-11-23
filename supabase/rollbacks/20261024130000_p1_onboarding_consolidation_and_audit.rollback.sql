-- ============================================================================
-- GoRentls — Rollback Script for 20261024130000_p1_onboarding_consolidation_and_audit.sql
-- File: supabase/rollbacks/20261024130000_p1_onboarding_consolidation_and_audit.rollback.sql
-- ============================================================================

-- 1. Drop audit table
DROP TABLE IF EXISTS public.kyc_document_access_logs CASCADE;

-- 2. Drop constraints added on store_onboarding_profiles
ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_pan_plaintext_or_ciphertext;

-- 3. Restore previous GSTIN constraint
ALTER TABLE public.store_onboarding_profiles DROP CONSTRAINT IF EXISTS chk_gstin_matches_pan_and_state;
ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT chk_gstin_matches_pan_and_state CHECK (
  tax_status NOT IN ('GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE') OR
  (
    gstin IS NOT NULL 
    AND substring(gstin from 1 for 2) = state_code 
    AND (pan_last4 IS NULL OR substring(gstin from 9 for 4) = pan_last4)
  )
);
