-- Migration: Add map_url column to public.listings
-- Supports storing external Google Maps share links or generated pin URLs.

ALTER TABLE public.listings 
ADD COLUMN IF NOT EXISTS map_url TEXT;

COMMENT ON COLUMN public.listings.map_url IS 'External Google Maps share URL or generated pin link for item pickup location';
