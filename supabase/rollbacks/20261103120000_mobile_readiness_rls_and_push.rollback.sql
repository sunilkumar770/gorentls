-- ==============================================================================
-- Rollback Migration: Mobile Readiness, Multi-Device Push Registry & rentals-evidence Multi-Party RLS
-- Version: 20261103120000.rollback
-- ==============================================================================

BEGIN;

-- 1. Rollback app_version_gates
DROP TABLE IF EXISTS public.app_version_gates CASCADE;

-- 2. Rollback rentals-evidence multi-party policies
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "Booking participants can view rental evidence" ON storage.objects;
    DROP POLICY IF EXISTS "Booking participants can upload rental evidence" ON storage.objects;

    -- Reinstall single-party upload policy
    DROP POLICY IF EXISTS "Users can upload own rental evidence" ON storage.objects;
    CREATE POLICY "Users can upload own rental evidence" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'rentals-evidence'
        AND (storage.foldername(name))[1] = (auth.uid())::text
      );
  END IF;
END $$;

-- 3. Rollback user_push_devices
DROP TABLE IF EXISTS public.user_push_devices CASCADE;

COMMIT;
