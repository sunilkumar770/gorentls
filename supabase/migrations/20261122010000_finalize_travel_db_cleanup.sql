-- ==============================================================================
-- Migration: Finalize Travel DB Cleanup & Vehicle Platform Lock
-- Version: 20261122010000
-- Description:
--   1. Flip VEHICLE_LISTINGS_PENDING feature flag to false.
--   2. Soft-archive any remaining unarchived non-travel listings.
--   3. Migrate and restrict store_onboarding_profiles.inventory_category to COMMERCIAL_VEHICLES.
-- ==============================================================================

BEGIN;

-- 1. Flip feature flag VEHICLE_LISTINGS_PENDING to false
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'feature_flags' AND column_name = 'key'
    ) THEN
        UPDATE public.feature_flags
        SET enabled = false,
            description = 'Vehicle charter and self-drive marketplace active across India',
            updated_at = NOW()
        WHERE key = 'VEHICLE_LISTINGS_PENDING';
    END IF;
END $$;

-- 2. Soft-archive any remaining active non-travel listings
UPDATE public.listings
SET status = 'archived',
    is_published = false,
    is_available = false,
    is_bookable = false,
    archived_at = COALESCE(archived_at, NOW()),
    updated_at = NOW()
WHERE status NOT IN ('archived', 'deleted')
  AND (category IS NULL OR LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses'));

-- 3. Restrict store_onboarding_profiles to COMMERCIAL_VEHICLES
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
    ) THEN
        -- Safely migrate any legacy 'BOTH' or 'GENERAL_GEAR_ONLY' profiles to 'COMMERCIAL_VEHICLES'
        UPDATE public.store_onboarding_profiles
        SET inventory_category = 'COMMERCIAL_VEHICLES',
            updated_at = NOW()
        WHERE inventory_category IN ('GENERAL_GEAR_ONLY', 'BOTH');

        -- Drop existing check constraint if present
        ALTER TABLE public.store_onboarding_profiles
            DROP CONSTRAINT IF EXISTS store_onboarding_profiles_inventory_category_check;

        -- Re-add constraint strictly locking inventory_category to COMMERCIAL_VEHICLES
        ALTER TABLE public.store_onboarding_profiles
            ADD CONSTRAINT store_onboarding_profiles_inventory_category_check
            CHECK (inventory_category = 'COMMERCIAL_VEHICLES');
    END IF;
END $$;

COMMIT;
