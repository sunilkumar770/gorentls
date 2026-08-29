-- Migration: 10/10 Verified Address Architecture, PostGIS & Automatic Sync Triggers
-- Created: 2026-08-27
-- Scope: PostGIS geography points, CHECK constraints, unit details, trust tiering, and dual-write triggers

-- 1. Enable PostGIS Extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- 2. user_profiles
ALTER TABLE public.user_profiles
ADD COLUMN IF NOT EXISTS formatted_address TEXT,
ADD COLUMN IF NOT EXISTS place_id TEXT,
ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7) CHECK (latitude IS NULL OR (latitude BETWEEN -90.0 AND 90.0)),
ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7) CHECK (longitude IS NULL OR (longitude BETWEEN -180.0 AND 180.0)),
ADD COLUMN IF NOT EXISTS locality TEXT,
ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20),
ADD COLUMN IF NOT EXISTS unit_number TEXT,
ADD COLUMN IF NOT EXISTS building_name TEXT,
ADD COLUMN IF NOT EXISTS landmark TEXT,
ADD COLUMN IF NOT EXISTS address_source VARCHAR(50) DEFAULT 'manual',
ADD COLUMN IF NOT EXISTS trust_level VARCHAR(30) DEFAULT 'UNVERIFIED',
ADD COLUMN IF NOT EXISTS accuracy_meters NUMERIC(8,2),
ADD COLUMN IF NOT EXISTS is_address_verified BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS address_verified_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS location_point GEOGRAPHY(Point, 4326) 
  GENERATED ALWAYS AS (
    CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL 
    THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography 
    ELSE NULL END
  ) STORED;

-- 3. listings
ALTER TABLE public.listings
ADD COLUMN IF NOT EXISTS formatted_address TEXT,
ADD COLUMN IF NOT EXISTS place_id TEXT,
ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7) CHECK (latitude IS NULL OR (latitude BETWEEN -90.0 AND 90.0)),
ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7) CHECK (longitude IS NULL OR (longitude BETWEEN -180.0 AND 180.0)),
ADD COLUMN IF NOT EXISTS locality TEXT,
ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20),
ADD COLUMN IF NOT EXISTS unit_number TEXT,
ADD COLUMN IF NOT EXISTS building_name TEXT,
ADD COLUMN IF NOT EXISTS landmark TEXT,
ADD COLUMN IF NOT EXISTS map_url TEXT,
ADD COLUMN IF NOT EXISTS address_source VARCHAR(50) DEFAULT 'manual',
ADD COLUMN IF NOT EXISTS trust_level VARCHAR(30) DEFAULT 'UNVERIFIED',
ADD COLUMN IF NOT EXISTS accuracy_meters NUMERIC(8,2),
ADD COLUMN IF NOT EXISTS is_address_verified BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS address_verified_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS location_point GEOGRAPHY(Point, 4326) 
  GENERATED ALWAYS AS (
    CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL 
    THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography 
    ELSE NULL END
  ) STORED;

-- 4. owner_kyc_applications
ALTER TABLE public.owner_kyc_applications
ADD COLUMN IF NOT EXISTS formatted_address TEXT,
ADD COLUMN IF NOT EXISTS place_id TEXT,
ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7) CHECK (latitude IS NULL OR (latitude BETWEEN -90.0 AND 90.0)),
ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7) CHECK (longitude IS NULL OR (longitude BETWEEN -180.0 AND 180.0)),
ADD COLUMN IF NOT EXISTS locality TEXT,
ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20),
ADD COLUMN IF NOT EXISTS unit_number TEXT,
ADD COLUMN IF NOT EXISTS building_name TEXT,
ADD COLUMN IF NOT EXISTS landmark TEXT,
ADD COLUMN IF NOT EXISTS map_url TEXT,
ADD COLUMN IF NOT EXISTS address_source VARCHAR(50) DEFAULT 'manual',
ADD COLUMN IF NOT EXISTS trust_level VARCHAR(30) DEFAULT 'UNVERIFIED',
ADD COLUMN IF NOT EXISTS accuracy_meters NUMERIC(8,2),
ADD COLUMN IF NOT EXISTS is_address_verified BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS address_verified_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS location_point GEOGRAPHY(Point, 4326) 
  GENERATED ALWAYS AS (
    CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL 
    THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography 
    ELSE NULL END
  ) STORED;

-- 5. Spatial Indexes for High-Performance Radial Search
CREATE INDEX IF NOT EXISTS idx_listings_location_point ON public.listings USING GIST(location_point);
CREATE INDEX IF NOT EXISTS idx_user_profiles_location_point ON public.user_profiles USING GIST(location_point);
CREATE INDEX IF NOT EXISTS idx_owner_kyc_location_point ON public.owner_kyc_applications USING GIST(location_point);

-- 6. Trigger: Automatic Dual-Write Sync for Legacy Columns (Zero Drift)
CREATE OR REPLACE FUNCTION sync_legacy_address_columns()
RETURNS TRIGGER AS $$
BEGIN
  -- Sync user_profiles legacy fields
  IF TG_TABLE_NAME = 'user_profiles' THEN
    IF NEW.formatted_address IS NOT NULL AND (NEW.address IS NULL OR NEW.address = '') THEN
      NEW.address := COALESCE(NEW.unit_number || ', ', '') || COALESCE(NEW.building_name || ', ', '') || NEW.formatted_address;
    END IF;
    IF NEW.postal_code IS NOT NULL AND (NEW.pincode IS NULL OR NEW.pincode = '') THEN
      NEW.pincode := NEW.postal_code;
    END IF;
  END IF;

  -- Sync listings legacy fields
  IF TG_TABLE_NAME = 'listings' THEN
    IF NEW.locality IS NOT NULL AND (NEW.location IS NULL OR NEW.location = '') THEN
      NEW.location := NEW.locality;
    ELSIF NEW.formatted_address IS NOT NULL AND (NEW.location IS NULL OR NEW.location = '') THEN
      NEW.location := NEW.formatted_address;
    END IF;
  END IF;

  -- Sync owner_kyc_applications legacy fields
  IF TG_TABLE_NAME = 'owner_kyc_applications' THEN
    IF NEW.formatted_address IS NOT NULL AND (NEW.store_address_line1 IS NULL OR NEW.store_address_line1 = '') THEN
      NEW.store_address_line1 := COALESCE(NEW.unit_number || ', ', '') || COALESCE(NEW.building_name || ', ', '') || NEW.formatted_address;
    END IF;
    IF NEW.postal_code IS NOT NULL AND (NEW.store_pincode IS NULL OR NEW.store_pincode = '') THEN
      NEW.store_pincode := NEW.postal_code;
    END IF;
  END IF;

  -- Auto-timestamp verification transitions
  IF NEW.is_address_verified = TRUE AND (OLD IS NULL OR OLD.is_address_verified IS NULL OR OLD.is_address_verified = FALSE) THEN
    NEW.address_verified_at := NOW();
  ELSIF NEW.is_address_verified = FALSE THEN
    NEW.trust_level := 'UNVERIFIED';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_user_profiles_address ON public.user_profiles;
CREATE TRIGGER trg_sync_user_profiles_address
BEFORE INSERT OR UPDATE ON public.user_profiles
FOR EACH ROW EXECUTE FUNCTION sync_legacy_address_columns();

DROP TRIGGER IF EXISTS trg_sync_listings_address ON public.listings;
CREATE TRIGGER trg_sync_listings_address
BEFORE INSERT OR UPDATE ON public.listings
FOR EACH ROW EXECUTE FUNCTION sync_legacy_address_columns();

DROP TRIGGER IF EXISTS trg_sync_owner_kyc_address ON public.owner_kyc_applications;
CREATE TRIGGER trg_sync_owner_kyc_address
BEFORE INSERT OR UPDATE ON public.owner_kyc_applications
FOR EACH ROW EXECUTE FUNCTION sync_legacy_address_columns();
