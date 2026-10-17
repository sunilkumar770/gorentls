-- Database Migration: Add Reviews and Trust Scores view
-- Path: supabase/migrations/20260603120000_add_reviews_and_trust_scores.sql

-- ── 1. Create Reviews Table ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.reviews (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id  UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
    reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    booking_id  UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
    rating      INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment     TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_reviewer_listing UNIQUE (reviewer_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_reviews_listing ON public.reviews(listing_id);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewer ON public.reviews(reviewer_id);

-- Enable RLS
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- ── 2. RLS Policies ─────────────────────────────────────────────────────────
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Reviews are viewable by everyone' AND tablename = 'reviews'
    ) THEN
        CREATE POLICY "Reviews are viewable by everyone" 
        ON public.reviews FOR SELECT 
        USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Renters can create reviews' AND tablename = 'reviews'
    ) THEN
        CREATE POLICY "Renters can create reviews"
        ON public.reviews FOR INSERT
        TO authenticated
        WITH CHECK (auth.uid() = reviewer_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Renters can update their own reviews' AND tablename = 'reviews'
    ) THEN
        CREATE POLICY "Renters can update their own reviews"
        ON public.reviews FOR UPDATE
        TO authenticated
        USING (auth.uid() = reviewer_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Renters can delete their own reviews' AND tablename = 'reviews'
    ) THEN
        CREATE POLICY "Renters can delete their own reviews"
        ON public.reviews FOR DELETE
        TO authenticated
        USING (auth.uid() = reviewer_id);
    END IF;
END $$;

-- ── 3. Triggers for Syncing Listings Ratings ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.sync_listing_ratings()
RETURNS TRIGGER AS $$
DECLARE
    v_total_ratings NUMERIC(12,2);
    v_rating_count INTEGER;
    v_target_listing_id UUID;
BEGIN
    IF (TG_OP = 'INSERT') THEN
        v_target_listing_id := NEW.listing_id;
    ELSIF (TG_OP = 'UPDATE') THEN
        v_target_listing_id := NEW.listing_id;
    ELSIF (TG_OP = 'DELETE') THEN
        v_target_listing_id := OLD.listing_id;
    END IF;

    -- Aggregate reviews
    SELECT COALESCE(SUM(rating), 0), COUNT(id)
    INTO v_total_ratings, v_rating_count
    FROM public.reviews
    WHERE listing_id = v_target_listing_id;

    -- Update listing
    UPDATE public.listings
    SET total_ratings = v_total_ratings,
        rating_count = v_rating_count
    WHERE id = v_target_listing_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER trg_sync_listing_ratings
AFTER INSERT OR UPDATE OR DELETE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.sync_listing_ratings();

-- ── 4. Dynamic Trust Scores View ─────────────────────────────────────────────
CREATE OR REPLACE VIEW public.trust_scores AS
WITH owner_ratings AS (
  SELECT 
    l.owner_id,
    AVG(r.rating) as rating_avg,
    COUNT(r.id) as review_count
  FROM public.listings l
  JOIN public.reviews r ON r.listing_id = l.id
  GROUP BY l.owner_id
),
owner_bookings AS (
  SELECT 
    l.owner_id,
    COUNT(b.id) as total_bookings,
    COUNT(CASE WHEN b.status IN ('COMPLETED', 'CONFIRMED', 'RETURNED') OR b.returned_at IS NOT NULL THEN 1 END) as completed_bookings,
    COUNT(CASE WHEN b.status = 'CANCELLED' THEN 1 END) as cancelled_bookings
  FROM public.listings l
  JOIN public.bookings b ON b.listing_id = l.id
  GROUP BY l.owner_id
)
SELECT 
  u.id as user_id,
  COALESCE(
    GREATEST(50, LEAST(100, 
      80 
      + (CASE WHEN up.kyc_status = 'APPROVED' THEN 10 ELSE 0 END)
      + COALESCE(ob.completed_bookings * 2, 0)
      - COALESCE(ob.cancelled_bookings * 5, 0)
      + COALESCE((or_sub.rating_avg - 4.0) * 10, 0)
    )), 85
  ) as overall_score,
  (CASE WHEN up.kyc_status = 'APPROVED' THEN 10 ELSE 0 END) as kyc_bonus,
  COALESCE(
    CASE WHEN (COALESCE(ob.completed_bookings, 0) + COALESCE(ob.cancelled_bookings, 0)) > 0 
         THEN ROUND((ob.completed_bookings::float / (ob.completed_bookings + ob.cancelled_bookings)::float * 100)::numeric, 0)
         ELSE 100 
    END, 100
  ) as completion_rate,
  100::numeric as on_time_rate,
  COALESCE(ROUND(or_sub.rating_avg::numeric, 1), 0.0) as rating_avg,
  COALESCE(or_sub.review_count::integer, 0) as review_count
FROM public.users u
LEFT JOIN public.user_profiles up ON up.user_id = u.id
LEFT JOIN owner_ratings or_sub ON or_sub.owner_id = u.id
LEFT JOIN owner_bookings ob ON ob.owner_id = u.id;

-- ── 5. Add Seed Reviews ──────────────────────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.listings WHERE id = '94476989-248b-4f84-8f5c-a00fad94215c') 
       AND EXISTS (SELECT 1 FROM public.users WHERE id IN ('b2879eea-6177-45b5-8275-e72566133fc9', '8d06d6b9-449f-42b6-b157-d201debe8792')) THEN
        DELETE FROM public.reviews WHERE reviewer_id IN (
            'b2879eea-6177-45b5-8275-e72566133fc9', 
            '8d06d6b9-449f-42b6-b157-d201debe8792'
        );

        INSERT INTO public.reviews (listing_id, reviewer_id, booking_id, rating, comment, created_at)
        VALUES 
        (
            '94476989-248b-4f84-8f5c-a00fad94215c', -- DSLR Camera Kit
            '8d06d6b9-449f-42b6-b157-d201debe8792', -- Hanuman
            NULL, -- Booking id
            5,
            'Incredible camera! Very clean lens, prompt handover. Highly recommend Sunil as an owner in Hyderabad.',
            NOW() - INTERVAL '5 days'
        ),
        (
            '7dae20ab-0425-4ef2-aab6-4113926681f0', -- Mountain Bike
            'b2879eea-6177-45b5-8275-e72566133fc9', -- Harikrishna
            NULL,
            4,
            'Great bike, gears shifted smoothly. Very responsive owner. Will rent again.',
            NOW() - INTERVAL '12 days'
        ),
        (
            '94476989-248b-4f84-8f5c-a00fad94215c', -- DSLR Camera Kit
            'b2879eea-6177-45b5-8275-e72566133fc9', -- Harikrishna
            NULL,
            5,
            'Sunil was extremely helpful. Gave a quick tutorial on the camera before handover. Gear worked flawlessly.',
            NOW() - INTERVAL '2 days'
        );
    END IF;
END $$;

