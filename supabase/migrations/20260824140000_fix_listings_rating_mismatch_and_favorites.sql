-- =============================================================================
-- Migration: Fix Listings Rating Mismatch & Auto-Sync Review Trigger
-- Path: supabase/migrations/20260824140000_fix_listings_rating_mismatch_and_favorites.sql
-- =============================================================================

-- 1. Sync static listings.rating_count & total_ratings with real approved reviews count
UPDATE public.listings l
SET rating_count = COALESCE(r.cnt, 0),
    total_ratings = COALESCE(r.sum_rating, 0)
FROM (
  SELECT listing_id, COUNT(*) as cnt, SUM(rating) as sum_rating
  FROM public.reviews
  WHERE moderation_status = 'APPROVED'
  GROUP BY listing_id
) r
WHERE l.id = r.listing_id;

-- Zero out any listings without approved reviews
UPDATE public.listings
SET rating_count = 0, total_ratings = 0
WHERE id NOT IN (
  SELECT DISTINCT listing_id 
  FROM public.reviews 
  WHERE moderation_status = 'APPROVED' AND listing_id IS NOT NULL
);

-- 2. Create Trigger Function to Auto-Sync Review Stats on Insert/Update/Delete
CREATE OR REPLACE FUNCTION public.sync_listing_review_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    target_listing_id UUID;
BEGIN
    target_listing_id := COALESCE(NEW.listing_id, OLD.listing_id);
    IF target_listing_id IS NOT NULL THEN
        UPDATE public.listings
        SET 
            rating_count = (
                SELECT COUNT(*) 
                FROM public.reviews 
                WHERE listing_id = target_listing_id AND moderation_status = 'APPROVED'
            ),
            total_ratings = (
                SELECT COALESCE(SUM(rating), 0) 
                FROM public.reviews 
                WHERE listing_id = target_listing_id AND moderation_status = 'APPROVED'
            )
        WHERE id = target_listing_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_listing_review_stats ON public.reviews;
CREATE TRIGGER trg_sync_listing_review_stats
AFTER INSERT OR UPDATE OR DELETE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.sync_listing_review_stats();
