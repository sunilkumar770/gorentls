-- =============================================================================
-- Migration #133: Track 7 Automated Cross-Layer Contract Audit Hardening
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Harden get_public_listing_owners(UUID[]):
--    - Remove up.kyc_status = 'APPROVED' from WHERE row-eligibility so anon
--      cannot enumerate regular renters who are not approved store owners.
--    - Cap input array length to 100 entries (p_owner_ids[1:100]).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_listing_owners(p_owner_ids UUID[])
RETURNS TABLE (
  owner_id UUID,
  display_name TEXT,
  store_name TEXT,
  store_slug TEXT,
  kyc_verified BOOLEAN,
  payment_verified BOOLEAN,
  payment_status TEXT,
  city TEXT,
  state TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT ON (u.id)
    u.id AS owner_id,
    COALESCE(NULLIF(u.full_name, ''), NULLIF(oka.store_name, ''), 'GoRentls Partner')::TEXT AS display_name,
    COALESCE(NULLIF(sop.store_display_name, ''), NULLIF(oka.store_name, ''), NULLIF(u.full_name, ''), 'GoRentls Partner Store')::TEXT AS store_name,
    NULLIF(sop.store_slug, '')::TEXT AS store_slug,
    (
      COALESCE(sop.onboarding_status, '') = 'APPROVED'
      OR COALESCE(oka.status, '') = 'APPROVED'
      OR COALESCE(up.kyc_status, '') = 'APPROVED'
    ) AS kyc_verified,
    (
      EXISTS (
        SELECT 1 FROM public.owner_payout_accounts opa
        WHERE opa.owner_id = u.id AND opa.status = 'VERIFIED'
      )
      OR EXISTS (
        SELECT 1 FROM public.payout_methods pm
        WHERE pm.user_id = u.id
          AND (pm.verified_at IS NOT NULL OR pm.razorpay_fund_account_id IS NOT NULL)
      )
    ) AS payment_verified,
    COALESCE(
      NULLIF(sop.payment_status, ''),
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.owner_payout_accounts opa
          WHERE opa.owner_id = u.id AND opa.status = 'VERIFIED'
        )
        OR EXISTS (
          SELECT 1 FROM public.payout_methods pm
          WHERE pm.user_id = u.id
            AND (pm.verified_at IS NOT NULL OR pm.razorpay_fund_account_id IS NOT NULL)
        ) THEN 'PAYMENT_ENABLED'
        ELSE 'PAYMENT_DISABLED'
      END
    )::TEXT AS payment_status,
    COALESCE(NULLIF(sop.city, ''), NULLIF(oka.store_city, ''), NULLIF(up.city, ''), 'Hyderabad')::TEXT AS city,
    COALESCE(NULLIF(sop.state_code, ''), NULLIF(oka.store_state, ''), NULLIF(up.state, ''), 'Telangana')::TEXT AS state
  FROM public.users u
  LEFT JOIN public.user_profiles up ON up.user_id = u.id
  LEFT JOIN public.store_onboarding_profiles sop ON sop.owner_user_id = u.id
  LEFT JOIN public.owner_kyc_applications oka ON oka.user_id = u.id
  WHERE u.id = ANY(COALESCE(p_owner_ids[1:100], ARRAY[]::UUID[]))
    AND COALESCE(u.is_active, true) = true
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
  ORDER BY
    u.id,
    (COALESCE(sop.onboarding_status, '') = 'APPROVED') DESC,
    sop.updated_at DESC NULLS LAST,
    (COALESCE(oka.status, '') = 'APPROVED') DESC,
    oka.updated_at DESC NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.get_public_listing_owners(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_listing_owners(UUID[]) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Harden get_public_store_summary(TEXT) WHERE clause against renter enumeration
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
      CASE
        WHEN sop.onboarding_status = 'APPROVED'
          OR oka.status = 'APPROVED'
          OR up.kyc_status = 'APPROVED' THEN 'APPROVED'
        ELSE sop.onboarding_status
      END::TEXT AS onboarding_status,
      COALESCE(
        NULLIF(sop.payment_status, ''),
        CASE
          WHEN EXISTS (
            SELECT 1 FROM public.owner_payout_accounts opa
            WHERE opa.owner_id = u.id AND opa.status = 'VERIFIED'
          )
          OR EXISTS (
            SELECT 1 FROM public.payout_methods pm
            WHERE pm.user_id = u.id
              AND (pm.verified_at IS NOT NULL OR pm.razorpay_fund_account_id IS NOT NULL)
          ) THEN 'PAYMENT_ENABLED'
          ELSE 'PAYMENT_DISABLED'
        END
      )::TEXT AS payment_status,
      (
        sop.onboarding_status = 'APPROVED'
        OR oka.status = 'APPROVED'
        OR up.kyc_status = 'APPROVED'
      ) AS kyc_verified,
      (u.email IS NOT NULL AND u.email <> '') AS email_verified,
      (u.phone IS NOT NULL AND u.phone <> '') AS phone_verified,
      (
        EXISTS (
          SELECT 1 FROM public.owner_payout_accounts opa
          WHERE opa.owner_id = u.id AND opa.status = 'VERIFIED'
        )
        OR EXISTS (
          SELECT 1 FROM public.payout_methods pm
          WHERE pm.user_id = u.id
            AND (pm.verified_at IS NOT NULL OR pm.razorpay_fund_account_id IS NOT NULL)
        )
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
-- 3. Bound get_listing_review_stats(UUID[]) array input size
-- -----------------------------------------------------------------------------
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
      OR COALESCE(r.listing_id, b.listing_id) = ANY(p_listing_ids[1:100])
    )
  GROUP BY COALESCE(r.listing_id, b.listing_id);
$$;

REVOKE ALL ON FUNCTION public.get_listing_review_stats(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_listing_review_stats(UUID[]) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Column-restricted public display name RPC for review cards (replaces
--    direct anon queries on revoked public.users_public in reviews.ts)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_user_display_names(p_user_ids UUID[])
RETURNS TABLE (
  user_id UUID,
  display_name TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    u.id AS user_id,
    COALESCE(NULLIF(u.full_name, ''), 'GoRentls Member')::TEXT AS display_name
  FROM public.users u
  WHERE u.id = ANY(COALESCE(p_user_ids[1:100], ARRAY[]::UUID[]))
    AND COALESCE(u.is_active, true) = true
    AND (
      EXISTS (
        SELECT 1 FROM public.reviews r
        WHERE r.moderation_status = 'APPROVED'
          AND (r.reviewer_id = u.id OR r.reviewee_id = u.id)
      )
      OR EXISTS (
        SELECT 1 FROM public.listings l
        WHERE l.owner_id = u.id
          AND l.is_published = true
          AND l.status = 'active'
          AND l.deleted_at IS NULL
      )
    );
$$;

REVOKE ALL ON FUNCTION public.get_public_user_display_names(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_user_display_names(UUID[]) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Guard OLD.* in sync_owner_account_to_profiles() against TG_OP = 'INSERT'
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_owner_account_to_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.onboarding_status = 'APPROVED' AND (TG_OP = 'INSERT' OR OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status) THEN
    UPDATE public.user_profiles
    SET kyc_status = 'APPROVED', updated_at = NOW()
    WHERE user_id = NEW.user_id AND kyc_status IS DISTINCT FROM 'APPROVED';

    UPDATE public.store_onboarding_profiles
    SET onboarding_status = 'APPROVED',
        vehicle_gate_status = 'APPROVED',
        listing_gate_status = 'PUBLISHED',
        updated_at = NOW()
    WHERE owner_user_id = NEW.user_id
      AND onboarding_status IS DISTINCT FROM 'APPROVED'
      AND pan_ciphertext IS NOT NULL
      AND pan_hash IS NOT NULL
      AND pan_last4 IS NOT NULL;
  ELSIF NEW.onboarding_status IN ('SUSPENDED', 'REJECTED') AND (TG_OP = 'INSERT' OR OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status) THEN
    UPDATE public.user_profiles
    SET kyc_status = 'REJECTED', updated_at = NOW()
    WHERE user_id = NEW.user_id AND kyc_status IS DISTINCT FROM 'REJECTED';

    UPDATE public.store_onboarding_profiles
    SET onboarding_status = 'REJECTED',
        vehicle_gate_status = 'REJECTED',
        listing_gate_status = 'DRAFT',
        updated_at = NOW()
    WHERE owner_user_id = NEW.user_id
      AND onboarding_status IS DISTINCT FROM 'REJECTED'
      AND pan_ciphertext IS NOT NULL
      AND pan_hash IS NOT NULL
      AND pan_last4 IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
