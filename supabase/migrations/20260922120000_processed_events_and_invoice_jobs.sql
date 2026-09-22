-- Migration: 20260922120000_processed_events_and_invoice_jobs.sql
-- BUG-05 & BUG-03: Add processed_events table for webhook/callback atomic deduplication
-- and invoice_generation_jobs table for asynchronous offloading of invoice creation.

CREATE TABLE IF NOT EXISTS public.processed_events (
  razorpay_payment_id TEXT PRIMARY KEY,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('webhook', 'callback')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_processed_events_booking_id ON public.processed_events(booking_id);

CREATE TABLE IF NOT EXISTS public.invoice_generation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_jobs_pending ON public.invoice_generation_jobs(status, created_at) WHERE status = 'PENDING';
