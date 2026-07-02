-- Add recovery_sent_at column to bookings table to track abandoned checkout messages
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS recovery_sent_at TIMESTAMPTZ;
