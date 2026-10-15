-- ==============================================================================
-- Migration: Scrub Legacy Vehicle Listings
-- Version: 20261013143000
-- Description:
--   Unpublishes and archives all vehicle listings (cars, bikes, vehicles)
--   to enforce Telangana Motor Vehicles regulatory compliance.
--   GoRentls operates strictly as an Equipment Marketplace (Cameras & Event Gear).
--   Backs up original listing states to private.scrubbed_vehicle_listings_backup
--   for 100% reversible rollbacks.
-- ==============================================================================

BEGIN;

-- 1. Create backup table in private schema to ensure safe, reversible rollback
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.scrubbed_vehicle_listings_backup (
    listing_id UUID PRIMARY KEY REFERENCES public.listings(id) ON DELETE CASCADE,
    previous_is_published BOOLEAN NOT NULL,
    previous_is_available BOOLEAN NOT NULL,
    previous_status VARCHAR(50),
    archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Record original state before update
INSERT INTO private.scrubbed_vehicle_listings_backup (
    listing_id,
    previous_is_published,
    previous_is_available,
    previous_status,
    archived_at
)
SELECT 
    id,
    is_published,
    is_available,
    status,
    NOW()
FROM public.listings
WHERE LOWER(TRIM(COALESCE(category, ''))) IN ('cars', 'car', 'bikes', 'bike', 'vehicles', 'motorcycles', 'motorcycle')
ON CONFLICT (listing_id) DO NOTHING;

-- 3. Archive and unpublish all vehicle listings
UPDATE public.listings
SET 
    is_published = FALSE,
    is_available = FALSE,
    status = 'ARCHIVED',
    specifications = jsonb_set(
        COALESCE(specifications, '{}'::jsonb),
        '{regulatory_pause_reason}',
        '"Listing paused pending Telangana transport regulatory clearance — GoRentls beta is Cameras & Event Gear only."'
    ),
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(category, ''))) IN ('cars', 'car', 'bikes', 'bike', 'vehicles', 'motorcycles', 'motorcycle')
  AND (is_published = TRUE OR is_available = TRUE OR status IS DISTINCT FROM 'ARCHIVED');

COMMIT;
