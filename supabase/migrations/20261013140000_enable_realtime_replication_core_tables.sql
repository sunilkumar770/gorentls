-- ==============================================================================
-- Migration: Enable Realtime Replication For Core Tables
-- Version: 20261013140000
-- Description:
--   Adds user_profiles, business_owners, and listings to supabase_realtime
--   publication so that real-time websocket change notifications fire properly
--   when owner kyc status or listing availability updates.
--   Ensures idempotent addition by checking pg_publication_tables.
-- ==============================================================================

DO $$
BEGIN
    -- 1. Table: public.user_profiles
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_profiles'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.user_profiles;
    END IF;

    -- 2. Table: public.business_owners
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'business_owners'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.business_owners;
    END IF;

    -- 3. Table: public.listings
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'listings'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.listings;
    END IF;
END $$;
