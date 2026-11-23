-- ==============================================================================
-- Rollback Migration: Finalize Travel DB Cleanup & Vehicle Platform Lock
-- Version: 20261122010000
-- ==============================================================================

BEGIN;

-- 1. Restore store_onboarding_profiles constraint allowing legacy categories
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
    ) THEN
        ALTER TABLE public.store_onboarding_profiles
            DROP CONSTRAINT IF EXISTS store_onboarding_profiles_inventory_category_check;

        ALTER TABLE public.store_onboarding_profiles
            ADD CONSTRAINT store_onboarding_profiles_inventory_category_check
            CHECK (inventory_category IN ('GENERAL_GEAR_ONLY', 'COMMERCIAL_VEHICLES', 'BOTH'));
    END IF;
END $$;

-- 2. Restore VEHICLE_LISTINGS_PENDING feature flag if table exists
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'feature_flags'
    ) THEN
        UPDATE public.feature_flags
        SET enabled = true,
            description = 'Cars and bikes paused pending Telangana transport regulatory clearance',
            updated_at = NOW()
        WHERE key = 'VEHICLE_LISTINGS_PENDING';
    END IF;
END $$;

COMMIT;
