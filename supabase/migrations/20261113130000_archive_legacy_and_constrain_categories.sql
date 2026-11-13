-- Migration: 20261113130000_archive_legacy_and_constrain_categories.sql
-- Description: Soft-archive non-vehicle listings and constrain unarchived listings to travel vehicles
-- Target categories: 'cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'
-- Reversible via: 20261113130000_archive_legacy_and_constrain_categories.rollback.sql

BEGIN;

-- 1. Pre-flight checks: ensure no active bookings, open payouts, open refunds, or open disputes exist on listings to be archived
DO $$
DECLARE
  v_active_bookings_count INT;
  v_open_payouts_count INT;
  v_open_refunds_count INT;
  v_open_disputes_count INT;
BEGIN
  -- 1a. Check active bookings on non-vehicle listings
  SELECT COUNT(*)
  INTO v_active_bookings_count
  FROM public.bookings b
  JOIN public.listings l ON b.listing_id = l.id
  WHERE (l.category IS NULL OR LOWER(l.category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'van', 'tempo_travellers', 'mini_buses', 'buses'))
    AND b.status NOT IN ('COMPLETED', 'CANCELLED', 'REJECTED', 'PAYMENT_FAILED', 'NO_SHOW', 'EXPIRED');

  IF v_active_bookings_count > 0 THEN
    RAISE EXCEPTION 'Pre-flight check failed: % active bookings exist on non-vehicle listings. Resolve active bookings before archiving.', v_active_bookings_count;
  END IF;

  -- 1b. Check open payouts on non-vehicle listings
  SELECT COUNT(*)
  INTO v_open_payouts_count
  FROM public.payouts p
  JOIN public.bookings b ON p.booking_id = b.id
  JOIN public.listings l ON b.listing_id = l.id
  WHERE (l.category IS NULL OR LOWER(l.category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'van', 'tempo_travellers', 'mini_buses', 'buses'))
    AND p.status::text IN ('PENDING', 'INITIATED', 'ON_HOLD', 'PROCESSING');

  IF v_open_payouts_count > 0 THEN
    RAISE EXCEPTION 'Pre-flight check failed: % open payouts exist on non-vehicle listings. Resolve open payouts before archiving.', v_open_payouts_count;
  END IF;

  -- 1c. Check open refunds on non-vehicle listings
  SELECT COUNT(*)
  INTO v_open_refunds_count
  FROM public.refund_requests r
  JOIN public.booking_intents bi ON r.booking_intent_id = bi.id
  JOIN public.listings l ON bi.listing_id = l.id
  WHERE (l.category IS NULL OR LOWER(l.category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'van', 'tempo_travellers', 'mini_buses', 'buses'))
    AND r.status IN ('PENDING', 'PROCESSING');

  IF v_open_refunds_count > 0 THEN
    RAISE EXCEPTION 'Pre-flight check failed: % open refunds exist on non-vehicle listings. Resolve open refunds before archiving.', v_open_refunds_count;
  END IF;

  -- 1d. Check open disputes on non-vehicle listings
  SELECT COUNT(*)
  INTO v_open_disputes_count
  FROM public.disputes d
  JOIN public.bookings b ON d.booking_id = b.id
  JOIN public.listings l ON b.listing_id = l.id
  WHERE (l.category IS NULL OR LOWER(l.category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'van', 'tempo_travellers', 'mini_buses', 'buses'))
    AND d.status::text IN ('OPEN', 'UNDER_REVIEW');

  IF v_open_disputes_count > 0 THEN
    RAISE EXCEPTION 'Pre-flight check failed: % open disputes exist on non-vehicle listings. Resolve open disputes before archiving.', v_open_disputes_count;
  END IF;
END $$;

-- 2. Preserve previous_status and snapshot boolean flags into specifications for lossless rollback
UPDATE public.listings
SET previous_status = status,
    specifications = jsonb_set(
        COALESCE(specifications, '{}'::jsonb),
        '{_rollback_snapshot}',
        jsonb_build_object(
            'status', status,
            'is_published', is_published,
            'is_available', is_available,
            'is_bookable', is_bookable,
            'was_spec_null', (specifications IS NULL)
        )
    )
WHERE previous_status IS NULL
  AND status != 'archived'
  AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'van', 'tempo_travellers', 'mini_buses', 'buses'));

-- 3. Normalize only UNARCHIVED vehicle categories ('car' -> 'cars', 'bike' -> 'bikes', 'van' -> 'vans')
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

UPDATE public.listings
SET category = 'vans',
    updated_at = NOW()
WHERE status != 'archived'
  AND LOWER(category) = 'van';

-- 4. Soft-archive verified non-vehicle categories (including NULL category)
UPDATE public.listings
SET status = 'archived',
    is_published = false,
    is_available = false,
    is_bookable = false,
    archived_at = COALESCE(archived_at, NOW()),
    updated_at = NOW()
WHERE status != 'archived'
  AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'));

-- 5. Add category and category_not_null CHECK constraints (NOT VALID then VALIDATE CONSTRAINT)
-- Exempts archived listings so historic non-vehicle rows retain their category
ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category;

ALTER TABLE public.listings
  ADD CONSTRAINT chk_listings_category
  CHECK (
    status = 'archived' OR
    (category IS NOT NULL AND LOWER(category) IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'))
  ) NOT VALID;

ALTER TABLE public.listings
  VALIDATE CONSTRAINT chk_listings_category;

ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category_not_null;

ALTER TABLE public.listings
  ADD CONSTRAINT chk_listings_category_not_null
  CHECK (status = 'archived' OR category IS NOT NULL) NOT VALID;

ALTER TABLE public.listings
  VALIDATE CONSTRAINT chk_listings_category_not_null;

COMMIT;
