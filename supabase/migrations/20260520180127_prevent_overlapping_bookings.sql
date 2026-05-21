-- Enable btree_gist extension (required for range exclusion)
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Prevent overlapping booking dates for the same listing at the DB level
ALTER TABLE public.blocked_dates 
  ADD CONSTRAINT exclude_overlapping_dates
  EXCLUDE USING gist (
    listing_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  );
