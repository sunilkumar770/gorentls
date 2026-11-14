-- Migration: 20261113130000_archive_legacy_and_constrain_categories.sql
-- Description: Soft-archive non-vehicle listings and constrain unarchived listings to travel vehicles
-- Target categories: 'cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'
-- Reversible via: 20261113130000_archive_legacy_and_constrain_categories.rollback.sql

BEGIN;

-- 1. Pre-flight checks: ensure no active bookings, open payouts, open refunds, or open disputes exist on listings to be archived
DO $$
DECLARE
  v_active_bookings_count INT;
  v_open_vehicle_bookings_count INT;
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

  -- 1b. Check active vehicle_bookings on non-vehicle listings (if table exists)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'vehicle_bookings') THEN
    SELECT COUNT(*)
    INTO v_open_vehicle_bookings_count
    FROM public.vehicle_bookings vb
    JOIN public.listings l ON vb.vehicle_id = l.id
    WHERE (l.category IS NULL OR LOWER(l.category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'van', 'tempo_travellers', 'mini_buses', 'buses'))
      AND vb.booking_status::text NOT IN ('COMPLETED', 'CANCELLED', 'REJECTED');

    IF v_open_vehicle_bookings_count > 0 THEN
      RAISE EXCEPTION 'Pre-flight check failed: % active vehicle_bookings exist on non-vehicle listings.', v_open_vehicle_bookings_count;
    END IF;
  END IF;

  -- 1c. Check open payouts on non-vehicle listings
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

  -- 1d. Check open refunds on non-vehicle listings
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

  -- 1e. Check open disputes on non-vehicle listings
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

-- 2. Pre-clean existing archived or deleted rows on staging/prod so constraint validation succeeds
UPDATE public.listings
SET is_published = false,
    is_available = false,
    is_bookable = false,
    updated_at = NOW()
WHERE status IN ('archived', 'deleted')
  AND (is_published = true OR is_available = true OR is_bookable = true);

-- Add constraint ensuring archived and deleted rows are strictly hidden and unbookable
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_archived_hidden;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_archived_hidden
  CHECK (status NOT IN ('archived', 'deleted')
         OR (is_published = false AND is_available = false AND is_bookable = false)) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_archived_hidden;

-- 3. Normalize UNARCHIVED vehicle categories ('car' -> 'cars', 'bike' -> 'bikes', 'van' -> 'vans')
-- CRITICAL INVARIANT: Never touch archived or deleted rows during category normalization
UPDATE public.listings
SET category = 'cars',
    updated_at = NOW()
WHERE status NOT IN ('archived', 'deleted')
  AND LOWER(category) = 'car';

UPDATE public.listings
SET category = 'bikes',
    updated_at = NOW()
WHERE status NOT IN ('archived', 'deleted')
  AND LOWER(category) = 'bike';

UPDATE public.listings
SET category = 'vans',
    updated_at = NOW()
WHERE status NOT IN ('archived', 'deleted')
  AND LOWER(category) = 'van';

-- 4. Vehicle Keyword Safety Guard (Post-Normalization) & Ceiling Assertion
DO $$
DECLARE 
  v_n INT;
  v_expected TEXT := current_setting('app.expected_archive_count', true);
  v_suspicious_count INT;
BEGIN
  -- Safety check: ensure no vehicle-like rows are accidentally archived
  SELECT count(*) INTO v_suspicious_count FROM public.listings
  WHERE status NOT IN ('archived', 'deleted')
    AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'))
    AND (
      title ~* '\y(car|bike|van|tempo|bus|traveller|motorcycle|scooter|coach|suv|innova|vehicle)\y'
      OR description ~* '\y(car|bike|van|tempo|bus|traveller|motorcycle|scooter|coach|suv|innova|vehicle)\y'
    );

  IF v_suspicious_count > 0 THEN
    RAISE EXCEPTION 'Safety abort: % listings match vehicle keywords but have legacy/unmapped categories. Inspect before archiving.', v_suspicious_count;
  END IF;

  SELECT count(*) INTO v_n FROM public.listings
  WHERE status NOT IN ('archived', 'deleted')
    AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'));

  IF v_n > 20 THEN 
    RAISE EXCEPTION 'Archive ceiling exceeded: found % rows to archive, ceiling is 20', v_n; 
  END IF;

  IF v_expected IS NOT NULL AND v_n <> v_expected::int THEN
    RAISE EXCEPTION 'Expected % rows to archive, found %', v_expected, v_n;
  END IF;
END $$;

-- 5. Create dedicated rollback snapshot table (replaces specifications JSON pollution)
CREATE TABLE IF NOT EXISTS public.listing_archive_rollback_snapshot (
  listing_id UUID PRIMARY KEY REFERENCES public.listings(id) ON DELETE CASCADE,
  previous_status VARCHAR(50) NOT NULL,
  previous_is_published BOOLEAN NOT NULL,
  previous_is_available BOOLEAN NOT NULL,
  previous_is_bookable BOOLEAN NOT NULL,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.listing_archive_rollback_snapshot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_archive_rollback_snapshot FROM anon, authenticated;

-- Snapshot all rows about to be archived into the dedicated snapshot table
INSERT INTO public.listing_archive_rollback_snapshot (
  listing_id,
  previous_status,
  previous_is_published,
  previous_is_available,
  previous_is_bookable
)
SELECT 
  id,
  status,
  is_published,
  is_available,
  is_bookable
FROM public.listings
WHERE status NOT IN ('archived', 'deleted')
  AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'))
ON CONFLICT (listing_id) DO UPDATE SET
  previous_status = EXCLUDED.previous_status,
  previous_is_published = EXCLUDED.previous_is_published,
  previous_is_available = EXCLUDED.previous_is_available,
  previous_is_bookable = EXCLUDED.previous_is_bookable;

-- Also store previous_status on listings for backward compatibility with existing rollback helpers
UPDATE public.listings
SET previous_status = status
WHERE previous_status IS NULL
  AND status NOT IN ('archived', 'deleted')
  AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'));

-- 6. Soft-archive verified non-vehicle categories (including NULL category)
UPDATE public.listings
SET status = 'archived',
    is_published = false,
    is_available = false,
    is_bookable = false,
    archived_at = COALESCE(archived_at, NOW()),
    updated_at = NOW()
WHERE status NOT IN ('archived', 'deleted')
  AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'));

-- 7. Add category CHECK constraint (Exempts archived and deleted listings)
ALTER TABLE public.listings
  DROP CONSTRAINT IF EXISTS chk_listings_category;

ALTER TABLE public.listings
  ADD CONSTRAINT chk_listings_category
  CHECK (
    status IN ('archived', 'deleted') OR
    (category IS NOT NULL AND LOWER(category) IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'))
  ) NOT VALID;

ALTER TABLE public.listings
  VALIDATE CONSTRAINT chk_listings_category;

COMMIT;
