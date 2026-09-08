-- Migration: Structured Verified Address Architecture
-- Created: 2026-08-27
-- Scope: Add structured Google Maps verified address columns across user_profiles, listings, and owner_kyc_applications

-- 1. user_profiles
ALTER TABLE public.user_profiles
ADD COLUMN IF NOT EXISTS formatted_address TEXT,
ADD COLUMN IF NOT EXISTS place_id TEXT,
ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7),
ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7),
ADD COLUMN IF NOT EXISTS locality TEXT,
ADD COLUMN IF NOT EXISTS landmark TEXT,
ADD COLUMN IF NOT EXISTS address_source VARCHAR(50) DEFAULT 'manual',
ADD COLUMN IF NOT EXISTS is_address_verified BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS address_verified_at TIMESTAMPTZ;

-- 2. listings
ALTER TABLE public.listings
ADD COLUMN IF NOT EXISTS map_url TEXT,
ADD COLUMN IF NOT EXISTS formatted_address TEXT,
ADD COLUMN IF NOT EXISTS place_id TEXT,
ADD COLUMN IF NOT EXISTS locality TEXT,
ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20),
ADD COLUMN IF NOT EXISTS landmark TEXT,
ADD COLUMN IF NOT EXISTS address_source VARCHAR(50) DEFAULT 'manual',
ADD COLUMN IF NOT EXISTS is_address_verified BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS address_verified_at TIMESTAMPTZ;

-- 3. owner_kyc_applications
ALTER TABLE public.owner_kyc_applications
ADD COLUMN IF NOT EXISTS formatted_address TEXT,
ADD COLUMN IF NOT EXISTS place_id TEXT,
ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7),
ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7),
ADD COLUMN IF NOT EXISTS locality TEXT,
ADD COLUMN IF NOT EXISTS landmark TEXT,
ADD COLUMN IF NOT EXISTS map_url TEXT,
ADD COLUMN IF NOT EXISTS address_source VARCHAR(50) DEFAULT 'manual',
ADD COLUMN IF NOT EXISTS is_address_verified BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS address_verified_at TIMESTAMPTZ;

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_user_profiles_coords ON public.user_profiles(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_listings_coords ON public.listings(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_owner_kyc_coords ON public.owner_kyc_applications(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_listings_place_id ON public.listings(place_id);
CREATE INDEX IF NOT EXISTS idx_user_profiles_place_id ON public.user_profiles(place_id);

