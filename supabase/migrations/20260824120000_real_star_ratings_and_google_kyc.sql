-- =============================================================================
-- Migration: Real 5-Star Renter Ratings System & Admin Google KYC Cross-Check
-- Path: supabase/migrations/20260824120000_real_star_ratings_and_google_kyc.sql
-- =============================================================================

-- ── 1. Ensure Reviews Table Structure ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    listing_id UUID REFERENCES public.listings(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT,
    moderation_status VARCHAR(30) NOT NULL DEFAULT 'APPROVED' CHECK (moderation_status IN ('APPROVED', 'DISPUTED', 'HIDDEN', 'REJECTED')),
    dispute_reason TEXT,
    disputed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT uq_reviews_booking UNIQUE (booking_id)
);

-- Ensure missing columns exist if table was already created earlier
DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'reviews' AND column_name = 'listing_id') THEN
        ALTER TABLE public.reviews ADD COLUMN listing_id UUID REFERENCES public.listings(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'reviews' AND column_name = 'owner_id') THEN
        ALTER TABLE public.reviews ADD COLUMN owner_id UUID REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'reviews' AND column_name = 'dispute_reason') THEN
        ALTER TABLE public.reviews ADD COLUMN dispute_reason TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'reviews' AND column_name = 'disputed_at') THEN
        ALTER TABLE public.reviews ADD COLUMN disputed_at TIMESTAMPTZ;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'reviews' AND column_name = 'comment') THEN
        ALTER TABLE public.reviews ADD COLUMN comment TEXT;
    END IF;
END $$;

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_reviews_owner_id ON public.reviews(owner_id);
CREATE INDEX IF NOT EXISTS idx_reviews_listing_id ON public.reviews(listing_id);
CREATE INDEX IF NOT EXISTS idx_reviews_booking_id ON public.reviews(booking_id);
CREATE INDEX IF NOT EXISTS idx_reviews_moderation ON public.reviews(moderation_status);

-- ── 2. Add Google Business & Admin Audit Trail to Owner KYC ────────────────────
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

-- ── 3. RLS Policies for Reviews ──────────────────────────────────────────────
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- Everyone can view approved reviews publicly
DROP POLICY IF EXISTS "Public reviews are viewable by everyone" ON public.reviews;
CREATE POLICY "Public reviews are viewable by everyone"
    ON public.reviews FOR SELECT
    USING (moderation_status = 'APPROVED' OR auth.uid() = reviewer_id OR auth.uid() = owner_id);

-- Only renters with completed bookings can insert reviews
DROP POLICY IF EXISTS "Renters with completed bookings can insert reviews" ON public.reviews;
CREATE POLICY "Renters with completed bookings can insert reviews"
    ON public.reviews FOR INSERT
    WITH CHECK (
        auth.uid() = reviewer_id
        AND EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.id = booking_id
              AND b.renter_id = auth.uid()
              AND b.status = 'COMPLETED'
        )
    );

-- Owners can flag / dispute reviews on their listings
DROP POLICY IF EXISTS "Owners can flag dispute reviews" ON public.reviews;
CREATE POLICY "Owners can flag dispute reviews"
    ON public.reviews FOR UPDATE
    USING (auth.uid() = owner_id OR auth.uid() = reviewer_id);
