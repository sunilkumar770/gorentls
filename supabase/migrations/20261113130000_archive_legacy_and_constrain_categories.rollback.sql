-- Rollback: 20261113130000_archive_legacy_and_constrain_categories.rollback.sql
-- Description: Revert category constraint and restore soft-archived listings to previous_status

BEGIN;

-- 1. Drop the category CHECK constraint
ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category;

-- 2. Restore soft-archived rows using previous_status
UPDATE public.listings
SET status = previous_status,
    is_published = (previous_status = 'active'),
    is_available = (previous_status = 'active'),
    is_bookable = (previous_status = 'active'),
    archived_at = NULL,
    updated_at = NOW()
WHERE previous_status IS NOT NULL
  AND status = 'archived';

-- 3. Clear previous_status
UPDATE public.listings
SET previous_status = NULL
WHERE previous_status IS NOT NULL;

COMMIT;
