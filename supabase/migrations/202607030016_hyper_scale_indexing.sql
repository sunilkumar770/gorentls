-- 1. Create partial index for active/published listings
CREATE INDEX IF NOT EXISTS idx_active_listings 
  ON public.listings (id) 
  WHERE is_published = true AND is_available = true;

-- 2. Create covering index for Renter Bookings Dashboard to avoid heap fetches
CREATE INDEX IF NOT EXISTS idx_bookings_dashboard_renter 
  ON public.bookings (renter_id) 
  INCLUDE (status, total_amount);

-- 3. Create GIN index on listing specifications for fast dynamic filtering
CREATE INDEX IF NOT EXISTS idx_listings_specifications 
  ON public.listings USING GIN (specifications);
