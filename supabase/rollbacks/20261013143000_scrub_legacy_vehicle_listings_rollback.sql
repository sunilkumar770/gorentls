-- ==============================================================================
-- Rollback Migration: Scrub Legacy Vehicle Listings
-- Version: 20261013143000_rollback
-- Description:
--   Restores previous publication, availability, and status states
--   from private.scrubbed_vehicle_listings_backup table.
-- ==============================================================================

BEGIN;

-- 1. Restore listings to their pre-scrub states
UPDATE public.listings l
SET 
    is_published = b.previous_is_published,
    is_available = b.previous_is_available,
    status = b.previous_status,
    specifications = CASE 
        WHEN l.specifications ? 'regulatory_pause_reason' THEN l.specifications - 'regulatory_pause_reason'
        ELSE l.specifications
    END,
    updated_at = NOW()
FROM private.scrubbed_vehicle_listings_backup b
WHERE l.id = b.listing_id;

-- 2. Drop backup table
DROP TABLE IF EXISTS private.scrubbed_vehicle_listings_backup;

COMMIT;
