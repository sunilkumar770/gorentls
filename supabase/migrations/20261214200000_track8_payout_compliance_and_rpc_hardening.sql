-- =============================================================================
-- Migration #134: Track 8 Payout Security, Fail-Closed KYC Triggers & RPC Fixes
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Protect public.payout_methods verification columns (P0)
--    Ensure uq_payout_methods_user UNIQUE (user_id) and widen upi_id regex
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_con RECORD;
BEGIN
  IF to_regclass('public.payout_methods') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'uq_payout_methods_user'
    ) THEN
      ALTER TABLE public.payout_methods
        ADD CONSTRAINT uq_payout_methods_user UNIQUE (user_id);
    END IF;

    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'payout_methods'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%upi_id%'
    LOOP
      EXECUTE format('ALTER TABLE public.payout_methods DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.payout_methods
      ADD CONSTRAINT payout_methods_upi_id_check
      CHECK (upi_id ~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9]{2,64}$');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.protect_payout_methods_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_privileged BOOLEAN;
BEGIN
  v_is_privileged := (
    COALESCE(auth.role(), '') = 'service_role'
    OR public.is_admin((SELECT auth.uid()))
  );

  IF NOT v_is_privileged THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.verified_at IS NOT NULL OR NEW.razorpay_fund_account_id IS NOT NULL THEN
        RAISE EXCEPTION 'Forbidden: payout_methods verification fields require service_role or admin'
          USING ERRCODE = '42501';
      END IF;
      NEW.verified_at := NULL;
      NEW.razorpay_fund_account_id := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.verified_at IS DISTINCT FROM OLD.verified_at
         OR NEW.razorpay_fund_account_id IS DISTINCT FROM OLD.razorpay_fund_account_id THEN
        RAISE EXCEPTION 'Forbidden: payout_methods verification fields require service_role or admin'
          USING ERRCODE = '42501';
      END IF;
      NEW.verified_at := OLD.verified_at;
      NEW.razorpay_fund_account_id := OLD.razorpay_fund_account_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_payout_methods_verification() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.protect_payout_methods_verification() TO service_role;

DROP TRIGGER IF EXISTS trg_protect_payout_methods_verification ON public.payout_methods;
CREATE TRIGGER trg_protect_payout_methods_verification
  BEFORE INSERT OR UPDATE ON public.payout_methods
  FOR EACH ROW EXECUTE FUNCTION public.protect_payout_methods_verification();

-- -----------------------------------------------------------------------------
-- 2. Fail-Closed check_listing_kyc_status() & sync_owner_account_to_profiles()
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_kyc TEXT;
  v_store_count INTEGER := 0;
  v_store_approved BOOLEAN := FALSE;
  v_store_blocked BOOLEAN := FALSE;
  v_store_fallback_eligible BOOLEAN := FALSE;
  v_app_blocked BOOLEAN := FALSE;
BEGIN
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles
  WHERE user_id = NEW.owner_id;

  SELECT EXISTS (
    SELECT 1 FROM public.owner_kyc_applications
    WHERE user_id = NEW.owner_id AND status IN ('REJECTED', 'SUSPENDED')
  ) INTO v_app_blocked;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'store_onboarding_profiles'
  ) THEN
    SELECT
      COUNT(*),
      COALESCE(bool_and(onboarding_status = 'APPROVED'), false),
      COALESCE(bool_or(onboarding_status IN ('REJECTED', 'SUSPENDED', 'CHANGES_REQUESTED')), false),
      COALESCE(bool_and(onboarding_status IN ('DRAFT', 'NOT_STARTED', 'PENDING')), false)
    INTO v_store_count, v_store_approved, v_store_blocked, v_store_fallback_eligible
    FROM public.store_onboarding_profiles
    WHERE owner_user_id = NEW.owner_id;
  END IF;

  IF v_store_blocked OR v_app_blocked OR COALESCE(v_kyc, '') IN ('REJECTED', 'SUSPENDED') THEN
    v_store_approved := FALSE;
  ELSIF v_store_count = 0 OR v_store_fallback_eligible THEN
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

    UPDATE public.owner_kyc_applications
    SET status = 'REJECTED', updated_at = NOW()
    WHERE user_id = NEW.user_id AND status IS DISTINCT FROM 'REJECTED';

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
-- 3. Fix Public RPC Logic Bugs (payment_status short-circuit, pm.is_primary,
--    full state preference, kyc_verified 3VL, get_listing_review_stats empty cap)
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
          AND pm.is_primary = true
          AND (pm.verified_at IS NOT NULL OR pm.razorpay_fund_account_id IS NOT NULL)
      )
    ) AS payment_verified,
    CASE
      WHEN sop.payment_status IN ('PAYMENT_ENABLED', 'PILOT_ENABLED')
        OR EXISTS (
          SELECT 1 FROM public.owner_payout_accounts opa
          WHERE opa.owner_id = u.id AND opa.status = 'VERIFIED'
        )
        OR EXISTS (
          SELECT 1 FROM public.payout_methods pm
          WHERE pm.user_id = u.id
            AND pm.is_primary = true
            AND (pm.verified_at IS NOT NULL OR pm.razorpay_fund_account_id IS NOT NULL)
        ) THEN 'PAYMENT_ENABLED'
      ELSE COALESCE(NULLIF(sop.payment_status, ''), 'PAYMENT_DISABLED')
    END::TEXT AS payment_status,
    COALESCE(NULLIF(sop.city, ''), NULLIF(oka.store_city, ''), NULLIF(up.city, ''), 'Hyderabad')::TEXT AS city,
    COALESCE(NULLIF(oka.store_state, ''), NULLIF(up.state, ''), NULLIF(sop.state_code, ''), 'Telangana')::TEXT AS state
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
      COALESCE(NULLIF(sop.city, ''), NULLIF(oka.store_city, ''), NULLIF(up.city, ''), 'Hyderabad')::TEXT AS city,
      COALESCE(NULLIF(oka.store_state, ''), NULLIF(up.state, ''), NULLIF(sop.state_code, ''), 'Telangana')::TEXT AS state,
      CASE
        WHEN COALESCE(sop.onboarding_status, '') = 'APPROVED'
          OR COALESCE(oka.status, '') = 'APPROVED'
          OR COALESCE(up.kyc_status, '') = 'APPROVED' THEN 'APPROVED'
        ELSE COALESCE(NULLIF(sop.onboarding_status, ''), 'PENDING')
      END::TEXT AS onboarding_status,
      CASE
        WHEN sop.payment_status IN ('PAYMENT_ENABLED', 'PILOT_ENABLED')
          OR EXISTS (
            SELECT 1 FROM public.owner_payout_accounts opa
            WHERE opa.owner_id = u.id AND opa.status = 'VERIFIED'
          )
          OR EXISTS (
            SELECT 1 FROM public.payout_methods pm
            WHERE pm.user_id = u.id
              AND pm.is_primary = true
              AND (pm.verified_at IS NOT NULL OR pm.razorpay_fund_account_id IS NOT NULL)
          ) THEN 'PAYMENT_ENABLED'
        ELSE COALESCE(NULLIF(sop.payment_status, ''), 'PAYMENT_DISABLED')
      END::TEXT AS payment_status,
      (
        COALESCE(sop.onboarding_status, '') = 'APPROVED'
        OR COALESCE(oka.status, '') = 'APPROVED'
        OR COALESCE(up.kyc_status, '') = 'APPROVED'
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
            AND pm.is_primary = true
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
    AND p_listing_ids IS NOT NULL
    AND array_length(p_listing_ids, 1) > 0
    AND COALESCE(r.listing_id, b.listing_id) = ANY(p_listing_ids[1:100])
  GROUP BY COALESCE(r.listing_id, b.listing_id);
$$;

REVOKE ALL ON FUNCTION public.get_listing_review_stats(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_listing_review_stats(UUID[]) TO anon, authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
