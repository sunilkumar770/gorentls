-- =============================================================================
-- Migration #131: Track 5.1 Security Hardening (IDOR, Store Summary & Storage RLS)
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. P0-1: Harden get_owner_inventory(UUID) against cross-owner IDOR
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
    AND (
      auth.role() = 'service_role'
      OR p_owner_id = (SELECT auth.uid())
      OR public.is_admin((SELECT auth.uid()))
    )
  ORDER BY l.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_owner_inventory(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_inventory(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. P0-2: Harden get_public_store_summary(TEXT) against empty-slug wildcard & user enumeration
-- -----------------------------------------------------------------------------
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
        sop.onboarding_status = 'APPROVED'
        OR oka.status = 'APPROVED'
        OR EXISTS (
          SELECT 1 FROM public.listings l
          WHERE l.owner_id = u.id
            AND l.is_published = true
            AND l.status = 'active'
            AND l.deleted_at IS NULL
        )
      )
      AND (
        u.id::text = p_identifier
        OR (
          n.slug_key <> ''
          AND (
            regexp_replace(lower(coalesce(sop.store_slug, '')), '[^a-z0-9]', '', 'g') = n.slug_key
            OR regexp_replace(lower(coalesce(sop.store_display_name, '')), '[^a-z0-9]', '', 'g') = n.slug_key
            OR regexp_replace(lower(coalesce(oka.store_name, '')), '[^a-z0-9]', '', 'g') = n.slug_key
            OR regexp_replace(lower(coalesce(u.full_name, '')), '[^a-z0-9]', '', 'g') = n.slug_key
          )
        )
      )
    ORDER BY
      (sop.onboarding_status = 'APPROVED' OR oka.status = 'APPROVED') DESC NULLS LAST,
      EXISTS (
        SELECT 1 FROM public.listings l
        WHERE l.owner_id = u.id
          AND l.is_published = true
          AND l.status = 'active'
          AND l.deleted_at IS NULL
      ) DESC,
      u.created_at ASC
    LIMIT 1
  )
  SELECT * FROM candidate;
$$;

REVOKE ALL ON FUNCTION public.get_public_store_summary(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_store_summary(TEXT) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. P0-3: Align rentals-evidence UPDATE policy with INSERT folder-scoped checks
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "Booking participants can update rental evidence" ON storage.objects;

    CREATE POLICY "Booking participants can update rental evidence"
      ON storage.objects FOR UPDATE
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
      )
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
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
