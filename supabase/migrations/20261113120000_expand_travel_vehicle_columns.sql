-- ==============================================================================
-- Migration: Expand Travel-Vehicle Columns & Security Enforcements
-- Version: 20261113120000
-- Description:
--   Phase 2 Step A: Expand migration adding nullable vehicle specification
--   columns, administrative verification triggers, and regulatory constraints.
--   Preserves legacy rows (expand-and-contract phase).
-- ==============================================================================

BEGIN;

-- 1. Add vehicle specification and audit columns (all nullable or defaulted)
ALTER TABLE public.listings
    ADD COLUMN IF NOT EXISTS vehicle_subtype TEXT,
    ADD COLUMN IF NOT EXISTS seating_capacity INT,
    ADD COLUMN IF NOT EXISTS has_ac BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS driver_option TEXT DEFAULT 'both',
    ADD COLUMN IF NOT EXISTS daily_km_limit INT,
    ADD COLUMN IF NOT EXISTS extra_km_rate NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS fuel_type TEXT,
    ADD COLUMN IF NOT EXISTS transmission TEXT,
    ADD COLUMN IF NOT EXISTS registration_number TEXT,
    ADD COLUMN IF NOT EXISTS permit_type TEXT DEFAULT 'NOT_APPLICABLE',
    ADD COLUMN IF NOT EXISTS permit_expiry TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS insurance_expiry TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS fitness_expiry TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS verification_status TEXT DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS previous_status VARCHAR(50);

-- 2. Basic enum value validation
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_verification_status;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_verification_status
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_verification_status;

ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_driver_option;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_driver_option
    CHECK (driver_option IS NULL OR driver_option IN ('self_drive', 'with_driver', 'both')) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_driver_option;

ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_permit_type;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_permit_type
    CHECK (permit_type IS NULL OR permit_type IN (
        'ALL_INDIA_TOURIST_PERMIT',
        'STATE_PERMIT',
        'RENT_A_CAB',
        'RENT_A_MOTORCYCLE',
        'CONTRACT_CARRIAGE',
        'STAGE_CARRIAGE',
        'NOT_APPLICABLE'
    )) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_permit_type;

-- 3. Security Check: Published listings MUST be verified and have seating_capacity
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_published_verification;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_published_verification
    CHECK (is_published = false OR (verification_status = 'VERIFIED' AND seating_capacity IS NOT NULL)) NOT VALID;
-- Note: Existing published rows on staging/prod might have NULL seating_capacity initially,
-- so we keep chk_listings_published_verification NOT VALID until data backfill/seeding is run.

-- 4. Category vs Seats non-overlapping constraint (Exempts archived rows and null seating)
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_vehicle_seats;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_vehicle_seats
    CHECK (
        status = 'archived' OR seating_capacity IS NULL OR (
            (LOWER(category) = 'bikes' AND seating_capacity BETWEEN 1 AND 2) OR
            (LOWER(category) = 'cars' AND seating_capacity BETWEEN 4 AND 8) OR
            (LOWER(category) = 'vans' AND seating_capacity BETWEEN 9 AND 11) OR
            (LOWER(category) = 'tempo_travellers' AND seating_capacity BETWEEN 12 AND 26) OR
            (LOWER(category) = 'mini_buses' AND seating_capacity BETWEEN 27 AND 35) OR
            (LOWER(category) = 'buses' AND seating_capacity BETWEEN 36 AND 60)
        )
    ) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_vehicle_seats;

-- 5. Category vs Driver Option constraint (Exempts archived rows and null driver_option)
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_vehicle_driver_option;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_vehicle_driver_option
    CHECK (
        status = 'archived' OR driver_option IS NULL OR (
            (LOWER(category) = 'bikes' AND driver_option = 'self_drive') OR
            (LOWER(category) IN ('cars', 'vans') AND driver_option IN ('self_drive', 'with_driver', 'both')) OR
            (LOWER(category) IN ('tempo_travellers', 'mini_buses', 'buses') AND driver_option = 'with_driver')
        )
    ) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_vehicle_driver_option;

-- 6. Category NOT NULL for non-archived rows
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_category_not_null;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_category_not_null
    CHECK (status = 'archived' OR category IS NOT NULL) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_category_not_null;

-- 7. Security Barrier: Prevent listing owners from self-verifying listings
CREATE OR REPLACE FUNCTION public.check_listing_verification_status_update()
RETURNS TRIGGER AS $$
DECLARE
    current_role TEXT;
    is_admin BOOLEAN := false;
BEGIN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        -- Check if request is authenticated as service_role
        current_role := COALESCE(auth.jwt() ->> 'role', '');
        IF current_role = 'service_role' THEN
            RETURN NEW;
        END IF;

        -- Check if auth user has admin or superadmin role in profiles
        SELECT (role IN ('admin', 'superadmin')) INTO is_admin
        FROM public.profiles
        WHERE id = auth.uid();

        IF NOT COALESCE(is_admin, false) THEN
            RAISE EXCEPTION 'Unauthorized: verification_status can only be modified by platform administrators or service role'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_prevent_unauthorized_verification_status_update ON public.listings;
CREATE TRIGGER trg_prevent_unauthorized_verification_status_update
    BEFORE UPDATE ON public.listings
    FOR EACH ROW
    EXECUTE FUNCTION public.check_listing_verification_status_update();

COMMIT;
