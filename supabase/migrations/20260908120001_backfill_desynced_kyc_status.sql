-- ==============================================================================
-- Migration: Backfill Desynced KYC Status from Store KYC Applications
-- Version: 20260908120001
-- Description: Corrects any legacy user accounts whose store KYC application was
--              APPROVED but user_profiles.kyc_status remained NOT_SUBMITTED/PENDING.
-- ==============================================================================

UPDATE public.user_profiles up
SET 
  kyc_status = oka.status,
  updated_at = NOW()
FROM public.owner_kyc_applications oka
WHERE oka.user_id = up.user_id
  AND oka.status = 'APPROVED'
  AND up.kyc_status IS DISTINCT FROM 'APPROVED';
