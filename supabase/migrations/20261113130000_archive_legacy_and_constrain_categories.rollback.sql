-- Rollback: 20261113130000_archive_legacy_and_constrain_categories.rollback.sql
-- Description: Revert category constraint and restore soft-archived listings to exact previous status losslessly

BEGIN;

-- 1. Drop the category CHECK constraints and archived-hidden constraint
ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category;

ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category_not_null;

ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_archived_hidden;

-- 2. Restore soft-archived rows losslessly from public.listing_archive_rollback_snapshot (falling back to previous_status)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'listing_archive_rollback_snapshot') THEN
    UPDATE public.listings l
    SET status = s.previous_status,
        is_published = s.previous_is_published,
        is_available = s.previous_is_available,
        is_bookable = s.previous_is_bookable,
        archived_at = NULL,
        updated_at = NOW()
    FROM public.listing_archive_rollback_snapshot s
    WHERE l.id = s.listing_id
      AND l.status = 'archived';
  ELSE
    UPDATE public.listings
    SET status = previous_status,
        is_published = (previous_status = 'active'),
        is_available = (previous_status = 'active'),
        is_bookable = (previous_status = 'active'),
        archived_at = NULL,
        updated_at = NOW()
    WHERE previous_status IS NOT NULL
      AND status = 'archived';
  END IF;
END $$;

-- 3. Clear previous_status on listings
UPDATE public.listings
SET previous_status = NULL
WHERE previous_status IS NOT NULL;

-- 4. Clean up the snapshot table
DROP TABLE IF EXISTS public.listing_archive_rollback_snapshot;

COMMIT;
