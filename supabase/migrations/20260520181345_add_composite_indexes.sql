-- ============================================
-- P2: Composite indexes for high-volume queries
-- ============================================

-- Owner dashboard: "Show me all bookings for my listings by status"
CREATE INDEX IF NOT EXISTS idx_bookings_listing_status
  ON public.bookings (listing_id, status);

-- Renter dashboard: "Show me all my bookings by status"
CREATE INDEX IF NOT EXISTS idx_bookings_renter_status
  ON public.bookings (renter_id, status);

-- Date conflict check: "Is this listing already booked on these dates?"
CREATE INDEX IF NOT EXISTS idx_blocked_dates_lookup
  ON public.blocked_dates (listing_id, start_date, end_date);
