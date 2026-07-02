-- Add invoice_url and tax_amount to bookings table
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS invoice_url TEXT,
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) DEFAULT 0.00 NOT NULL;
