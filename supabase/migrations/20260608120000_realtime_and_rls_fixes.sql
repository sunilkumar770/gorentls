-- =============================================================================
-- UP PATH: ENABLE REALTIME REPLICATION AND REPAIR RLS FOR ANONYMOUS ACCESS
-- =============================================================================

-- 1. Enable Supabase Realtime replication for reviews and trust_scores
ALTER PUBLICATION supabase_realtime ADD TABLE public.reviews, public.trust_scores;

-- 2. Repair Reviews SELECT Policies
DROP POLICY IF EXISTS select_public_reviews ON public.reviews;

-- Anyone (public/guest or authenticated) can select APPROVED reviews
CREATE POLICY select_public_reviews ON public.reviews 
    FOR SELECT USING (moderation_status = 'APPROVED');

-- Booking participants can select their own reviews regardless of moderation status
CREATE POLICY select_participant_reviews ON public.reviews
    FOR SELECT TO authenticated USING (
        auth.uid() = reviewer_id OR auth.uid() = reviewee_id
    );

-- 3. Repair Trust Scores SELECT Policies
DROP POLICY IF EXISTS select_public_trust_scores ON public.trust_scores;

-- Allow public read access to trust scores (essential for guest listing detail & store page views)
CREATE POLICY select_public_trust_scores ON public.trust_scores 
    FOR SELECT USING (TRUE);

-- 4. Create Performance Optimization Index
CREATE INDEX IF NOT EXISTS idx_reviews_reputation_calc ON public.reviews(reviewee_id, moderation_status, rating);
