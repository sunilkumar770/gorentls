-- =============================================================================
-- UP PATH: MARKETPLACE FOUNDATION SCHEMA UPDATES
-- =============================================================================

-- 1. Modify public.reviews to set moderation_status default to 'PENDING_REVIEW'
ALTER TABLE public.reviews ALTER COLUMN moderation_status SET DEFAULT 'PENDING_REVIEW';

-- Drop the old check constraint dynamically (auto-generated name check) using pg_get_constraintdef for PG17 compatibility
DO $$
DECLARE
    r_const_name TEXT;
BEGIN
    SELECT conname INTO r_const_name
    FROM pg_constraint
    WHERE conrelid = 'public.reviews'::regclass 
      AND contype = 'c' 
      AND pg_get_constraintdef(oid) LIKE '%moderation_status%';
    
    IF r_const_name IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.reviews DROP CONSTRAINT ' || quote_ident(r_const_name);
    END IF;
END $$;

-- Apply updated check constraint supporting REJECTED and FLAGGED status
ALTER TABLE public.reviews ADD CONSTRAINT reviews_moderation_status_check CHECK (moderation_status IN ('APPROVED', 'PENDING_REVIEW', 'REJECTED', 'FLAGGED'));

-- Update review select RLS policy: only APPROVED reviews are public
DROP POLICY IF EXISTS select_public_reviews ON public.reviews;
CREATE POLICY select_public_reviews ON public.reviews 
    FOR SELECT TO authenticated USING (moderation_status = 'APPROVED');

-- 2. Extend public.trust_scores for Reputation Metrics
ALTER TABLE public.trust_scores ADD COLUMN IF NOT EXISTS response_rate NUMERIC(5,2) DEFAULT NULL;
ALTER TABLE public.trust_scores ADD COLUMN IF NOT EXISTS last_booking_date TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.trust_scores ADD COLUMN IF NOT EXISTS verification_level VARCHAR(50) DEFAULT 'LEVEL_1';

-- 3. Create Damage Reports Table
CREATE TABLE IF NOT EXISTS public.damage_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
    reported_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    estimated_loss NUMERIC(12,2),
    evidence_urls TEXT[] NOT NULL DEFAULT '{}',
    admin_notes TEXT,
    resolution_notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.damage_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY select_damage_reports ON public.damage_reports
    FOR SELECT TO authenticated USING (
        auth.uid() = reported_by 
        OR EXISTS (
            SELECT 1 FROM public.bookings b 
            JOIN public.listings l ON b.listing_id = l.id
            WHERE b.id = booking_id AND (b.renter_id = auth.uid() OR l.owner_id = auth.uid())
        )
        OR EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
    );

CREATE POLICY insert_damage_reports ON public.damage_reports
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() = reported_by 
        AND EXISTS (
            SELECT 1 FROM public.bookings b 
            JOIN public.listings l ON b.listing_id = l.id
            WHERE b.id = booking_id AND (b.renter_id = auth.uid() OR l.owner_id = auth.uid())
        )
    );

-- 4. Create Dispute Records Table
CREATE TABLE IF NOT EXISTS public.dispute_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
    opened_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED')),
    reason_code VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    evidence_urls TEXT[] NOT NULL DEFAULT '{}',
    admin_notes TEXT,
    resolution_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.dispute_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY select_dispute_records ON public.dispute_records
    FOR SELECT TO authenticated USING (
        auth.uid() = opened_by 
        OR EXISTS (
            SELECT 1 FROM public.bookings b 
            JOIN public.listings l ON b.listing_id = l.id
            WHERE b.id = booking_id AND (b.renter_id = auth.uid() OR l.owner_id = auth.uid())
        )
        OR EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
    );

CREATE POLICY insert_dispute_records ON public.dispute_records
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() = opened_by 
        AND EXISTS (
            SELECT 1 FROM public.bookings b 
            JOIN public.listings l ON b.listing_id = l.id
            WHERE b.id = booking_id AND (b.renter_id = auth.uid() OR l.owner_id = auth.uid())
        )
    );

-- 5. Extend public.bookings table
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS cancellation_policy_snapshot TEXT DEFAULT NULL;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS advance_percent_snapshot NUMERIC(5,2) DEFAULT NULL;

-- 6. Create Advance Rules Table
CREATE TABLE IF NOT EXISTS public.advance_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_name VARCHAR(100),
    city_name VARCHAR(100),
    owner_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
    advance_percent NUMERIC(5,2) NOT NULL CHECK (advance_percent >= 0 AND advance_percent <= 100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_advance_rule UNIQUE (category_name, city_name, owner_id)
);

ALTER TABLE public.advance_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY select_public_advance_rules ON public.advance_rules
    FOR SELECT TO authenticated USING (TRUE);

-- Seed default Category Advance Rules
INSERT INTO public.advance_rules (category_name, advance_percent)
VALUES 
    ('Bike', 20.00),
    ('Camera', 30.00),
    ('Event Equipment', 50.00)
ON CONFLICT (category_name, city_name, owner_id) DO UPDATE 
SET advance_percent = EXCLUDED.advance_percent;

-- Create dynamic resolve function
CREATE OR REPLACE FUNCTION public.get_advance_percent(
    p_category_name VARCHAR,
    p_city_name VARCHAR,
    p_owner_id UUID
)
RETURNS NUMERIC AS $$
DECLARE
    v_percent NUMERIC;
BEGIN
    -- 1. Owner Override
    IF p_owner_id IS NOT NULL THEN
        SELECT advance_percent INTO v_percent
        FROM public.advance_rules
        WHERE is_active = TRUE AND owner_id = p_owner_id
        LIMIT 1;
        
        IF v_percent IS NOT NULL THEN
            RETURN v_percent;
        END IF;
    END IF;

    -- 2. City Override
    IF p_city_name IS NOT NULL THEN
        SELECT advance_percent INTO v_percent
        FROM public.advance_rules
        WHERE is_active = TRUE AND city_name = p_city_name AND owner_id IS NULL
        LIMIT 1;
        
        IF v_percent IS NOT NULL THEN
            RETURN v_percent;
        END IF;
    END IF;

    -- 3. Category Default
    IF p_category_name IS NOT NULL THEN
        SELECT advance_percent INTO v_percent
        FROM public.advance_rules
        WHERE is_active = TRUE AND category_name = p_category_name AND city_name IS NULL AND owner_id IS NULL
        LIMIT 1;
        
        IF v_percent IS NOT NULL THEN
            RETURN v_percent;
        END IF;
    END IF;

    -- Default fallback (20%)
    RETURN 20.00;
END;
$$ LANGUAGE plpgsql STABLE SET search_path = public;

-- 7. Add Dormant Feature Flags to feature_flags table
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS enable_multi_city BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS enable_escrow BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS enable_payouts BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS enable_advanced_tax BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS enable_ledger BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS enable_insurance BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS enable_delivery BOOLEAN NOT NULL DEFAULT FALSE;
