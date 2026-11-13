-- Migration: 20261113130000_archive_legacy_and_constrain_categories.sql
-- Description: Soft-archive non-vehicle listings and constrain unarchived listings to travel vehicles
-- Target categories: 'cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'
-- Reversible via: 20261113130000_archive_legacy_and_constrain_categories.rollback.sql

BEGIN;

-- 1. Pre-flight check: ensure no active bookings exist on listings to be archived
DO $$
DECLARE
  v_active_bookings_count INT;
BEGIN
  SELECT COUNT(*)
  INTO v_active_bookings_count
  FROM public.bookings b
  JOIN public.listings l ON b.listing_id = l.id
  WHERE LOWER(l.category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'tempo_travellers', 'mini_buses', 'buses')
    AND b.status IN ('PENDING', 'CONFIRMED', 'HANDOVER_SUBMITTED', 'ACTIVE', 'RETURN_SUBMITTED');

  IF v_active_bookings_count > 0 THEN
    RAISE EXCEPTION 'Pre-flight check failed: % active bookings exist on non-vehicle listings. Resolve active bookings before archiving.', v_active_bookings_count;
  END IF;
END $$;

-- 2. Preserve previous_status for rows about to be archived (so rollback can faithfully restore)
UPDATE public.listings
SET previous_status = status
WHERE previous_status IS NULL
  AND status != 'archived'
  AND LOWER(category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'tempo_travellers', 'mini_buses', 'buses');

-- 3. Normalize only UNARCHIVED vehicle categories ('car' -> 'cars', 'bike' -> 'bikes')
-- CRITICAL INVARIANT: Never touch archived rows during category normalization
UPDATE public.listings
SET category = 'cars',
    updated_at = NOW()
WHERE status != 'archived'
  AND LOWER(category) = 'car';

UPDATE public.listings
SET category = 'bikes',
    updated_at = NOW()
WHERE status != 'archived'
  AND LOWER(category) = 'bike';

-- 4. Soft-archive verified non-vehicle categories
UPDATE public.listings
SET status = 'archived',
    is_published = false,
    is_available = false,
    is_bookable = false,
    archived_at = COALESCE(archived_at, NOW()),
    updated_at = NOW()
WHERE status != 'archived'
  AND LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses');

-- 5. Add category CHECK constraint (NOT VALID then VALIDATE CONSTRAINT)
-- Exempts archived listings so historic non-vehicle rows retain their category
ALTER TABLE public.listings
  ADD CONSTRAINT chk_listings_category
  CHECK (
    status = 'archived' OR
    LOWER(category) IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses')
  ) NOT VALID;

ALTER TABLE public.listings
  VALIDATE CONSTRAINT chk_listings_category;

COMMIT;
