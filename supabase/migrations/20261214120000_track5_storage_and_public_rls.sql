-- =============================================================================
-- Migration #130: Track 5 Storage RLS, Owner Inventory RPC & Public Read Parity
-- =============================================================================

BEGIN;

-- Ensure reviews schema supports both legacy and canonical text/ownership columns
ALTER TABLE IF EXISTS public.reviews
  ADD COLUMN IF NOT EXISTS listing_id UUID,
  ADD COLUMN IF NOT EXISTS owner_id UUID,
  ADD COLUMN IF NOT EXISTS comment TEXT,
  ADD COLUMN IF NOT EXISTS review_text TEXT;

-- -----------------------------------------------------------------------------
-- 1. Fix get_owner_inventory(UUID) to include verification_status & spec columns
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_owner_inventory(UUID);

CREATE OR REPLACE FUNCTION public.get_owner_inventory(p_owner_id UUID)
RETURNS TABLE (
  id UUID,
  owner_id UUID,
  title TEXT,
  description TEXT,
  category TEXT,
  subcategory TEXT,
  price_per_day NUMERIC,
  security_deposit NUMERIC,
  location TEXT,
  city TEXT,
  state TEXT,
  images JSONB,
  is_available BOOLEAN,
  is_published BOOLEAN,
  status TEXT,
  is_bookable BOOLEAN,
  verification_status TEXT,
  previous_status TEXT,
  vehicle_subtype TEXT,
  seating_capacity INT,
  has_ac BOOLEAN,
  driver_option TEXT,
  daily_km_limit INT,
  extra_km_rate NUMERIC,
  fuel_type TEXT,
  transmission TEXT,
  registration_number TEXT,
  permit_type TEXT,
  permit_expiry TIMESTAMPTZ,
  insurance_expiry TIMESTAMPTZ,
  fitness_expiry TIMESTAMPTZ,
  advance_pct NUMERIC,
  min_rental_days INT,
  self_drive_rate_paise BIGINT,
  with_driver_rate_paise BIGINT,
  deposit_paise BIGINT,
  map_url TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  formatted_address TEXT,
  place_id TEXT,
  locality TEXT,
  postal_code TEXT,
  landmark TEXT,
  address_source TEXT,
  is_address_verified BOOLEAN,
  archived_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  next_booking_date DATE,
  has_future_bookings BOOLEAN,
  offers_self_drive BOOLEAN,
  offers_with_driver BOOLEAN,
  self_drive_price_per_day NUMERIC,
  with_driver_price_per_day NUMERIC,
  driver_notes TEXT,
  fleet_total_units INT,
  fleet_active_units INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    l.id,
    l.owner_id,
    l.title::TEXT,
    l.description::TEXT,
    l.category::TEXT,
    l.type::TEXT AS subcategory,
    l.price_per_day::NUMERIC,
    l.security_deposit::NUMERIC,
    l.location::TEXT,
    l.city::TEXT,
    l.state::TEXT,
    l.images,
    l.is_available,
    l.is_published,
    l.status::TEXT,
    l.is_bookable,
    l.verification_status::TEXT,
    l.previous_status::TEXT,
    l.vehicle_subtype::TEXT,
    l.seating_capacity::INT,
    l.has_ac,
    l.driver_option::TEXT,
    l.daily_km_limit::INT,
    l.extra_km_rate::NUMERIC,
    l.fuel_type::TEXT,
    l.transmission::TEXT,
    l.registration_number::TEXT,
    l.permit_type::TEXT,
    l.permit_expiry,
    l.insurance_expiry,
    l.fitness_expiry,
    COALESCE(l.advance_pct, 0.20)::NUMERIC AS advance_pct,
    COALESCE(l.min_rental_days, 1)::INT AS min_rental_days,
    l.self_drive_rate_paise::BIGINT,
    l.with_driver_rate_paise::BIGINT,
    l.deposit_paise::BIGINT,
    l.map_url::TEXT,
    l.latitude::DOUBLE PRECISION,
    l.longitude::DOUBLE PRECISION,
    l.formatted_address::TEXT,
    l.place_id::TEXT,
    l.locality::TEXT,
    l.postal_code::TEXT,
    l.landmark::TEXT,
    l.address_source::TEXT,
    COALESCE(l.is_address_verified, false) AS is_address_verified,
    l.archived_at,
    l.deleted_at,
    l.created_at,
    l.updated_at,
    (
      SELECT MIN(b.start_date)
      FROM public.bookings b
      WHERE b.listing_id = l.id
        AND b.status IN ('CONFIRMED', 'IN_USE', 'IN_PROGRESS', 'RETURNED')
        AND b.end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE
    ) AS next_booking_date,
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.listing_id = l.id
        AND b.status IN ('CONFIRMED', 'IN_USE', 'IN_PROGRESS', 'RETURNED')
        AND b.end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE
    ) AS has_future_bookings,
    COALESCE(l.offers_self_drive, false) AS offers_self_drive,
    COALESCE(l.offers_with_driver, false) AS offers_with_driver,
    l.self_drive_price_per_day::NUMERIC,
    l.with_driver_price_per_day::NUMERIC,
    l.driver_notes::TEXT,
    COALESCE(l.fleet_total_units, 1)::INT AS fleet_total_units,
    COALESCE(l.fleet_active_units, 1)::INT AS fleet_active_units
  FROM public.listings l
  WHERE l.owner_id = p_owner_id
    AND l.status <> 'deleted'
    AND l.deleted_at IS NULL
  ORDER BY l.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_owner_inventory(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_owner_inventory(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Public-safe SECURITY DEFINER readers keeping security_invoker views intact
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_store_directory()
RETURNS TABLE (
  store_id UUID,
  owner_user_id UUID,
  store_slug TEXT,
  store_display_name TEXT,
  city TEXT,
  state_code TEXT,
  pincode TEXT,
  inventory_category TEXT,
  onboarding_status TEXT,
  vehicle_gate_status TEXT,
  listing_gate_status TEXT,
  payment_status TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    sop.store_id,
    sop.owner_user_id,
    sop.store_slug::TEXT,
    sop.store_display_name::TEXT,
    sop.city::TEXT,
    sop.state_code::TEXT,
    sop.pincode::TEXT,
    sop.inventory_category::TEXT,
    sop.onboarding_status::TEXT,
    sop.vehicle_gate_status::TEXT,
    sop.listing_gate_status::TEXT,
    sop.payment_status::TEXT,
    sop.created_at,
    sop.updated_at
  FROM public.store_onboarding_profiles sop
  WHERE sop.onboarding_status = 'APPROVED';
$$;

REVOKE ALL ON FUNCTION public.get_public_store_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_store_directory() TO anon, authenticated, service_role;

DROP VIEW IF EXISTS public.v_public_store_directory CASCADE;
CREATE VIEW public.v_public_store_directory
WITH (security_invoker = true) AS
SELECT * FROM public.get_public_store_directory();

GRANT SELECT ON public.v_public_store_directory TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_store_public_ratings()
RETURNS TABLE (
  user_id UUID,
  store_name TEXT,
  store_type TEXT,
  google_rating NUMERIC,
  google_review_count INTEGER,
  google_business_url TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    oka.user_id,
    oka.store_name::TEXT,
    oka.store_type::TEXT,
    oka.google_rating::NUMERIC,
    COALESCE(oka.google_review_count, 0)::INTEGER AS google_review_count,
    oka.google_business_url::TEXT
  FROM public.owner_kyc_applications oka
  WHERE oka.status = 'APPROVED';
$$;

REVOKE ALL ON FUNCTION public.get_store_public_ratings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_store_public_ratings() TO anon, authenticated, service_role;

DROP VIEW IF EXISTS public.store_public_ratings CASCADE;
CREATE VIEW public.store_public_ratings
WITH (security_invoker = true) AS
SELECT * FROM public.get_store_public_ratings();

GRANT SELECT ON public.store_public_ratings TO anon, authenticated, service_role;

-- Safe non-PII Store Profile lookup by UUID or slug (anon + renters)
CREATE OR REPLACE FUNCTION public.get_public_store_summary(p_identifier TEXT)
RETURNS TABLE (
  owner_user_id UUID,
  store_slug TEXT,
  store_name TEXT,
  city TEXT,
  state TEXT,
  onboarding_status TEXT,
  payment_status TEXT,
  kyc_verified BOOLEAN,
  email_verified BOOLEAN,
  phone_verified BOOLEAN,
  payment_verified BOOLEAN,
  google_rating NUMERIC,
  google_review_count INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH normalized AS (
    SELECT regexp_replace(lower(coalesce(p_identifier, '')), '[^a-z0-9]', '', 'g') AS slug_key
  ),
  candidate AS (
    SELECT
      u.id AS owner_user_id,
      sop.store_slug::TEXT AS store_slug,
      COALESCE(NULLIF(sop.store_display_name, ''), NULLIF(oka.store_name, ''), NULLIF(u.full_name, ''), 'GoRentls Partner Store')::TEXT AS store_name,
      COALESCE(NULLIF(sop.city, ''), NULLIF(oka.store_city, ''), up.city, 'Hyderabad')::TEXT AS city,
      COALESCE(NULLIF(sop.state_code, ''), NULLIF(oka.store_state, ''), up.state, 'Telangana')::TEXT AS state,
      COALESCE(sop.onboarding_status, CASE WHEN oka.status = 'APPROVED' THEN 'APPROVED' ELSE NULL END)::TEXT AS onboarding_status,
      COALESCE(sop.payment_status, 'PAYMENT_DISABLED')::TEXT AS payment_status,
      (
        sop.onboarding_status = 'APPROVED'
        OR oka.status = 'APPROVED'
        OR up.kyc_status = 'APPROVED'
      ) AS kyc_verified,
      (u.email IS NOT NULL AND u.email <> '') AS email_verified,
      (u.phone IS NOT NULL AND u.phone <> '') AS phone_verified,
      EXISTS (
        SELECT 1 FROM public.owner_payout_accounts opa
        WHERE opa.owner_id = u.id AND opa.status = 'VERIFIED'
      ) AS payment_verified,
      oka.google_rating::NUMERIC AS google_rating,
      COALESCE(oka.google_review_count, 0)::INTEGER AS google_review_count
    FROM public.users u
    LEFT JOIN public.user_profiles up ON up.user_id = u.id
    LEFT JOIN public.store_onboarding_profiles sop ON sop.owner_user_id = u.id
    LEFT JOIN public.owner_kyc_applications oka ON oka.user_id = u.id
    CROSS JOIN normalized n
    WHERE COALESCE(u.is_active, true) = true
      AND (
        u.id::text = p_identifier
        OR regexp_replace(lower(coalesce(sop.store_slug, '')), '[^a-z0-9]', '', 'g') = n.slug_key
        OR regexp_replace(lower(coalesce(sop.store_display_name, '')), '[^a-z0-9]', '', 'g') = n.slug_key
        OR regexp_replace(lower(coalesce(oka.store_name, '')), '[^a-z0-9]', '', 'g') = n.slug_key
        OR regexp_replace(lower(coalesce(u.full_name, '')), '[^a-z0-9]', '', 'g') = n.slug_key
      )
    ORDER BY
      (sop.onboarding_status = 'APPROVED' OR oka.status = 'APPROVED') DESC NULLS LAST,
      EXISTS (
        SELECT 1 FROM public.listings l
        WHERE l.owner_id = u.id AND l.is_published = true AND l.status = 'active'
      ) DESC,
      u.created_at ASC
    LIMIT 1
  )
  SELECT * FROM candidate;
$$;

REVOKE ALL ON FUNCTION public.get_public_store_summary(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_store_summary(TEXT) TO anon, authenticated, service_role;

-- Safe non-PII Public Review Stats RPC
CREATE OR REPLACE FUNCTION public.get_listing_review_stats(p_listing_ids UUID[] DEFAULT NULL)
RETURNS TABLE (
  listing_id UUID,
  review_count INTEGER,
  total_rating NUMERIC,
  avg_rating NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    COALESCE(r.listing_id, b.listing_id) AS listing_id,
    COUNT(r.id)::INTEGER AS review_count,
    COALESCE(SUM(r.rating), 0)::NUMERIC AS total_rating,
    ROUND(AVG(r.rating)::NUMERIC, 1) AS avg_rating
  FROM public.reviews r
  LEFT JOIN public.bookings b ON b.id = r.booking_id
  WHERE r.moderation_status = 'APPROVED'
    AND COALESCE(r.listing_id, b.listing_id) IS NOT NULL
    AND (
      p_listing_ids IS NULL
      OR COALESCE(r.listing_id, b.listing_id) = ANY(p_listing_ids)
    )
  GROUP BY COALESCE(r.listing_id, b.listing_id);
$$;

REVOKE ALL ON FUNCTION public.get_listing_review_stats(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_listing_review_stats(UUID[]) TO anon, authenticated, service_role;

-- Safe non-PII Public Approved Reviews Reader (listing / owner / homepage)
CREATE OR REPLACE FUNCTION public.get_public_reviews(
  p_listing_id UUID DEFAULT NULL,
  p_owner_id UUID DEFAULT NULL,
  p_rating_filter INT DEFAULT NULL,
  p_min_rating INT DEFAULT NULL,
  p_limit INT DEFAULT 20,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  listing_id UUID,
  listing_title TEXT,
  booking_id UUID,
  owner_id UUID,
  reviewer_id UUID,
  reviewee_id UUID,
  rating NUMERIC,
  comment TEXT,
  review_text TEXT,
  moderation_status TEXT,
  created_at TIMESTAMPTZ,
  reviewer_name TEXT,
  reviewee_name TEXT,
  total_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    r.id,
    COALESCE(r.listing_id, b.listing_id) AS listing_id,
    l.title::TEXT AS listing_title,
    r.booking_id,
    COALESCE(r.owner_id, r.reviewee_id, l.owner_id) AS owner_id,
    r.reviewer_id,
    COALESCE(r.reviewee_id, r.owner_id, l.owner_id) AS reviewee_id,
    r.rating::NUMERIC,
    COALESCE(NULLIF(r.comment, ''), r.review_text, '')::TEXT AS comment,
    COALESCE(NULLIF(r.review_text, ''), r.comment, '')::TEXT AS review_text,
    r.moderation_status::TEXT,
    r.created_at,
    COALESCE(NULLIF(rev_u.full_name, ''), 'Verified Renter')::TEXT AS reviewer_name,
    COALESCE(NULLIF(own_u.full_name, ''), 'Verified Owner')::TEXT AS reviewee_name,
    COUNT(*) OVER() AS total_count
  FROM public.reviews r
  LEFT JOIN public.bookings b ON b.id = r.booking_id
  LEFT JOIN public.listings l ON l.id = COALESCE(r.listing_id, b.listing_id)
  LEFT JOIN public.users rev_u ON rev_u.id = r.reviewer_id
  LEFT JOIN public.users own_u ON own_u.id = COALESCE(r.reviewee_id, r.owner_id, l.owner_id)
  WHERE r.moderation_status = 'APPROVED'
    AND (p_listing_id IS NULL OR COALESCE(r.listing_id, b.listing_id) = p_listing_id)
    AND (p_owner_id IS NULL OR COALESCE(r.reviewee_id, r.owner_id, l.owner_id) = p_owner_id)
    AND (
      p_rating_filter IS NULL
      OR (p_rating_filter = 3 AND r.rating <= 3)
      OR (p_rating_filter <> 3 AND r.rating = p_rating_filter)
    )
    AND (p_min_rating IS NULL OR r.rating >= p_min_rating)
  ORDER BY r.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

REVOKE ALL ON FUNCTION public.get_public_reviews(UUID, UUID, INT, INT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_reviews(UUID, UUID, INT, INT, INT, INT) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Storage Buckets & RLS Hardening (rentals-evidence, gorentals-assets, invoices, kyc)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    -- Keep rentals-evidence strictly private (5MB, JPEG/PNG/WebP)
    UPDATE storage.buckets
    SET public = false,
        file_size_limit = 5242880,
        allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
    WHERE id = 'rentals-evidence';

    -- Align kyc-documents-private size limit with 10MB client cap
    UPDATE storage.buckets
    SET file_size_limit = 10485760
    WHERE id = 'kyc-documents-private';

    -- Create public gorentals-assets bucket for user avatars / public UI assets
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'gorentals-assets',
      'gorentals-assets',
      true,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO NOTHING;

    -- Create private invoices bucket for server-generated PDF receipts
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'invoices',
      'invoices',
      false,
      10485760,
      ARRAY['application/pdf']
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    -- Drop stale overly-permissive policy if still present
    DROP POLICY IF EXISTS "Users can manage own evidence" ON storage.objects;
    DROP POLICY IF EXISTS "Booking participants can view rental evidence" ON storage.objects;
    DROP POLICY IF EXISTS "Booking participants can upload rental evidence" ON storage.objects;
    DROP POLICY IF EXISTS "Booking participants can update rental evidence" ON storage.objects;

    -- Multi-format rentals-evidence SELECT policy:
    -- Supports {auth.uid()}/..., {bookingId}/{type}/..., and {storeId}/{bookingId}/...
    CREATE POLICY "Booking participants can view rental evidence"
      ON storage.objects FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'rentals-evidence'
        AND (
          public.is_admin((SELECT auth.uid()))
          OR (storage.foldername(name))[1] = ((SELECT auth.uid()))::text
          OR EXISTS (
            SELECT 1 FROM public.bookings b
            JOIN public.listings l ON l.id = b.listing_id
            WHERE (
              b.id::text = (storage.foldername(name))[1]
              OR b.id::text = (storage.foldername(name))[2]
            )
              AND (
                b.renter_id = (SELECT auth.uid())
                OR l.owner_id = (SELECT auth.uid())
              )
          )
          OR EXISTS (
            SELECT 1 FROM public.vehicle_bookings vb
            JOIN public.store_onboarding_profiles sop ON sop.store_id = vb.store_id
            WHERE (
              vb.id::text = (storage.foldername(name))[1]
              OR (
                vb.store_id::text = (storage.foldername(name))[1]
                AND vb.id::text = (storage.foldername(name))[2]
              )
            )
              AND (
                vb.renter_id = (SELECT auth.uid())
                OR sop.owner_user_id = (SELECT auth.uid())
                OR EXISTS (
                  SELECT 1 FROM public.user_profiles up
                  WHERE up.id = vb.renter_id AND up.user_id = (SELECT auth.uid())
                )
              )
          )
        )
      );

    -- Multi-format rentals-evidence INSERT policy
    CREATE POLICY "Booking participants can upload rental evidence"
      ON storage.objects FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'rentals-evidence'
        AND (
          public.is_admin((SELECT auth.uid()))
          OR (storage.foldername(name))[1] = ((SELECT auth.uid()))::text
          OR EXISTS (
            SELECT 1 FROM public.bookings b
            JOIN public.listings l ON l.id = b.listing_id
            WHERE (
              b.id::text = (storage.foldername(name))[1]
              OR b.id::text = (storage.foldername(name))[2]
            )
              AND (
                b.renter_id = (SELECT auth.uid())
                OR l.owner_id = (SELECT auth.uid())
              )
          )
          OR EXISTS (
            SELECT 1 FROM public.vehicle_bookings vb
            JOIN public.store_onboarding_profiles sop ON sop.store_id = vb.store_id
            WHERE (
              vb.id::text = (storage.foldername(name))[1]
              OR (
                vb.store_id::text = (storage.foldername(name))[1]
                AND vb.id::text = (storage.foldername(name))[2]
              )
            )
              AND (
                vb.renter_id = (SELECT auth.uid())
                OR sop.owner_user_id = (SELECT auth.uid())
                OR EXISTS (
                  SELECT 1 FROM public.user_profiles up
                  WHERE up.id = vb.renter_id AND up.user_id = (SELECT auth.uid())
                )
              )
          )
        )
      );

    -- Missing UPDATE policy for upsert: true uploads to rentals-evidence
    CREATE POLICY "Booking participants can update rental evidence"
      ON storage.objects FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'rentals-evidence'
        AND (
          public.is_admin((SELECT auth.uid()))
          OR owner = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1 FROM public.bookings b
            JOIN public.listings l ON l.id = b.listing_id
            WHERE (
              b.id::text = (storage.foldername(name))[1]
              OR b.id::text = (storage.foldername(name))[2]
            )
              AND (
                b.renter_id = (SELECT auth.uid())
                OR l.owner_id = (SELECT auth.uid())
              )
          )
        )
      )
      WITH CHECK (
        bucket_id = 'rentals-evidence'
        AND (
          public.is_admin((SELECT auth.uid()))
          OR owner = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1 FROM public.bookings b
            JOIN public.listings l ON l.id = b.listing_id
            WHERE (
              b.id::text = (storage.foldername(name))[1]
              OR b.id::text = (storage.foldername(name))[2]
            )
              AND (
                b.renter_id = (SELECT auth.uid())
                OR l.owner_id = (SELECT auth.uid())
              )
          )
        )
      );

    -- gorentals-assets avatar policies
    DROP POLICY IF EXISTS "Public read for gorentals-assets" ON storage.objects;
    DROP POLICY IF EXISTS "Users upload own avatar in gorentals-assets" ON storage.objects;
    DROP POLICY IF EXISTS "Users update own avatar in gorentals-assets" ON storage.objects;
    DROP POLICY IF EXISTS "Users delete own avatar in gorentals-assets" ON storage.objects;

    CREATE POLICY "Public read for gorentals-assets"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'gorentals-assets');

    CREATE POLICY "Users upload own avatar in gorentals-assets"
      ON storage.objects FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'gorentals-assets'
        AND (storage.foldername(name))[1] = 'avatars'
        AND (storage.foldername(name))[2] = ((SELECT auth.uid()))::text
      );

    CREATE POLICY "Users update own avatar in gorentals-assets"
      ON storage.objects FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'gorentals-assets'
        AND (storage.foldername(name))[1] = 'avatars'
        AND (storage.foldername(name))[2] = ((SELECT auth.uid()))::text
      )
      WITH CHECK (
        bucket_id = 'gorentals-assets'
        AND (storage.foldername(name))[1] = 'avatars'
        AND (storage.foldername(name))[2] = ((SELECT auth.uid()))::text
      );

    CREATE POLICY "Users delete own avatar in gorentals-assets"
      ON storage.objects FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'gorentals-assets'
        AND (storage.foldername(name))[1] = 'avatars'
        AND (storage.foldername(name))[2] = ((SELECT auth.uid()))::text
      );

    -- Admin SELECT policy for kyc-documents-private
    DROP POLICY IF EXISTS "Admins can view private KYC documents" ON storage.objects;
    CREATE POLICY "Admins can view private KYC documents"
      ON storage.objects FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'kyc-documents-private'
        AND public.is_admin((SELECT auth.uid()))
      );
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
