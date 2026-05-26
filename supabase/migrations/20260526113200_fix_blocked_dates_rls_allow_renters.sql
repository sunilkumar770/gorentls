-- ==============================================================================
-- Migration: Fix blocked_dates RLS — Allow renters to insert booking-linked rows
-- ==============================================================================
--
-- ROOT CAUSE:
--   The only INSERT/ALL policy on blocked_dates was:
--     "Listing owners can manage blocked dates"
--   This checks: listings.owner_id = auth.uid()
--
--   When a renter creates a booking, bookings.ts also inserts a row into
--   blocked_dates with reason='BOOKING'. Since the renter is NOT the listing
--   owner, Supabase blocks the insert and rolls back the entire booking.
--
-- FIX:
--   Add a separate INSERT-only policy that allows an authenticated renter to
--   insert a blocked_dates row IF AND ONLY IF:
--     1. The row has reason = 'BOOKING'  (not a manual owner block)
--     2. The booking_id references a booking where renter_id = auth.uid()
--   This is the narrowest possible grant — renters cannot create manual blocks
--   or insert blocks for bookings they don't own.
--
--   Also add a DELETE policy so renters can remove their own booking-linked
--   blocked_dates on cancellation (bookings.ts line 251-253).
-- ==============================================================================

-- ── 1. INSERT policy for renters creating booking-linked date blocks ───────────
CREATE POLICY "Renters can insert booking-linked blocked dates"
  ON public.blocked_dates
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reason = 'BOOKING'
    AND booking_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.bookings
      WHERE public.bookings.id = booking_id
        AND public.bookings.renter_id = (SELECT auth.uid())
    )
  );

-- ── 2. DELETE policy for renters removing their own booking blocks ─────────────
--   Needed when a renter cancels: bookings.ts calls
--     .from('blocked_dates').delete().eq('booking_id', bookingId)
--   Without this, RLS would silently swallow the delete (no rows affected).
CREATE POLICY "Renters can delete their own booking-linked blocked dates"
  ON public.blocked_dates
  FOR DELETE
  TO authenticated
  USING (
    reason = 'BOOKING'
    AND booking_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.bookings
      WHERE public.bookings.id = booking_id
        AND public.bookings.renter_id = (SELECT auth.uid())
    )
  );
