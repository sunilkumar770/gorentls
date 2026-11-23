-- Migration: 20261114140000_create_booking_enquiries.sql
-- Description: Create dedicated booking_enquiries table for Request-a-Quote launch mode

BEGIN;

CREATE TABLE IF NOT EXISTS public.booking_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  pickup_city TEXT NOT NULL,
  notes TEXT,
  consent_dpdp BOOLEAN NOT NULL DEFAULT true,
  consent_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  consent_text TEXT NOT NULL DEFAULT 'I consent to sharing my contact details with the vehicle operator for booking coordination in accordance with the Digital Personal Data Protection Act, 2023.',
  ip_address TEXT,
  user_agent TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONTACTED', 'CONVERTED', 'REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.booking_enquiries ENABLE ROW LEVEL SECURITY;

-- 1. Anyone (authenticated or guest) can submit an enquiry
DROP POLICY IF EXISTS "Anyone can insert booking enquiries" ON public.booking_enquiries;
CREATE POLICY "Anyone can insert booking enquiries"
  ON public.booking_enquiries
  FOR INSERT
  WITH CHECK (true);

-- 2. Only the vehicle listing owner or platform admins can view enquiries
DROP POLICY IF EXISTS "Owners and admins can view listing enquiries" ON public.booking_enquiries;
CREATE POLICY "Owners and admins can view listing enquiries"
  ON public.booking_enquiries
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = booking_enquiries.listing_id
        AND (l.owner_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

-- 3. Only the vehicle listing owner or platform admins can update enquiry status
DROP POLICY IF EXISTS "Owners and admins can update listing enquiries" ON public.booking_enquiries;
CREATE POLICY "Owners and admins can update listing enquiries"
  ON public.booking_enquiries
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = booking_enquiries.listing_id
        AND (l.owner_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = booking_enquiries.listing_id
        AND (l.owner_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

COMMIT;
