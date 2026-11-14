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
    ADD COLUMN IF NOT EXISTS driver_option TEXT,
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
        'NOT_APPLICABLE'
    )) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_permit_type;

-- 2b. Fuel & Transmission constraints (aligned with Zod and Java models)
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_fuel_type;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_fuel_type
    CHECK (fuel_type IS NULL OR fuel_type IN ('PETROL', 'DIESEL', 'CNG', 'EV')) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_fuel_type;

ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_transmission;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_transmission
    CHECK (transmission IS NULL OR transmission IN ('MANUAL', 'AUTOMATIC')) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_transmission;

-- 3. Security Check: Published listings MUST be verified, have seating_capacity, and have driver_option
-- Exempts non-vehicles, archived, and deleted rows; includes both singular and plural forms
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_published_verification;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_published_verification
    CHECK (
        is_published = false OR
        status IN ('archived', 'deleted') OR
        LOWER(category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'van', 'tempo_travellers', 'mini_buses', 'buses') OR
        (verification_status = 'VERIFIED' AND seating_capacity IS NOT NULL AND driver_option IS NOT NULL)
    ) NOT VALID;

-- 4. Category vs Seats non-overlapping constraint (Exempts archived, deleted rows and null seating)
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_vehicle_seats;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_vehicle_seats
    CHECK (
        status IN ('archived', 'deleted') OR seating_capacity IS NULL OR (
            (LOWER(category) IN ('bikes', 'bike') AND seating_capacity BETWEEN 1 AND 2) OR
            (LOWER(category) IN ('cars', 'car') AND seating_capacity BETWEEN 4 AND 8) OR
            (LOWER(category) IN ('vans', 'van') AND seating_capacity BETWEEN 9 AND 11) OR
            (LOWER(category) = 'tempo_travellers' AND seating_capacity BETWEEN 12 AND 26) OR
            (LOWER(category) = 'mini_buses' AND seating_capacity BETWEEN 27 AND 35) OR
            (LOWER(category) = 'buses' AND seating_capacity BETWEEN 36 AND 60)
        )
    ) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_vehicle_seats;

-- 5. Category vs Driver Option constraint (Exempts archived, deleted rows and null driver_option)
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_vehicle_driver_option;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_vehicle_driver_option
    CHECK (
        status IN ('archived', 'deleted') OR driver_option IS NULL OR (
            (LOWER(category) IN ('bikes', 'bike') AND driver_option = 'self_drive') OR
            (LOWER(category) IN ('cars', 'car', 'vans', 'van') AND driver_option IN ('self_drive', 'with_driver', 'both')) OR
            (LOWER(category) IN ('tempo_travellers', 'mini_buses', 'buses') AND driver_option = 'with_driver')
        )
    ) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_vehicle_driver_option;

-- 5b. Permit check: chauffeured service requires commercial passenger tourist/contract permit
-- Applied only to live listings (status = 'active' OR is_published = true) so draft wizards can save incrementally
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_permit_with_driver;
ALTER TABLE public.listings ADD CONSTRAINT chk_listings_permit_with_driver
    CHECK (
        (status NOT IN ('active') AND is_published = false)
        OR driver_option IS NULL 
        OR driver_option = 'self_drive'
        OR (permit_type IS NOT NULL AND permit_type IN ('ALL_INDIA_TOURIST_PERMIT', 'CONTRACT_CARRIAGE', 'STATE_PERMIT'))
    ) NOT VALID;
ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_permit_with_driver;

-- 6. Security Barrier: Prevent listing owners from self-verifying listings on INSERT or UPDATE
CREATE OR REPLACE FUNCTION public.check_listing_verification_status_update()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    is_admin_user BOOLEAN := false;
BEGIN
    -- Allow direct administrative DB connections (psql, Supabase dashboard SQL editor) when no user JWT is present, and service_role
    IF (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
       OR COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.verification_status IS NOT NULL AND NEW.verification_status != 'PENDING' THEN
            SELECT public.is_admin(auth.uid()) INTO is_admin_user;
            IF NOT COALESCE(is_admin_user, false) THEN
                RAISE EXCEPTION 'Unauthorized: verification_status can only be set to non-PENDING by platform administrators or service role'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        SELECT public.is_admin(auth.uid()) INTO is_admin_user;
        IF NOT COALESCE(is_admin_user, false) THEN
            RAISE EXCEPTION 'Unauthorized: verification_status can only be modified by platform administrators or service role'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_unauthorized_verification_status_update ON public.listings;
CREATE TRIGGER trg_prevent_unauthorized_verification_status_update
    BEFORE INSERT OR UPDATE ON public.listings
    FOR EACH ROW
    EXECUTE FUNCTION public.check_listing_verification_status_update();

-- 7. Security Barrier: Harden protect_user_role_update against SECURITY DEFINER current_user bypass
CREATE OR REPLACE FUNCTION public.protect_user_role_update()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_actor TEXT;
    v_is_authorized BOOLEAN := FALSE;
BEGIN
    -- Check if user_type is actually changing
    IF NEW.user_type IS NOT DISTINCT FROM OLD.user_type THEN
        RETURN NEW;
    END IF;

    -- Determine caller context & authorization
    IF current_setting('request.jwt.claim.role', true) = 'service_role'
       OR (auth.jwt() ->> 'role') = 'service_role'
       OR auth.role() = 'service_role'
       OR (session_user IN ('service_role', 'supabase_admin', 'postgres') AND auth.uid() IS NULL) THEN
        v_is_authorized := TRUE;
        v_actor := 'service_role';
    ELSIF public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN') THEN
        v_is_authorized := TRUE;
        v_actor := COALESCE(auth.uid()::text, 'admin_session');
    END IF;

    -- Guard against non-admin / non-service callers attempting to mutate user_type directly
    IF NOT v_is_authorized THEN
        NEW.user_type := OLD.user_type;
        RETURN NEW;
    END IF;

    -- Record role change event in role_change_log
    INSERT INTO public.role_change_log (
        user_id,
        old_role,
        new_role,
        changed_by,
        changed_at
    ) VALUES (
        NEW.id,
        OLD.user_type,
        NEW.user_type,
        v_actor,
        NOW()
    );

    RETURN NEW;
END;
$$;

COMMIT;
