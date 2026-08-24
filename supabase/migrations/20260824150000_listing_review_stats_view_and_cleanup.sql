-- =============================================================================
-- Migration: Create listing_review_stats view and cleanup RPC
-- Path: supabase/migrations/20260824150000_listing_review_stats_view_and_cleanup.sql
-- =============================================================================

-- 1. Live view for listing-level review aggregates (single source of truth)
CREATE OR REPLACE VIEW public.listing_review_stats AS
SELECT
  l.id AS listing_id,
  COALESCE(COUNT(r.id), 0)::integer AS review_count,
  COALESCE(SUM(r.rating), 0)::numeric AS total_rating,
  CASE
    WHEN COUNT(r.id) > 0 THEN ROUND(AVG(r.rating)::numeric, 1)
    ELSE NULL
  END AS avg_rating
FROM public.listings l
LEFT JOIN public.reviews r
  ON r.listing_id = l.id
  AND r.moderation_status = 'APPROVED'
GROUP BY l.id;

GRANT SELECT ON public.listing_review_stats TO anon, authenticated;

-- 2. Definitive cleanup: zero out all stale seed values
UPDATE public.listings
SET rating_count = 0, total_ratings = 0
WHERE id NOT IN (
  SELECT DISTINCT listing_id FROM public.reviews
  WHERE moderation_status = 'APPROVED' AND listing_id IS NOT NULL
);

-- Sync listings that DO have approved reviews
UPDATE public.listings l
SET rating_count  = s.review_count,
    total_ratings = s.total_rating
FROM public.listing_review_stats s
WHERE l.id = s.listing_id AND s.review_count > 0;

-- 3. Admin RPC to re-run cleanup on demand
CREATE OR REPLACE FUNCTION public.reset_listing_review_stats()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.listings
  SET rating_count = 0, total_ratings = 0
  WHERE id NOT IN (
    SELECT DISTINCT listing_id FROM public.reviews
    WHERE moderation_status = 'APPROVED' AND listing_id IS NOT NULL
  );
  UPDATE public.listings l
  SET rating_count  = s.review_count,
      total_ratings = s.total_rating
  FROM public.listing_review_stats s
  WHERE l.id = s.listing_id AND s.review_count > 0;
END;
$$;

-- 4. Auto-sync trigger (idempotent)
CREATE OR REPLACE FUNCTION public.sync_listing_review_stats()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE target_listing_id UUID;
BEGIN
  target_listing_id := COALESCE(NEW.listing_id, OLD.listing_id);
  IF target_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET rating_count  = (SELECT COUNT(*) FROM public.reviews WHERE listing_id = target_listing_id AND moderation_status = 'APPROVED'),
        total_ratings = (SELECT COALESCE(SUM(rating), 0) FROM public.reviews WHERE listing_id = target_listing_id AND moderation_status = 'APPROVED')
    WHERE id = target_listing_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_listing_review_stats ON public.reviews;
CREATE TRIGGER trg_sync_listing_review_stats
AFTER INSERT OR UPDATE OR DELETE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.sync_listing_review_stats();
