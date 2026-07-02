-- 1. Enable PostGIS extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- 2. Add point geometry column computed from latitude and longitude
ALTER TABLE public.listings 
  ADD COLUMN IF NOT EXISTS geom GEOMETRY(Point, 4326);

-- 3. Create spatial GIST index
CREATE INDEX IF NOT EXISTS idx_listings_geom ON public.listings USING GIST(geom);

-- 4. Update existing listings populated with lat/lng
UPDATE public.listings 
SET geom = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)
WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND geom IS NULL;

-- 5. Create trigger function to keep geom column updated automatically
CREATE OR REPLACE FUNCTION public.update_listing_geom()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL THEN
    NEW.geom := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326);
  ELSE
    NEW.geom := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_update_listing_geom ON public.listings;
CREATE TRIGGER trg_update_listing_geom
  BEFORE INSERT OR UPDATE OF latitude, longitude ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.update_listing_geom();

-- 6. Define nearby search function search_listings_nearby
CREATE OR REPLACE FUNCTION public.search_listings_nearby(
  p_latitude NUMERIC,
  p_longitude NUMERIC,
  p_radius_meters NUMERIC,
  p_limit INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  owner_id UUID,
  title VARCHAR,
  description TEXT,
  category VARCHAR,
  type VARCHAR,
  price_per_day NUMERIC,
  security_deposit NUMERIC,
  location VARCHAR,
  city VARCHAR,
  state VARCHAR,
  latitude NUMERIC,
  longitude NUMERIC,
  specifications JSONB,
  images JSONB,
  is_available BOOLEAN,
  is_published BOOLEAN,
  total_ratings NUMERIC,
  rating_count INTEGER,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  distance_meters DOUBLE PRECISION
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    l.id,
    l.owner_id,
    l.title,
    l.description,
    l.category,
    l.type,
    l.price_per_day,
    l.security_deposit,
    l.location,
    l.city,
    l.state,
    l.latitude,
    l.longitude,
    l.specifications,
    l.images,
    l.is_available,
    l.is_published,
    l.total_ratings,
    l.rating_count,
    l.created_at,
    l.updated_at,
    ST_Distance(
      l.geom, 
      ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography
    ) AS distance_meters
  FROM public.listings l
  WHERE l.is_published = true 
    AND l.is_available = true
    AND ST_DWithin(
      l.geom, 
      ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography, 
      p_radius_meters
    )
  ORDER BY distance_meters ASC
  LIMIT p_limit
  OFFSET p_offset;
END;
$$;
