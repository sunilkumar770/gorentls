-- ==============================================================================
-- Migration: Multi-Party RLS for Handover Logs & Inspection Records
-- Version: 20261107120000
-- Description:
--   Establishes multi-party SELECT policy on public.handover_logs so both
--   the renter and the owner of a booking can inspect handover/return logs.
-- ==============================================================================

BEGIN;

-- 1. Ensure RLS is enabled on public.handover_logs
ALTER TABLE public.handover_logs ENABLE ROW LEVEL SECURITY;

-- 2. Drop legacy single-party view policy if present
DROP POLICY IF EXISTS "Users can view own handover logs" ON public.handover_logs;
DROP POLICY IF EXISTS "Booking participants can view handover logs" ON public.handover_logs;

-- 3. Create multi-party SELECT policy for booking participants
CREATE POLICY "Booking participants can view handover logs"
  ON public.handover_logs
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = logged_by
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      JOIN public.listings l ON l.id = b.listing_id
      WHERE b.id = handover_logs.booking_id
        AND (
          b.renter_id = (SELECT auth.uid())
          OR l.owner_id = (SELECT auth.uid())
        )
    )
  );

-- 4. Ensure composite index for fast participant lookups
CREATE INDEX IF NOT EXISTS idx_handover_logs_booking_participant
  ON public.handover_logs(booking_id, logged_by);

COMMIT;
