-- ==============================================================================
-- Rollback Migration: Enable Realtime Replication For Core Tables
-- Version: 20261013140000_rollback
-- Description:
--   Removes user_profiles, business_owners, and listings from supabase_realtime
--   publication, restoring pre-migration replication state.
-- ==============================================================================

DO $$
BEGIN
    -- 1. Table: public.user_profiles
    IF EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_profiles'
    ) THEN
        ALTER PUBLICATION supabase_realtime DROP TABLE public.user_profiles;
    END IF;

    -- 2. Table: public.business_owners
    IF EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'business_owners'
    ) THEN
        ALTER PUBLICATION supabase_realtime DROP TABLE public.business_owners;
    END IF;

    -- 3. Table: public.listings
    IF EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'listings'
    ) THEN
        ALTER PUBLICATION supabase_realtime DROP TABLE public.listings;
    END IF;
END $$;
