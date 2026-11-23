-- Migration: 20261024160000_p3_hardening_and_indexes.sql
-- Description: Composite indexes on bookings table for high-performance availability, conflict detection, and dashboard queries (F-16)

-- 1. Composite index for listing calendar availability and overlap collision detection
CREATE INDEX IF NOT EXISTS idx_bookings_listing_status_end_date 
ON public.bookings(listing_id, status, end_date);

-- 2. Composite index for renter verification and booking query filtering
CREATE INDEX IF NOT EXISTS idx_bookings_renter_status 
ON public.bookings(renter_id, status);

-- 3. Composite index for owner dashboard sorting and recent bookings (if owner_id column exists)
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'bookings' AND column_name = 'owner_id'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_bookings_owner_created 
    ON public.bookings(owner_id, created_at DESC);
  END IF;
END $$;
