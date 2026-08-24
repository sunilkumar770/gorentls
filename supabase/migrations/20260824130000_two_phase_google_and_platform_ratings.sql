-- =============================================================================
-- Migration: Two-Phase Rating System (Google Maps Seed Rating -> GoRentls Platform Transition)
-- Path: supabase/migrations/20260824130000_two_phase_google_and_platform_ratings.sql
-- =============================================================================

-- Ensure Google Maps rating fields exist in owner_kyc_applications
DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'owner_kyc_applications' AND column_name = 'google_business_url') THEN
        ALTER TABLE public.owner_kyc_applications ADD COLUMN google_business_url TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'owner_kyc_applications' AND column_name = 'google_rating') THEN
        ALTER TABLE public.owner_kyc_applications ADD COLUMN google_rating NUMERIC(3,2);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'owner_kyc_applications' AND column_name = 'google_review_count') THEN
        ALTER TABLE public.owner_kyc_applications ADD COLUMN google_review_count INTEGER DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'owner_kyc_applications' AND column_name = 'admin_notes') THEN
        ALTER TABLE public.owner_kyc_applications ADD COLUMN admin_notes TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'owner_kyc_applications' AND column_name = 'verified_by') THEN
        ALTER TABLE public.owner_kyc_applications ADD COLUMN verified_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'owner_kyc_applications' AND column_name = 'verified_at') THEN
        ALTER TABLE public.owner_kyc_applications ADD COLUMN verified_at TIMESTAMPTZ;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'owner_kyc_applications' AND column_name = 'admin_audit_trail') THEN
        ALTER TABLE public.owner_kyc_applications ADD COLUMN admin_audit_trail JSONB DEFAULT '[]'::jsonb;
    END IF;
END $$;

-- Enable RLS & ensure public read for KYC Google ratings where approved
DROP POLICY IF EXISTS "Public can view approved KYC google rating fields" ON public.owner_kyc_applications;
CREATE POLICY "Public can view approved KYC google rating fields"
    ON public.owner_kyc_applications FOR SELECT
    USING (status = 'APPROVED' OR auth.uid() = user_id);
