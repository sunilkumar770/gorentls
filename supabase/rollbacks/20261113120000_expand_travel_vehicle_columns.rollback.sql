-- ==============================================================================
-- Migration Rollback: Expand Travel-Vehicle Columns & Security Enforcements
-- Version: 20261113120000.rollback
-- ==============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_prevent_unauthorized_verification_status_update ON public.listings;
DROP FUNCTION IF EXISTS public.check_listing_verification_status_update();

ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_category_not_null;
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_vehicle_driver_option;
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_vehicle_seats;
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_published_verification;
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_permit_type;
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_driver_option;
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_verification_status;

ALTER TABLE public.listings
    DROP COLUMN IF EXISTS vehicle_subtype,
    DROP COLUMN IF EXISTS seating_capacity,
    DROP COLUMN IF EXISTS has_ac,
    DROP COLUMN IF EXISTS driver_option,
    DROP COLUMN IF EXISTS daily_km_limit,
    DROP COLUMN IF EXISTS extra_km_rate,
    DROP COLUMN IF EXISTS fuel_type,
    DROP COLUMN IF EXISTS transmission,
    DROP COLUMN IF EXISTS registration_number,
    DROP COLUMN IF EXISTS permit_type,
    DROP COLUMN IF EXISTS permit_expiry,
    DROP COLUMN IF EXISTS insurance_expiry,
    DROP COLUMN IF EXISTS fitness_expiry,
    DROP COLUMN IF EXISTS verification_status,
    DROP COLUMN IF EXISTS previous_status;

COMMIT;
