-- ==============================================================================
-- Rollback Migration: Multi-Party RLS for Handover Logs
-- Version: 20261107120000.rollback
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS "Booking participants can view handover logs" ON public.handover_logs;

-- Reinstall single-party view policy
CREATE POLICY "Users can view own handover logs"
  ON public.handover_logs
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = logged_by);

DROP INDEX IF EXISTS public.idx_handover_logs_booking_participant;

COMMIT;
