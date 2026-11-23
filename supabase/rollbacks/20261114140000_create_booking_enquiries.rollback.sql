-- Rollback: 20261114140000_create_booking_enquiries.rollback.sql
-- Description: Drop booking_enquiries table and policies

BEGIN;

DROP TABLE IF EXISTS public.booking_enquiries CASCADE;

COMMIT;
