-- =============================================================================
-- ROLLBACK PATH: REVERT MARKETPLACE FOUNDATION SCHEMA UPDATES
-- =============================================================================

-- 1. Revert reviews moderation status default and constraints
ALTER TABLE public.reviews ALTER COLUMN moderation_status SET DEFAULT 'APPROVED';

DO $$
DECLARE
    r_const_name TEXT;
BEGIN
    SELECT conname INTO r_const_name
    FROM pg_constraint
    WHERE conrelid = 'public.reviews'::regclass AND contype = 'c' AND consrc LIKE '%moderation_status%';
    
    IF r_const_name IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.reviews DROP CONSTRAINT ' || quote_ident(r_const_name);
    END IF;
END $$;

ALTER TABLE public.reviews ADD CONSTRAINT reviews_moderation_status_check CHECK (moderation_status IN ('APPROVED', 'PENDING_REVIEW', 'HIDDEN', 'ARCHIVED'));

DROP POLICY IF EXISTS select_public_reviews ON public.reviews;
CREATE POLICY select_public_reviews ON public.reviews 
    FOR SELECT TO authenticated USING (moderation_status IN ('APPROVED', 'PENDING_REVIEW'));

-- 2. Drop columns from trust_scores
ALTER TABLE public.trust_scores DROP COLUMN IF EXISTS response_rate;
ALTER TABLE public.trust_scores DROP COLUMN IF EXISTS last_booking_date;
ALTER TABLE public.trust_scores DROP COLUMN IF EXISTS verification_level;

-- 3. Drop damage_reports table
DROP TABLE IF EXISTS public.damage_reports CASCADE;

-- 4. Drop dispute_records table
DROP TABLE IF EXISTS public.dispute_records CASCADE;

-- 5. Drop columns from bookings
ALTER TABLE public.bookings DROP COLUMN IF EXISTS starts_at;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS ends_at;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS cancellation_policy_snapshot;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS advance_percent_snapshot;

-- 6. Drop advance_rules table and resolver function
DROP FUNCTION IF EXISTS public.get_advance_percent(VARCHAR, VARCHAR, UUID);
DROP TABLE IF EXISTS public.advance_rules CASCADE;

-- 7. Drop columns from feature_flags
ALTER TABLE public.feature_flags DROP COLUMN IF EXISTS enable_multi_city;
ALTER TABLE public.feature_flags DROP COLUMN IF EXISTS enable_escrow;
ALTER TABLE public.feature_flags DROP COLUMN IF EXISTS enable_payouts;
ALTER TABLE public.feature_flags DROP COLUMN IF EXISTS enable_advanced_tax;
ALTER TABLE public.feature_flags DROP COLUMN IF EXISTS enable_ledger;
ALTER TABLE public.feature_flags DROP COLUMN IF EXISTS enable_insurance;
ALTER TABLE public.feature_flags DROP COLUMN IF EXISTS enable_delivery;
