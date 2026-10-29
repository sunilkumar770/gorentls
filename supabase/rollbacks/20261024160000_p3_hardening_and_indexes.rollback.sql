-- Rollback for 20261024160000_p3_hardening_and_indexes.sql

DROP INDEX IF EXISTS public.idx_bookings_owner_created;
DROP INDEX IF EXISTS public.idx_bookings_renter_status;
DROP INDEX IF EXISTS public.idx_bookings_listing_status_end_date;
