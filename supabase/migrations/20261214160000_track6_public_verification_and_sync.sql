-- =============================================================================
-- Migration #132: Track 6 Live Listing Verification Parity & Split-Brain Sync
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Column-restricted public owner/store verification RPC for storefront SSR
--    Replaces direct anon reads against revoked public.users_public without
--    exposing emails, phone numbers, PANs, or unapproved renter/admin accounts.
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
  WHERE u.id = ANY(COALESCE(p_owner_ids, ARRAY[]::UUID[]))
    AND COALESCE(u.is_active, true) = true
    AND (
      sop.onboarding_status = 'APPROVED'
      OR oka.status = 'APPROVED'
      OR up.kyc_status = 'APPROVED'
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
-- 2. Harden get_public_store_summary(TEXT) to prevent stale DRAFT deadlock
--    and recognize verified payout_methods (UPI) alongside owner_payout_accounts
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
        OR up.kyc_status = 'APPROVED'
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
      (sop.onboarding_status = 'APPROVED' OR oka.status = 'APPROVED' OR up.kyc_status = 'APPROVED') DESC NULLS LAST,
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
-- 3. Guard store_onboarding_profiles updates in sync_owner_account_to_profiles()
--    against chk_pan_ciphertext_required on incomplete DRAFT rows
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
  ELSIF NEW.onboarding_status IN ('SUSPENDED', 'REJECTED') AND OLD.onboarding_status IS DISTINCT FROM NEW.onboarding_status THEN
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

-- -----------------------------------------------------------------------------
-- 4. Eliminate stale DRAFT store_onboarding_profiles deadlock in check_listing_kyc_status()
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_kyc TEXT;
  v_store_approved BOOLEAN := FALSE;
BEGIN
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles
  WHERE user_id = NEW.owner_id;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
  ) THEN
    v_store_approved := EXISTS (
      SELECT 1 FROM public.store_onboarding_profiles
      WHERE owner_user_id = NEW.owner_id AND onboarding_status = 'APPROVED'
    );
  END IF;

  IF NOT v_store_approved THEN
    v_store_approved := EXISTS (
      SELECT 1 FROM public.owner_kyc_applications
      WHERE user_id = NEW.owner_id AND status = 'APPROVED'
    ) OR EXISTS (
      SELECT 1 FROM public.owner_accounts
      WHERE user_id = NEW.owner_id AND onboarding_status = 'APPROVED'
    );
  END IF;

  NEW.owner_kyc_eligible := COALESCE(v_kyc = 'APPROVED' AND v_store_approved, false);

  IF TG_OP = 'UPDATE' AND NEW.is_published = false AND NEW.status IN ('PUBLISHED', 'active') AND NOT NEW.owner_kyc_eligible THEN
    NEW.status := 'draft';
  END IF;

  IF (NEW.is_published = true OR NEW.status IN ('PUBLISHED', 'active')) AND NOT NEW.owner_kyc_eligible THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_published := false;
      IF NEW.status IN ('PUBLISHED', 'active') THEN
        NEW.status := 'draft';
      END IF;
    ELSE
      RAISE EXCEPTION 'CANNOT_PUBLISH_UNAPPROVED_OWNER: Owner identity and store onboarding must be approved before publishing listings'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

COMMIT;

NOTIFY pgrst, 'reload schema';
