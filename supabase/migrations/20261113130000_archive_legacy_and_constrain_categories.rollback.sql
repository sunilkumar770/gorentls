-- Rollback: 20261113130000_archive_legacy_and_constrain_categories.rollback.sql
-- Description: Revert category constraint and restore soft-archived listings to exact previous status losslessly

BEGIN;

-- 1. Drop the category CHECK constraints
ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category;

ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category_not_null;

-- 2. Restore soft-archived rows losslessly from specifications->'_rollback_snapshot' (falling back to previous_status)
UPDATE public.listings
SET status = COALESCE(specifications->'_rollback_snapshot'->>'status', previous_status),
    is_published = COALESCE((specifications->'_rollback_snapshot'->>'is_published')::boolean, (previous_status = 'active')),
    is_available = COALESCE((specifications->'_rollback_snapshot'->>'is_available')::boolean, (previous_status = 'active')),
    is_bookable = COALESCE((specifications->'_rollback_snapshot'->>'is_bookable')::boolean, (previous_status = 'active')),
    specifications = CASE 
        WHEN (specifications->'_rollback_snapshot'->>'was_spec_null')::boolean = true THEN NULL
        ELSE (specifications - '_rollback_snapshot')
    END,
    archived_at = NULL,
    updated_at = NOW()
WHERE previous_status IS NOT NULL
  AND status = 'archived';

-- 3. Clear previous_status
UPDATE public.listings
SET previous_status = NULL
WHERE previous_status IS NOT NULL;

COMMIT;
