-- =============================================================================
-- UP PATH: CREATE TRUST ENGINE TABLES, TRIGGERS AND RLS POLICIES
-- =============================================================================

-- 1. Create Reviews Table
CREATE TABLE IF NOT EXISTS public.reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    reviewee_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    review_text TEXT NOT NULL CHECK (char_length(trim(review_text)) >= 10),
    moderation_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (moderation_status IN ('APPROVED', 'PENDING_REVIEW', 'HIDDEN', 'ARCHIVED')),
    moderated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    moderated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT uq_booking_reviewer UNIQUE (booking_id, reviewer_id),
    CONSTRAINT chk_reviewer_differ CHECK (reviewer_id <> reviewee_id)
);

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reviews' AND column_name = 'reviewee_id') THEN
        ALTER TABLE public.reviews ADD COLUMN reviewee_id UUID REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reviews' AND column_name = 'review_text') THEN
        ALTER TABLE public.reviews ADD COLUMN review_text TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reviews' AND column_name = 'moderation_status') THEN
        ALTER TABLE public.reviews ADD COLUMN moderation_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reviews' AND column_name = 'moderated_by') THEN
        ALTER TABLE public.reviews ADD COLUMN moderated_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reviews' AND column_name = 'moderated_at') THEN
        ALTER TABLE public.reviews ADD COLUMN moderated_at TIMESTAMPTZ;
    END IF;
END $$;

-- 2. Create Trust Scores Table
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'trust_scores'
    ) THEN
        DROP VIEW IF EXISTS public.trust_scores CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.trust_scores (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    average_rating NUMERIC(3,2) DEFAULT NULL,
    total_reviews INTEGER NOT NULL DEFAULT 0,
    completion_rate NUMERIC(5,2) DEFAULT NULL,
    cancellation_rate NUMERIC(5,2) DEFAULT NULL,
    dispute_rate NUMERIC(5,2) DEFAULT NULL,
    reputation_score NUMERIC(5,2) DEFAULT NULL,
    updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Create Cancellation Logs Table
CREATE TABLE IF NOT EXISTS public.cancellation_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    cancelled_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    reason TEXT,
    penalty_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Create Trust Audit Logs Table
CREATE TABLE IF NOT EXISTS public.trust_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type VARCHAR(50) NOT NULL,
    entity_id UUID NOT NULL,
    action VARCHAR(100) NOT NULL,
    old_value JSONB,
    new_value JSONB,
    changed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. Create Performance and Security RLS Indexes
CREATE INDEX IF NOT EXISTS idx_reviews_booking_id ON public.reviews(booking_id);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewer_id ON public.reviews(reviewer_id);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee_id ON public.reviews(reviewee_id);
CREATE INDEX IF NOT EXISTS idx_reviews_moderation_status ON public.reviews(moderation_status);
CREATE INDEX IF NOT EXISTS idx_cancellation_logs_booking_id ON public.cancellation_logs(booking_id);
CREATE INDEX IF NOT EXISTS idx_cancellation_logs_cancelled_by ON public.cancellation_logs(cancelled_by);

-- 6. Recalculation Engine Function
CREATE OR REPLACE FUNCTION public.recalculate_user_trust_score(p_user_id UUID)
RETURNS VOID AS $$
DECLARE
    v_avg_rating NUMERIC(3,2);
    v_total_reviews INTEGER;
    v_total_bookings INTEGER;
    v_completed_bookings INTEGER;
    v_cancelled_bookings INTEGER;
    v_disputed_bookings INTEGER;
    v_completion_rate NUMERIC(5,2);
    v_cancellation_rate NUMERIC(5,2);
    v_dispute_rate NUMERIC(5,2);
    v_kyc_approved BOOLEAN;
    v_reputation_score NUMERIC(5,2);
BEGIN
    -- Get review metrics (only approved reviews)
    SELECT AVG(rating), COUNT(*)
    INTO v_avg_rating, v_total_reviews
    FROM public.reviews
    WHERE reviewee_id = p_user_id AND moderation_status = 'APPROVED';

    -- Get bookings metrics (related to user as renter or owner)
    SELECT 
        COUNT(*),
        COUNT(*) FILTER (WHERE b.booking_status = 'COMPLETED'),
        COUNT(*) FILTER (WHERE b.booking_status = 'CANCELLED'),
        COUNT(*) FILTER (WHERE b.booking_status = 'DISPUTED')
    INTO 
        v_total_bookings,
        v_completed_bookings,
        v_cancelled_bookings,
        v_disputed_bookings
    FROM public.bookings b
    JOIN public.listings l ON b.listing_id = l.id
    WHERE b.renter_id = p_user_id OR l.owner_id = p_user_id;

    -- Require at least 3 bookings to calculate public reputation metrics (avoid fake defaults for new users)
    IF v_total_bookings >= 3 THEN
        v_completion_rate := (v_completed_bookings::NUMERIC / v_total_bookings) * 100;
        v_cancellation_rate := (v_cancelled_bookings::NUMERIC / v_total_bookings) * 100;
        v_dispute_rate := (v_disputed_bookings::NUMERIC / v_total_bookings) * 100;
        
        -- Check KYC status
        SELECT (kyc_status = 'APPROVED')
        INTO v_kyc_approved
        FROM public.user_profiles
        WHERE user_id = p_user_id;

        v_kyc_approved := COALESCE(v_kyc_approved, FALSE);

        -- Reputation Score formula
        v_reputation_score := (COALESCE(v_avg_rating, 5.0) / 5.0) * 50 
                              + (v_completion_rate / 100.0) * 30 
                              - (v_cancellation_rate / 100.0) * 15 
                              - (v_dispute_rate / 100.0) * 15;

        -- Apply KYC Bonus
        IF v_kyc_approved THEN
            v_reputation_score := v_reputation_score + 10;
        END IF;

        -- Clamp Reputation Score
        IF v_reputation_score > 100 THEN
            v_reputation_score := 100.00;
        ELSIF v_reputation_score < 0 THEN
            v_reputation_score := 0.00;
        END IF;
    ELSE
        -- Insufficient data outputs NULL
        v_completion_rate := NULL;
        v_cancellation_rate := NULL;
        v_dispute_rate := NULL;
        v_reputation_score := NULL;
    END IF;

    -- Upsert trust score
    INSERT INTO public.trust_scores (
        user_id, average_rating, total_reviews, completion_rate, 
        cancellation_rate, dispute_rate, reputation_score, updated_at
    )
    VALUES (
        p_user_id, v_avg_rating, v_total_reviews, v_completion_rate, 
        v_cancellation_rate, v_dispute_rate, v_reputation_score, NOW()
    )
    ON CONFLICT (user_id) DO UPDATE
    SET 
        average_rating = EXCLUDED.average_rating,
        total_reviews = EXCLUDED.total_reviews,
        completion_rate = EXCLUDED.completion_rate,
        cancellation_rate = EXCLUDED.cancellation_rate,
        dispute_rate = EXCLUDED.dispute_rate,
        reputation_score = EXCLUDED.reputation_score,
        updated_at = EXCLUDED.updated_at;
END;
$$ LANGUAGE plpgsql;

-- 7. Review Booking-Linked Eligibility Check Trigger
CREATE OR REPLACE FUNCTION public.validate_review_eligibility()
RETURNS TRIGGER AS $$
DECLARE
    v_booking RECORD;
BEGIN
    -- Fetch booking
    SELECT b.booking_status, b.renter_id, l.owner_id
    INTO v_booking
    FROM public.bookings b
    JOIN public.listings l ON b.listing_id = l.id
    WHERE b.id = NEW.booking_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Booking % not found.', NEW.booking_id;
    END IF;

    -- Enforce booking is completed
    IF v_booking.booking_status <> 'COMPLETED' THEN
        RAISE EXCEPTION 'Only completed bookings can be reviewed. Booking status is %.', v_booking.booking_status;
    END IF;

    -- Enforce reviewer is a participant of this booking
    IF NEW.reviewer_id <> v_booking.renter_id AND NEW.reviewer_id <> v_booking.owner_id THEN
        RAISE EXCEPTION 'Reviewer % must be either the renter or the owner of this booking.', NEW.reviewer_id;
    END IF;

    -- Enforce reviewee is the opposite party
    IF NEW.reviewer_id = v_booking.renter_id THEN
        IF NEW.reviewee_id <> v_booking.owner_id THEN
            RAISE EXCEPTION 'Reviewee % must be the owner (%) for this review.', NEW.reviewee_id, v_booking.owner_id;
        END IF;
    ELSE
        IF NEW.reviewee_id <> v_booking.renter_id THEN
            RAISE EXCEPTION 'Reviewee % must be the renter (%) for this review.', NEW.reviewee_id, v_booking.renter_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_review_eligibility
BEFORE INSERT ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.validate_review_eligibility();

-- 8. Listing Rating Sync Engine
CREATE OR REPLACE FUNCTION public.recalculate_listing_ratings(p_booking_id UUID)
RETURNS VOID AS $$
DECLARE
    v_listing_id UUID;
    v_rating_count INTEGER;
    v_total_ratings NUMERIC(10,2);
BEGIN
    SELECT listing_id INTO v_listing_id FROM public.bookings WHERE id = p_booking_id;

    IF v_listing_id IS NOT NULL THEN
        -- Calculate counts for reviews on this listing submitted by renters
        SELECT COUNT(*), COALESCE(SUM(r.rating), 0)
        INTO v_rating_count, v_total_ratings
        FROM public.reviews r
        JOIN public.bookings b ON r.booking_id = b.id
        WHERE b.listing_id = v_listing_id 
          AND r.reviewer_id = b.renter_id 
          AND r.moderation_status = 'APPROVED';

        -- Update listing columns
        UPDATE public.listings
        SET 
            rating_count = v_rating_count,
            total_ratings = v_total_ratings
        WHERE id = v_listing_id;
    END IF;
END;
$$ LANGUAGE plpgsql;

-- 9. Trust Score & Listings Rating Recalculator Triggers
CREATE OR REPLACE FUNCTION public.trg_on_review_change()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        PERFORM public.recalculate_user_trust_score(NEW.reviewee_id);
        IF TG_OP = 'UPDATE' AND OLD.reviewee_id <> NEW.reviewee_id THEN
            PERFORM public.recalculate_user_trust_score(OLD.reviewee_id);
        END IF;
        PERFORM public.recalculate_listing_ratings(NEW.booking_id);
    ELSIF TG_OP = 'DELETE' THEN
        PERFORM public.recalculate_user_trust_score(OLD.reviewee_id);
        PERFORM public.recalculate_listing_ratings(OLD.booking_id);
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_review_change
AFTER INSERT OR UPDATE OR DELETE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.trg_on_review_change();

CREATE OR REPLACE FUNCTION public.trg_on_booking_change()
RETURNS TRIGGER AS $$
DECLARE
    v_owner_id UUID;
    v_old_owner_id UUID;
BEGIN
    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = NEW.listing_id;
        PERFORM public.recalculate_user_trust_score(NEW.renter_id);
        IF v_owner_id IS NOT NULL THEN
            PERFORM public.recalculate_user_trust_score(v_owner_id);
        END IF;

        IF TG_OP = 'UPDATE' THEN
            IF OLD.renter_id <> NEW.renter_id THEN
                PERFORM public.recalculate_user_trust_score(OLD.renter_id);
            END IF;
            SELECT owner_id INTO v_old_owner_id FROM public.listings WHERE id = OLD.listing_id;
            IF v_old_owner_id IS NOT NULL AND v_old_owner_id <> v_owner_id THEN
                PERFORM public.recalculate_user_trust_score(v_old_owner_id);
            END IF;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        SELECT owner_id INTO v_old_owner_id FROM public.listings WHERE id = OLD.listing_id;
        PERFORM public.recalculate_user_trust_score(OLD.renter_id);
        IF v_old_owner_id IS NOT NULL THEN
            PERFORM public.recalculate_user_trust_score(v_old_owner_id);
        END IF;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_booking_change
AFTER INSERT OR UPDATE OR DELETE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.trg_on_booking_change();

CREATE OR REPLACE FUNCTION public.trg_on_user_profile_change()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        IF TG_OP = 'INSERT' OR OLD.kyc_status <> NEW.kyc_status THEN
            PERFORM public.recalculate_user_trust_score(NEW.user_id);
        END IF;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_profile_change
AFTER INSERT OR UPDATE ON public.user_profiles
FOR EACH ROW EXECUTE FUNCTION public.trg_on_user_profile_change();

-- 10. Trust Audit Logs Triggers
CREATE OR REPLACE FUNCTION public.trg_audit_reviews()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.trust_audit_logs (entity_type, entity_id, action, old_value, new_value, changed_by)
        VALUES ('REVIEW', NEW.id, 'CREATE', NULL, jsonb_build_object('rating', NEW.rating, 'reviewer_id', NEW.reviewer_id, 'reviewee_id', NEW.reviewee_id), NEW.reviewer_id);
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO public.trust_audit_logs (entity_type, entity_id, action, old_value, new_value, changed_by)
        VALUES ('REVIEW', NEW.id, 'UPDATE', jsonb_build_object('moderation_status', OLD.moderation_status, 'is_flagged', OLD.moderation_status = 'PENDING_REVIEW'), jsonb_build_object('moderation_status', NEW.moderation_status, 'is_flagged', NEW.moderation_status = 'PENDING_REVIEW'), NEW.moderated_by);
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO public.trust_audit_logs (entity_type, entity_id, action, old_value, new_value, changed_by)
        VALUES ('REVIEW', OLD.id, 'DELETE', jsonb_build_object('reviewer_id', OLD.reviewer_id, 'reviewee_id', OLD.reviewee_id), NULL, NULL);
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_reviews_change
AFTER INSERT OR UPDATE OR DELETE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.trg_audit_reviews();

CREATE OR REPLACE FUNCTION public.trg_audit_trust_scores()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.trust_audit_logs (entity_type, entity_id, action, old_value, new_value, changed_by)
        VALUES ('TRUST_SCORE', NEW.user_id, 'CREATE', NULL, to_jsonb(NEW), NULL);
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.reputation_score IS DISTINCT FROM NEW.reputation_score OR OLD.average_rating IS DISTINCT FROM NEW.average_rating THEN
            INSERT INTO public.trust_audit_logs (entity_type, entity_id, action, old_value, new_value, changed_by)
            VALUES ('TRUST_SCORE', NEW.user_id, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), NULL);
        END IF;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_trust_scores_change
AFTER INSERT OR UPDATE ON public.trust_scores
FOR EACH ROW EXECUTE FUNCTION public.trg_audit_trust_scores();

CREATE OR REPLACE FUNCTION public.trg_audit_cancellations()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.trust_audit_logs (entity_type, entity_id, action, old_value, new_value, changed_by)
        VALUES ('CANCELLATION', NEW.id, 'CREATE', NULL, to_jsonb(NEW), NEW.cancelled_by);
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_cancellations_change
AFTER INSERT ON public.cancellation_logs
FOR EACH ROW EXECUTE FUNCTION public.trg_audit_cancellations();

-- 11. Row Level Security Policies Configuration
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trust_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cancellation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trust_audit_logs ENABLE ROW LEVEL SECURITY;

-- Reviews policies
CREATE POLICY select_public_reviews ON public.reviews 
    FOR SELECT TO authenticated USING (moderation_status IN ('APPROVED', 'PENDING_REVIEW'));

CREATE POLICY insert_own_reviews ON public.reviews 
    FOR INSERT TO authenticated WITH CHECK (auth.uid() = reviewer_id);

CREATE POLICY admin_moderate_reviews ON public.reviews 
    FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()));

CREATE POLICY admin_delete_reviews ON public.reviews 
    FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()));

-- Trust Scores policies
CREATE POLICY select_public_trust_scores ON public.trust_scores 
    FOR SELECT TO authenticated USING (TRUE);

-- Cancellation Logs policies
CREATE POLICY select_own_cancellations ON public.cancellation_logs 
    FOR SELECT TO authenticated USING (
        EXISTS (
            SELECT 1 FROM public.bookings b 
            WHERE b.id = booking_id 
              AND (b.renter_id = auth.uid() 
                   OR EXISTS (SELECT 1 FROM public.listings l WHERE l.id = b.listing_id AND l.owner_id = auth.uid()))
        )
        OR EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
    );

-- Trust Audit Logs policies
CREATE POLICY select_admin_audit_logs ON public.trust_audit_logs 
    FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()));
