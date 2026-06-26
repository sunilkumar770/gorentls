-- Add quote metadata columns to bookings table
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS quote_id UUID;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS pricing_version VARCHAR(50);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS quote_expires_at TIMESTAMP WITH TIME ZONE;
