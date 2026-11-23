-- ==============================================================================
-- Migration: Mobile Readiness, Multi-Device Push Registry & rentals-evidence Multi-Party RLS
-- Version: 20261103120000
-- Description:
--   1. Creates public.user_push_devices table for multi-device push notifications (BUG-26).
--   2. Updates storage.objects RLS policies on 'rentals-evidence' for multi-party booking participants (BUG-18).
--   3. Creates public.app_version_gates table for minimum supported mobile versions (BUG-27).
-- ==============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. MULTI-DEVICE PUSH TOKEN REGISTRY (public.user_push_devices)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_push_devices (
    device_installation_id TEXT NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    expo_push_token TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
    app_version TEXT,
    notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, device_installation_id)
);

CREATE INDEX IF NOT EXISTS idx_user_push_devices_user_id ON public.user_push_devices(user_id);
CREATE INDEX IF NOT EXISTS idx_user_push_devices_token ON public.user_push_devices(expo_push_token);

ALTER TABLE public.user_push_devices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_push_devices FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_push_devices TO authenticated;
GRANT ALL ON public.user_push_devices TO service_role;

DROP POLICY IF EXISTS "Users can manage own push devices" ON public.user_push_devices;
CREATE POLICY "Users can manage own push devices"
    ON public.user_push_devices
    FOR ALL
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. FIX rentals-evidence MULTI-PARTY STORAGE RLS (BUG-18)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    -- Drop old single-party folder upload policy
    DROP POLICY IF EXISTS "Users can upload own rental evidence" ON storage.objects;
    DROP POLICY IF EXISTS "Users can view own rental evidence" ON storage.objects;
    DROP POLICY IF EXISTS "Booking participants can view rental evidence" ON storage.objects;
    DROP POLICY IF EXISTS "Booking participants can upload rental evidence" ON storage.objects;

    -- Create multi-party SELECT policy for rentals-evidence
    -- Supports both path formats:
    -- 1. {store_id}/{booking_id}/{phase}_{uploader_role}_{uuid}.webp
    -- 2. Legacy {user_id}/{filename}
    CREATE POLICY "Booking participants can view rental evidence"
      ON storage.objects FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'rentals-evidence'
        AND (
          -- Legacy path: folder is user's own auth.uid()
          (storage.foldername(name))[1] = (auth.uid())::text
          -- Multi-party path: {store_id}/{booking_id}/...
          OR EXISTS (
            SELECT 1 FROM public.vehicle_bookings vb
            JOIN public.store_onboarding_profiles sop ON sop.store_id = vb.store_id
            WHERE vb.store_id::text = (storage.foldername(name))[1]
              AND vb.id::text = (storage.foldername(name))[2]
              AND (
                vb.renter_id = (SELECT auth.uid())
                OR sop.owner_user_id = (SELECT auth.uid())
                OR EXISTS (
                  SELECT 1 FROM public.user_profiles up
                  WHERE up.id = vb.renter_id AND up.user_id = (SELECT auth.uid())
                )
              )
          )
          -- Support standard public.bookings table as well
          OR EXISTS (
            SELECT 1 FROM public.bookings b
            JOIN public.listings l ON l.id = b.listing_id
            WHERE b.id::text = (storage.foldername(name))[2]
              AND (
                b.renter_id = (SELECT auth.uid())
                OR l.owner_id = (SELECT auth.uid())
              )
          )
        )
      );

    -- Create multi-party INSERT policy for rentals-evidence
    CREATE POLICY "Booking participants can upload rental evidence"
      ON storage.objects FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'rentals-evidence'
        AND (
          -- Legacy path: folder is user's own auth.uid()
          (storage.foldername(name))[1] = (auth.uid())::text
          -- Multi-party path: {store_id}/{booking_id}/...
          OR EXISTS (
            SELECT 1 FROM public.vehicle_bookings vb
            JOIN public.store_onboarding_profiles sop ON sop.store_id = vb.store_id
            WHERE vb.store_id::text = (storage.foldername(name))[1]
              AND vb.id::text = (storage.foldername(name))[2]
              AND (
                vb.renter_id = (SELECT auth.uid())
                OR sop.owner_user_id = (SELECT auth.uid())
                OR EXISTS (
                  SELECT 1 FROM public.user_profiles up
                  WHERE up.id = vb.renter_id AND up.user_id = (SELECT auth.uid())
                )
              )
          )
          OR EXISTS (
            SELECT 1 FROM public.bookings b
            JOIN public.listings l ON l.id = b.listing_id
            WHERE b.id::text = (storage.foldername(name))[2]
              AND (
                b.renter_id = (SELECT auth.uid())
                OR l.owner_id = (SELECT auth.uid())
              )
          )
        )
      );
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. MINIMUM SUPPORTED MOBILE VERSION GATE TABLE (public.app_version_gates)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.app_version_gates (
    platform TEXT PRIMARY KEY CHECK (platform IN ('android', 'ios')),
    min_required_version TEXT NOT NULL,
    latest_version TEXT NOT NULL,
    force_update_url TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_version_gates ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.app_version_gates FROM anon, authenticated;
GRANT SELECT ON public.app_version_gates TO anon, authenticated;
GRANT ALL ON public.app_version_gates TO service_role;

DROP POLICY IF EXISTS "Public can view app version gates" ON public.app_version_gates;
CREATE POLICY "Public can view app version gates"
    ON public.app_version_gates
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- Seed initial version gates
INSERT INTO public.app_version_gates (platform, min_required_version, latest_version, force_update_url, updated_at)
VALUES
    ('android', '1.0.0', '1.0.0', 'https://play.google.com/store/apps/details?id=com.gorentls.mobile', now()),
    ('ios', '1.0.0', '1.0.0', 'https://apps.apple.com/app/gorentls/id6740000000', now())
ON CONFLICT (platform) DO UPDATE
SET min_required_version = EXCLUDED.min_required_version,
    latest_version = EXCLUDED.latest_version,
    force_update_url = EXCLUDED.force_update_url,
    updated_at = now();

COMMIT;
