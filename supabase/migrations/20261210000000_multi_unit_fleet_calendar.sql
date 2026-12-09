-- ==============================================================================
-- Migration: 20261210000000_multi_unit_fleet_calendar.sql
-- Purpose: Option B Single-Calendar Multi-Unit Fleet Availability Engine
--   1. Creates public.fleet_units + zero-downtime backfill from public.listings
--   2. Enforces hardened RLS (SELECT auth.uid()) & self-verification / capacity guards
--   3. Maintains fleet_total_units & fleet_active_units counters on public.listings
--   4. Replaces single-listing GIST/trigger bottlenecks with per-unit GIST + advisory capacity locks
--   5. Adds get_fleet_calendar_summary, create_manual_block, allocate_fleet_unit_to_booking
--   6. Upgrades acquire_booking_lock, get_listing_unavailable_ranges, confirm_payment_and_booking,
--      transition_booking_status, create_booking_transaction, transition_expired_bookings, get_owner_inventory
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Create public.fleet_units
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.fleet_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  unit_label VARCHAR(80) NOT NULL,
  registration_number VARCHAR(50),
  permit_type TEXT DEFAULT 'NOT_APPLICABLE',
  permit_expiry TIMESTAMPTZ,
  insurance_expiry TIMESTAMPTZ,
  fitness_expiry TIMESTAMPTZ,
  verification_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  unit_status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (unit_status IN ('ACTIVE', 'MAINTENANCE', 'INACTIVE')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Zero-downtime backfill: 1 fleet_unit row per existing listing that doesn't already have units.
-- Deduplicate normalized registration_number across legacy/archived/deleted rows so the unique partial index succeeds cleanly.
WITH ranked_listings AS (
  SELECT
    l.id,
    l.owner_id,
    COALESCE(NULLIF(TRIM(l.title), ''), 'Vehicle #1') AS base_title,
    NULLIF(REGEXP_REPLACE(UPPER(TRIM(COALESCE(l.registration_number, ''))), '\s+', '', 'g'), '') AS norm_reg,
    COALESCE(NULLIF(TRIM(l.permit_type), ''), 'NOT_APPLICABLE') AS norm_permit,
    l.permit_expiry,
    l.insurance_expiry,
    l.fitness_expiry,
    CASE
      WHEN UPPER(TRIM(COALESCE(l.verification_status, ''))) IN ('PENDING', 'VERIFIED', 'REJECTED')
        THEN UPPER(TRIM(l.verification_status))
      ELSE 'PENDING'
    END AS norm_verif,
    CASE
      WHEN l.status = 'deleted' OR l.deleted_at IS NOT NULL THEN 'INACTIVE'
      WHEN l.is_available = false THEN 'MAINTENANCE'
      ELSE 'ACTIVE'
    END AS norm_status,
    l.created_at,
    ROW_NUMBER() OVER (
      PARTITION BY NULLIF(REGEXP_REPLACE(UPPER(TRIM(COALESCE(l.registration_number, ''))), '\s+', '', 'g'), '')
      ORDER BY (l.status <> 'deleted' AND l.deleted_at IS NULL) DESC, l.is_published DESC, l.created_at ASC
    ) AS reg_rank
  FROM public.listings l
  WHERE NOT EXISTS (
    SELECT 1 FROM public.fleet_units fu WHERE fu.listing_id = l.id
  )
)
INSERT INTO public.fleet_units (
  listing_id,
  owner_id,
  unit_label,
  registration_number,
  permit_type,
  permit_expiry,
  insurance_expiry,
  fitness_expiry,
  verification_status,
  unit_status,
  created_at,
  updated_at
)
SELECT
  rl.id,
  rl.owner_id,
  LEFT(COALESCE(rl.norm_reg, rl.base_title || ' #1'), 80),
  CASE
    WHEN rl.norm_reg IS NOT NULL AND rl.norm_status <> 'INACTIVE' AND rl.reg_rank = 1 THEN rl.norm_reg
    ELSE NULL
  END,
  rl.norm_permit,
  rl.permit_expiry,
  rl.insurance_expiry,
  rl.fitness_expiry,
  rl.norm_verif,
  rl.norm_status,
  COALESCE(rl.created_at, NOW()),
  NOW()
FROM ranked_listings rl;

CREATE INDEX IF NOT EXISTS idx_fleet_units_listing_active
  ON public.fleet_units (listing_id)
  WHERE (unit_status = 'ACTIVE' AND verification_status = 'VERIFIED');

CREATE INDEX IF NOT EXISTS idx_fleet_units_owner_id
  ON public.fleet_units (owner_id, listing_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fleet_units_reg_number
  ON public.fleet_units ((REGEXP_REPLACE(UPPER(TRIM(registration_number)), '\s+', '', 'g')))
  WHERE (registration_number IS NOT NULL AND TRIM(registration_number) <> '' AND unit_status <> 'INACTIVE');

-- Cached fleet counters on public.listings
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS fleet_total_units INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS fleet_active_units INT NOT NULL DEFAULT 1;

UPDATE public.listings l
SET
  fleet_total_units = COALESCE(c.total_cnt, 0),
  fleet_active_units = COALESCE(c.active_cnt, 0)
FROM (
  SELECT
    listing_id,
    COUNT(*) FILTER (WHERE unit_status <> 'INACTIVE')::INT AS total_cnt,
    COUNT(*) FILTER (WHERE unit_status = 'ACTIVE' AND verification_status = 'VERIFIED')::INT AS active_cnt
  FROM public.fleet_units
  GROUP BY listing_id
) c
WHERE c.listing_id = l.id;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. RLS on public.fleet_units (strict (SELECT auth.uid()), zero auth.role())
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.fleet_units ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fleet_units FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fleet_units TO authenticated, service_role;

DROP POLICY IF EXISTS "Owners and admins can view fleet units" ON public.fleet_units;
CREATE POLICY "Owners and admins can view fleet units"
  ON public.fleet_units
  FOR SELECT
  TO authenticated
  USING (
    owner_id = (SELECT auth.uid())
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Owners and admins can insert fleet units" ON public.fleet_units;
CREATE POLICY "Owners and admins can insert fleet units"
  ON public.fleet_units
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      owner_id = (SELECT auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.listings l
        WHERE l.id = listing_id
          AND l.owner_id = (SELECT auth.uid())
      )
    )
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Owners and admins can update fleet units" ON public.fleet_units;
CREATE POLICY "Owners and admins can update fleet units"
  ON public.fleet_units
  FOR UPDATE
  TO authenticated
  USING (
    owner_id = (SELECT auth.uid())
    OR public.is_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Owners and admins can delete fleet units" ON public.fleet_units;
CREATE POLICY "Owners and admins can delete fleet units"
  ON public.fleet_units
  FOR DELETE
  TO authenticated
  USING (
    owner_id = (SELECT auth.uid())
    OR public.is_admin((SELECT auth.uid()))
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Upgrade public.bookings and public.blocked_dates for Multi-Unit Capacity
-- ─────────────────────────────────────────────────────────────────────────────
-- Drop single-listing triggers & GIST bottlenecks before mutating tables
DROP TRIGGER IF EXISTS trg_prevent_booking_overlap ON public.bookings;
DROP FUNCTION IF EXISTS public.check_booking_overlap();

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS prevent_overlapping_active_bookings;
ALTER TABLE public.blocked_dates DROP CONSTRAINT IF EXISTS exclude_overlapping_dates;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS fleet_unit_id UUID NULL REFERENCES public.fleet_units(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS units_requested INT NOT NULL DEFAULT 1;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS chk_bookings_units_requested;
ALTER TABLE public.bookings
  ADD CONSTRAINT chk_bookings_units_requested CHECK (units_requested = 1);

ALTER TABLE public.blocked_dates
  ADD COLUMN IF NOT EXISTS units_blocked INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS fleet_unit_id UUID NULL REFERENCES public.fleet_units(id) ON DELETE CASCADE;

ALTER TABLE public.blocked_dates DROP CONSTRAINT IF EXISTS chk_blocked_dates_units_blocked;
ALTER TABLE public.blocked_dates
  ADD CONSTRAINT chk_blocked_dates_units_blocked CHECK (units_blocked >= 1);

ALTER TABLE public.blocked_dates DROP CONSTRAINT IF EXISTS chk_blocked_dates_unit_quantity;
ALTER TABLE public.blocked_dates
  ADD CONSTRAINT chk_blocked_dates_unit_quantity CHECK (fleet_unit_id IS NULL OR units_blocked = 1);

-- Eliminate legacy duplicate reason = 'BOOKING' rows in blocked_dates; public.bookings is sole truth
DELETE FROM public.blocked_dates WHERE reason = 'BOOKING';

-- Unit-level GIST exclusion constraints
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS prevent_overlapping_unit_bookings;
ALTER TABLE public.bookings
  ADD CONSTRAINT prevent_overlapping_unit_bookings
  EXCLUDE USING gist (
    fleet_unit_id WITH =,
    booking_range WITH &&
  )
  WHERE (
    fleet_unit_id IS NOT NULL
    AND status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED', 'PENDING_PAYMENT')
  );

ALTER TABLE public.blocked_dates DROP CONSTRAINT IF EXISTS exclude_overlapping_unit_blocks;
ALTER TABLE public.blocked_dates
  ADD CONSTRAINT exclude_overlapping_unit_blocks
  EXCLUDE USING gist (
    fleet_unit_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  )
  WHERE (
    fleet_unit_id IS NOT NULL
    AND reason IS DISTINCT FROM 'BOOKING'
  );

-- Lock down direct REST INSERT/UPDATE on blocked_dates so mutations flow through create_manual_block (advisory locked + capacity validated)
DROP POLICY IF EXISTS "Listing owners can insert manual blocked dates" ON public.blocked_dates;
DROP POLICY IF EXISTS "Listing owners can update manual blocked dates" ON public.blocked_dates;
DROP POLICY IF EXISTS "Renters can insert their own booking-linked blocked dates" ON public.blocked_dates;
DROP POLICY IF EXISTS "Renters can delete their own booking-linked blocked dates" ON public.blocked_dates;

REVOKE INSERT, UPDATE ON public.blocked_dates FROM PUBLIC, anon, authenticated;
GRANT INSERT, UPDATE, DELETE, SELECT ON public.blocked_dates TO service_role;
GRANT SELECT, DELETE ON public.blocked_dates TO authenticated;
GRANT SELECT ON public.blocked_dates TO anon;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Fleet Unit Protection, Re-verification, Capacity & Counter Sync Triggers
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._check_fleet_interval_capacity(
  p_listing_id UUID,
  p_start_date DATE,
  p_end_exclusive DATE,
  p_required_units INT DEFAULT 1,
  p_exclude_booking_id UUID DEFAULT NULL,
  p_exclude_unit_id UUID DEFAULT NULL
)
RETURNS TABLE (
  has_capacity BOOLEAN,
  min_available_units INT,
  continuously_free_units INT,
  max_pool_demand INT,
  active_verified_units INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_active_units INT := 0;
  v_min_avail INT := 0;
  v_cont_free INT := 0;
  v_max_pool_demand INT := 0;
  v_req_range DATERANGE;
BEGIN
  IF p_end_exclusive <= p_start_date THEN
    RETURN QUERY SELECT false, 0, 0, 0, 0;
    RETURN;
  END IF;

  v_req_range := daterange(p_start_date, p_end_exclusive, '[)');

  SELECT COUNT(*)::INT
  INTO v_active_units
  FROM public.fleet_units u
  WHERE u.listing_id = p_listing_id
    AND u.unit_status = 'ACTIVE'
    AND u.verification_status = 'VERIFIED'
    AND (p_exclude_unit_id IS NULL OR u.id <> p_exclude_unit_id);

  IF v_active_units < p_required_units THEN
    RETURN QUERY SELECT false, v_active_units, 0, 0, v_active_units;
    RETURN;
  END IF;

  WITH days AS (
    SELECT gs::DATE AS d
    FROM generate_series(p_start_date, p_end_exclusive - 1, INTERVAL '1 day') AS gs
  ),
  daily_stats AS (
    SELECT
      days.d,
      (
        SELECT COUNT(DISTINCT u.id)::INT
        FROM public.fleet_units u
        WHERE u.listing_id = p_listing_id
          AND u.unit_status = 'ACTIVE'
          AND u.verification_status = 'VERIFIED'
          AND (p_exclude_unit_id IS NULL OR u.id <> p_exclude_unit_id)
          AND (
            EXISTS (
              SELECT 1 FROM public.bookings b
              WHERE b.fleet_unit_id = u.id
                AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id)
                AND (
                  b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
                  OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
                )
                AND b.start_date <= days.d
                AND GREATEST(b.end_date, b.start_date + 1) > days.d
            )
            OR EXISTS (
              SELECT 1 FROM public.blocked_dates bd
              WHERE bd.fleet_unit_id = u.id
                AND bd.reason IS DISTINCT FROM 'BOOKING'
                AND bd.start_date <= days.d
                AND bd.end_date >= days.d
            )
          )
      ) AS unit_occupied,
      (
        SELECT COALESCE(SUM(b.units_requested), 0)::INT
        FROM public.bookings b
        WHERE b.listing_id = p_listing_id
          AND b.fleet_unit_id IS NULL
          AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id)
          AND (
            b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
            OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
          )
          AND b.start_date <= days.d
          AND GREATEST(b.end_date, b.start_date + 1) > days.d
      ) AS pool_booked,
      (
        SELECT COALESCE(SUM(bd.units_blocked), 0)::INT
        FROM public.blocked_dates bd
        WHERE bd.listing_id = p_listing_id
          AND bd.fleet_unit_id IS NULL
          AND bd.reason IS DISTINCT FROM 'BOOKING'
          AND bd.start_date <= days.d
          AND bd.end_date >= days.d
      ) AS pool_blocked
    FROM days
  )
  SELECT
    COALESCE(MIN(GREATEST(0, v_active_units - (unit_occupied + pool_booked + pool_blocked))), 0)::INT,
    COALESCE(MAX(pool_booked + pool_blocked), 0)::INT
  INTO v_min_avail, v_max_pool_demand
  FROM daily_stats;

  -- Continuous-unit feasibility: prevent pigeonhole fragmentation traps across multi-day rentals
  SELECT COUNT(*)::INT
  INTO v_cont_free
  FROM public.fleet_units u
  WHERE u.listing_id = p_listing_id
    AND u.unit_status = 'ACTIVE'
    AND u.verification_status = 'VERIFIED'
    AND (p_exclude_unit_id IS NULL OR u.id <> p_exclude_unit_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.fleet_unit_id = u.id
        AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id)
        AND (
          b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
          OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
        )
        AND COALESCE(b.booking_range, daterange(b.start_date, GREATEST(b.end_date, b.start_date + 1), '[)')) && v_req_range
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.blocked_dates bd
      WHERE bd.fleet_unit_id = u.id
        AND bd.reason IS DISTINCT FROM 'BOOKING'
        AND daterange(bd.start_date, bd.end_date, '[]') && v_req_range
    );

  RETURN QUERY SELECT
    (v_min_avail >= p_required_units AND v_cont_free >= (p_required_units + v_max_pool_demand)),
    v_min_avail,
    v_cont_free,
    v_max_pool_demand,
    v_active_units;
END;
$$;

REVOKE EXECUTE ON FUNCTION public._check_fleet_interval_capacity(UUID, DATE, DATE, INT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._check_fleet_interval_capacity(UUID, DATE, DATE, INT, UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.protect_and_validate_fleet_unit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller UUID := (SELECT auth.uid());
  v_is_privileged BOOLEAN;
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_becomes_unavailable BOOLEAN := false;
  v_booking RECORD;
  v_cap RECORD;
BEGIN
  v_is_privileged :=
    (session_user IN ('postgres', 'supabase_admin') AND v_caller IS NULL)
    OR v_jwt_role = 'service_role'
    OR public.is_admin(v_caller);

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    NEW.registration_number := NULLIF(REGEXP_REPLACE(UPPER(TRIM(COALESCE(NEW.registration_number, ''))), '\s+', '', 'g'), '');
    NEW.unit_label := LEFT(TRIM(COALESCE(NULLIF(NEW.unit_label, ''), COALESCE(NEW.registration_number, 'Vehicle Unit'))), 80);
    NEW.updated_at := NOW();
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT v_is_privileged THEN
      NEW.verification_status := 'PENDING';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Prevent ownership/listing tampering
    IF NEW.listing_id IS DISTINCT FROM OLD.listing_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'FORBIDDEN_IMMUTABLE_FLEET_PARENT';
    END IF;

    IF NOT v_is_privileged THEN
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        RAISE EXCEPTION 'FORBIDDEN_VERIFICATION_STATUS_UPDATE';
      END IF;

      -- Critical RTO doc or plate change resets VERIFIED -> PENDING
      IF OLD.verification_status = 'VERIFIED' AND (
        NEW.registration_number IS DISTINCT FROM OLD.registration_number
        OR NEW.permit_type IS DISTINCT FROM OLD.permit_type
        OR NEW.permit_expiry IS DISTINCT FROM OLD.permit_expiry
        OR NEW.insurance_expiry IS DISTINCT FROM OLD.insurance_expiry
        OR NEW.fitness_expiry IS DISTINCT FROM OLD.fitness_expiry
      ) THEN
        NEW.verification_status := 'PENDING';
      END IF;
    END IF;

    v_becomes_unavailable :=
      (OLD.unit_status = 'ACTIVE' AND OLD.verification_status = 'VERIFIED')
      AND (NEW.unit_status <> 'ACTIVE' OR NEW.verification_status <> 'VERIFIED');
  ELSIF TG_OP = 'DELETE' THEN
    v_becomes_unavailable :=
      (OLD.unit_status = 'ACTIVE' AND OLD.verification_status = 'VERIFIED');
  END IF;

  IF v_becomes_unavailable THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(OLD.listing_id::text, 0));

    -- Reject if an active/upcoming booking is specifically assigned to this physical vehicle
    IF EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.fleet_unit_id = OLD.id
        AND (
          b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
          OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
        )
        AND GREATEST(b.end_date, b.start_date + 1) >= v_today
    ) THEN
      RAISE EXCEPTION 'CAPACITY_BELOW_COMMITTED_BOOKINGS: Physical vehicle has active or upcoming bookings assigned.';
    END IF;

    -- Verify remaining active capacity still satisfies every active/upcoming booking on this listing
    FOR v_booking IN
      SELECT b.id, GREATEST(b.start_date, v_today) AS eff_start, GREATEST(b.end_date, b.start_date + 1) AS eff_end, b.units_requested
      FROM public.bookings b
      WHERE b.listing_id = OLD.listing_id
        AND (
          b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
          OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
        )
        AND GREATEST(b.end_date, b.start_date + 1) > v_today
    LOOP
      SELECT * INTO v_cap
      FROM public._check_fleet_interval_capacity(
        OLD.listing_id,
        v_booking.eff_start,
        v_booking.eff_end,
        COALESCE(v_booking.units_requested, 1),
        v_booking.id,
        OLD.id
      );

      IF NOT COALESCE(v_cap.has_capacity, false) THEN
        RAISE EXCEPTION 'CAPACITY_BELOW_COMMITTED_BOOKINGS: Removing or deactivating this unit would overbook active reservations.';
      END IF;
    END LOOP;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_and_validate_fleet_unit ON public.fleet_units;
CREATE TRIGGER trg_protect_and_validate_fleet_unit
  BEFORE INSERT OR UPDATE OR DELETE ON public.fleet_units
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_and_validate_fleet_unit();

CREATE OR REPLACE FUNCTION public.sync_listing_fleet_counts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target_listing UUID;
  v_total INT := 0;
  v_active INT := 0;
BEGIN
  v_target_listing := COALESCE(NEW.listing_id, OLD.listing_id);

  IF v_target_listing IS NOT NULL THEN
    SELECT
      COUNT(*) FILTER (WHERE unit_status <> 'INACTIVE')::INT,
      COUNT(*) FILTER (WHERE unit_status = 'ACTIVE' AND verification_status = 'VERIFIED')::INT
    INTO v_total, v_active
    FROM public.fleet_units
    WHERE listing_id = v_target_listing;

    UPDATE public.listings
    SET fleet_total_units = COALESCE(v_total, 0),
        fleet_active_units = COALESCE(v_active, 0)
    WHERE id = v_target_listing
      AND (fleet_total_units IS DISTINCT FROM COALESCE(v_total, 0)
           OR fleet_active_units IS DISTINCT FROM COALESCE(v_active, 0));
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_listing_fleet_counts ON public.fleet_units;
CREATE TRIGGER trg_sync_listing_fleet_counts
  AFTER INSERT OR UPDATE OR DELETE ON public.fleet_units
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_listing_fleet_counts();

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Daily Fleet Calendar Summary & Coalesced Unavailable Ranges RPCs
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.get_fleet_calendar_summary(UUID, DATE, DATE);
CREATE OR REPLACE FUNCTION public.get_fleet_calendar_summary(
  p_listing_id UUID,
  p_from_date DATE DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE,
  p_to_date DATE DEFAULT ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE + INTERVAL '90 days')::DATE
)
RETURNS TABLE (
  day DATE,
  total_units INT,
  booked_units INT,
  pending_units INT,
  manual_blocked_units INT,
  available_units INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller UUID := (SELECT auth.uid());
  v_owner_id UUID;
  v_active_units INT := 0;
BEGIN
  SELECT l.owner_id INTO v_owner_id FROM public.listings l WHERE l.id = p_listing_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_jwt_role <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND v_caller IS NULL)
     AND v_owner_id IS DISTINCT FROM v_caller
     AND NOT public.is_admin(v_caller) THEN
    RAISE EXCEPTION 'FORBIDDEN_CALENDAR_SUMMARY';
  END IF;

  SELECT COUNT(*)::INT
  INTO v_active_units
  FROM public.fleet_units u
  WHERE u.listing_id = p_listing_id
    AND u.unit_status = 'ACTIVE'
    AND u.verification_status = 'VERIFIED';

  RETURN QUERY
  WITH days AS (
    SELECT gs::DATE AS d
    FROM generate_series(p_from_date, GREATEST(p_from_date, p_to_date), INTERVAL '1 day') AS gs
  ),
  daily AS (
    SELECT
      days.d,
      -- Confirmed/active + unexpired lock booked units (unit-specific + unallocated pool)
      (
        (
          SELECT COUNT(DISTINCT u.id)::INT
          FROM public.fleet_units u
          JOIN public.bookings b ON b.fleet_unit_id = u.id
          WHERE u.listing_id = p_listing_id
            AND u.unit_status = 'ACTIVE'
            AND u.verification_status = 'VERIFIED'
            AND (
              b.status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
              OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
            )
            AND b.start_date <= days.d
            AND GREATEST(b.end_date, b.start_date + 1) > days.d
        ) + (
          SELECT COALESCE(SUM(b.units_requested), 0)::INT
          FROM public.bookings b
          WHERE b.listing_id = p_listing_id
            AND b.fleet_unit_id IS NULL
            AND (
              b.status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
              OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
            )
            AND b.start_date <= days.d
            AND GREATEST(b.end_date, b.start_date + 1) > days.d
        )
      ) AS b_cnt,
      -- Owner-review pending requests
      (
        SELECT COALESCE(SUM(b.units_requested), 0)::INT
        FROM public.bookings b
        WHERE b.listing_id = p_listing_id
          AND b.status IN ('PENDING', 'PENDING_OWNER_REVIEW')
          AND b.start_date <= days.d
          AND GREATEST(b.end_date, b.start_date + 1) > days.d
      ) AS p_cnt,
      -- Manual blocks (excluding double-counting units already occupied by an active booking on day d)
      (
        (
          SELECT COUNT(DISTINCT u.id)::INT
          FROM public.fleet_units u
          JOIN public.blocked_dates bd ON bd.fleet_unit_id = u.id
          WHERE u.listing_id = p_listing_id
            AND u.unit_status = 'ACTIVE'
            AND u.verification_status = 'VERIFIED'
            AND bd.reason IS DISTINCT FROM 'BOOKING'
            AND bd.start_date <= days.d
            AND bd.end_date >= days.d
            AND NOT EXISTS (
              SELECT 1 FROM public.bookings b
              WHERE b.fleet_unit_id = u.id
                AND (
                  b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
                  OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
                )
                AND b.start_date <= days.d
                AND GREATEST(b.end_date, b.start_date + 1) > days.d
            )
        ) + (
          SELECT COALESCE(SUM(bd.units_blocked), 0)::INT
          FROM public.blocked_dates bd
          WHERE bd.listing_id = p_listing_id
            AND bd.fleet_unit_id IS NULL
            AND bd.reason IS DISTINCT FROM 'BOOKING'
            AND bd.start_date <= days.d
            AND bd.end_date >= days.d
        )
      ) AS m_cnt
    FROM days
  )
  SELECT
    daily.d AS day,
    v_active_units AS total_units,
    daily.b_cnt AS booked_units,
    daily.p_cnt AS pending_units,
    daily.m_cnt AS manual_blocked_units,
    GREATEST(0, v_active_units - (daily.b_cnt + daily.p_cnt + daily.m_cnt)) AS available_units
  FROM daily
  ORDER BY daily.d ASC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_fleet_calendar_summary(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fleet_calendar_summary(UUID, DATE, DATE) TO authenticated, service_role;

-- Upgrade get_listing_unavailable_ranges (coalesced IST ranges when available_units < p_quantity)
DROP FUNCTION IF EXISTS public.get_listing_unavailable_ranges(UUID, DATE, DATE);
DROP FUNCTION IF EXISTS public.get_listing_unavailable_ranges(UUID, DATE, DATE, INT);

CREATE OR REPLACE FUNCTION public.get_listing_unavailable_ranges(
  p_listing_id UUID,
  p_from_date DATE DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE,
  p_to_date DATE DEFAULT ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE + INTERVAL '180 days')::DATE,
  p_quantity INT DEFAULT 1
) RETURNS TABLE (start_date DATE, end_date DATE, reason TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_active_units INT := 0;
  v_req_qty INT := GREATEST(1, COALESCE(p_quantity, 1));
BEGIN
  SELECT COUNT(*)::INT
  INTO v_active_units
  FROM public.fleet_units u
  WHERE u.listing_id = p_listing_id
    AND u.unit_status = 'ACTIVE'
    AND u.verification_status = 'VERIFIED';

  RETURN QUERY
  WITH days AS (
    SELECT gs::DATE AS d
    FROM generate_series(p_from_date, GREATEST(p_from_date, p_to_date), INTERVAL '1 day') AS gs
  ),
  daily AS (
    SELECT
      days.d,
      (
        SELECT COUNT(DISTINCT u.id)::INT
        FROM public.fleet_units u
        WHERE u.listing_id = p_listing_id
          AND u.unit_status = 'ACTIVE'
          AND u.verification_status = 'VERIFIED'
          AND (
            EXISTS (
              SELECT 1 FROM public.bookings b
              WHERE b.fleet_unit_id = u.id
                AND (
                  b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
                  OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
                )
                AND b.start_date <= days.d
                AND GREATEST(b.end_date, b.start_date + 1) > days.d
            )
            OR EXISTS (
              SELECT 1 FROM public.blocked_dates bd
              WHERE bd.fleet_unit_id = u.id
                AND bd.reason IS DISTINCT FROM 'BOOKING'
                AND bd.start_date <= days.d
                AND bd.end_date >= days.d
            )
          )
      ) AS unit_occ,
      (
        SELECT COALESCE(SUM(b.units_requested), 0)::INT
        FROM public.bookings b
        WHERE b.listing_id = p_listing_id
          AND b.fleet_unit_id IS NULL
          AND (
            b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
            OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
          )
          AND b.start_date <= days.d
          AND GREATEST(b.end_date, b.start_date + 1) > days.d
      ) AS pool_b,
      (
        SELECT COALESCE(SUM(bd.units_blocked), 0)::INT
        FROM public.blocked_dates bd
        WHERE bd.listing_id = p_listing_id
          AND bd.fleet_unit_id IS NULL
          AND bd.reason IS DISTINCT FROM 'BOOKING'
          AND bd.start_date <= days.d
          AND bd.end_date >= days.d
      ) AS pool_m
    FROM days
  ),
  full_days AS (
    SELECT
      daily.d,
      CASE
        WHEN (daily.pool_b > 0) THEN 'BOOKED'::TEXT
        ELSE 'OWNER_BLOCKED'::TEXT
      END AS rsn
    FROM daily
    WHERE GREATEST(0, v_active_units - (daily.unit_occ + daily.pool_b + daily.pool_m)) < v_req_qty
  ),
  islands AS (
    SELECT
      fd.d,
      fd.rsn,
      (fd.d - (ROW_NUMBER() OVER (PARTITION BY fd.rsn ORDER BY fd.d))::INT) AS grp
    FROM full_days fd
  )
  SELECT
    MIN(islands.d) AS start_date,
    MAX(islands.d) AS end_date,
    islands.rsn AS reason
  FROM islands
  GROUP BY islands.rsn, islands.grp
  ORDER BY start_date ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_listing_unavailable_ranges(UUID, DATE, DATE, INT) TO anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Atomic Manual Block RPC (create_manual_block) & Unit Allocation RPC
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.create_manual_block(UUID, DATE, DATE, TEXT, INT, UUID, UUID);

CREATE OR REPLACE FUNCTION public.create_manual_block(
  p_listing_id UUID,
  p_start_date DATE,
  p_end_date DATE,
  p_reason TEXT DEFAULT 'MAINTENANCE',
  p_units_blocked INT DEFAULT 1,
  p_fleet_unit_id UUID DEFAULT NULL,
  p_owner_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller UUID := (SELECT auth.uid());
  v_actor UUID;
  v_listing RECORD;
  v_unit RECORD;
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_cap RECORD;
  v_block RECORD;
  v_eff_units INT := GREATEST(1, COALESCE(p_units_blocked, 1));
  v_reason TEXT := LEFT(COALESCE(NULLIF(TRIM(p_reason), ''), 'MAINTENANCE'), 250);
  v_req_range DATERANGE;
  v_unalloc_booking RECORD;
  v_rem_cap RECORD;
BEGIN
  IF v_jwt_role = 'service_role' OR (session_user IN ('postgres', 'supabase_admin') AND v_caller IS NULL) THEN
    v_actor := COALESCE(v_caller, p_owner_id);
  ELSE
    v_actor := v_caller;
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date OR p_start_date < v_today THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_DATE_RANGE',
      'message', 'Start date must be today (IST) or later, and end date cannot precede start date.'
    );
  END IF;

  IF p_fleet_unit_id IS NOT NULL AND v_eff_units <> 1 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_UNIT_BLOCK_QUANTITY',
      'message', 'Blocking a specific physical vehicle always blocks exactly 1 unit.'
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));

  SELECT id, owner_id INTO v_listing
  FROM public.listings
  WHERE id = p_listing_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'LISTING_NOT_FOUND', 'message', 'Listing not found.');
  END IF;

  IF v_jwt_role <> 'service_role' AND NOT public.is_admin(v_actor) AND v_listing.owner_id IS DISTINCT FROM v_actor THEN
    RETURN jsonb_build_object('success', false, 'code', 'PERMISSION_DENIED', 'message', 'You do not have permission to manage this listing.');
  END IF;

  IF p_owner_id IS NOT NULL AND v_listing.owner_id IS DISTINCT FROM p_owner_id AND NOT public.is_admin(p_owner_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'PERMISSION_DENIED', 'message', 'Listing ownership verification failed.');
  END IF;

  v_req_range := daterange(p_start_date, p_end_date, '[]');

  IF p_fleet_unit_id IS NOT NULL THEN
    SELECT id, listing_id, unit_status, verification_status
    INTO v_unit
    FROM public.fleet_units
    WHERE id = p_fleet_unit_id;

    IF NOT FOUND OR v_unit.listing_id IS DISTINCT FROM p_listing_id THEN
      RETURN jsonb_build_object('success', false, 'code', 'UNIT_NOT_FOUND', 'message', 'Selected vehicle unit does not belong to this listing.');
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.fleet_unit_id = p_fleet_unit_id
        AND (
          b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
          OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
        )
        AND COALESCE(b.booking_range, daterange(b.start_date, GREATEST(b.end_date, b.start_date + 1), '[)')) && v_req_range
    ) THEN
      RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'Selected physical vehicle is already booked on those dates.');
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.blocked_dates bd
      WHERE bd.fleet_unit_id = p_fleet_unit_id
        AND bd.reason IS DISTINCT FROM 'BOOKING'
        AND daterange(bd.start_date, bd.end_date, '[]') && v_req_range
    ) THEN
      RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'Selected physical vehicle is already blocked during this period.');
    END IF;
  END IF;

  SELECT * INTO v_cap
  FROM public._check_fleet_interval_capacity(
    p_listing_id,
    p_start_date,
    (p_end_date + 1),
    v_eff_units,
    NULL,
    NULL
  );

  IF NOT COALESCE(v_cap.has_capacity, false) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSUFFICIENT_CAPACITY',
      'message', format('Only %s unit(s) available on selected dates; cannot block %s.', COALESCE(v_cap.min_available_units, 0), v_eff_units),
      'availableUnits', COALESCE(v_cap.min_available_units, 0)
    );
  END IF;

  BEGIN
    INSERT INTO public.blocked_dates (
      listing_id,
      fleet_unit_id,
      units_blocked,
      start_date,
      end_date,
      reason,
      created_at
    ) VALUES (
      p_listing_id,
      p_fleet_unit_id,
      v_eff_units,
      p_start_date,
      p_end_date,
      v_reason,
      NOW()
    )
    RETURNING * INTO v_block;
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'Selected vehicle unit is already blocked.');
  END;

  -- Verify blocking a specific unit didn't break continuous feasibility for overlapping unallocated bookings
  IF p_fleet_unit_id IS NOT NULL THEN
    FOR v_unalloc_booking IN
      SELECT b.id, b.start_date, GREATEST(b.end_date, b.start_date + 1) AS eff_end, COALESCE(b.units_requested, 1) AS qty
      FROM public.bookings b
      WHERE b.listing_id = p_listing_id
        AND b.fleet_unit_id IS NULL
        AND (
          b.status IN ('PENDING', 'PENDING_OWNER_REVIEW', 'CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
          OR (b.status = 'PENDING_PAYMENT' AND b.lock_expires_at > NOW())
        )
        AND COALESCE(b.booking_range, daterange(b.start_date, GREATEST(b.end_date, b.start_date + 1), '[)')) && v_req_range
    LOOP
      SELECT * INTO v_rem_cap
      FROM public._check_fleet_interval_capacity(
        p_listing_id,
        v_unalloc_booking.start_date,
        v_unalloc_booking.eff_end,
        v_unalloc_booking.qty,
        v_unalloc_booking.id,
        NULL
      );
      IF NOT COALESCE(v_rem_cap.has_capacity, false) THEN
        RAISE EXCEPTION 'PIGEONHOLE_CAPACITY_CONFLICT';
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'data', row_to_json(v_block)
  );
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE '%PIGEONHOLE_CAPACITY_CONFLICT%' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSUFFICIENT_CAPACITY',
      'message', 'Blocking this specific unit leaves no single vehicle continuously free for an existing reservation.'
    );
  END IF;
  RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_manual_block(UUID, DATE, DATE, TEXT, INT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_manual_block(UUID, DATE, DATE, TEXT, INT, UUID, UUID) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.allocate_fleet_unit_to_booking(UUID, UUID);
CREATE OR REPLACE FUNCTION public.allocate_fleet_unit_to_booking(
  p_booking_id UUID,
  p_fleet_unit_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller UUID := (SELECT auth.uid());
  v_booking public.bookings%ROWTYPE;
  v_listing RECORD;
  v_unit RECORD;
  v_req_range DATERANGE;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Booking not found.');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_booking.listing_id::text, 0));

  SELECT id, owner_id INTO v_listing FROM public.listings WHERE id = v_booking.listing_id;

  IF v_jwt_role <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND v_caller IS NULL)
     AND v_listing.owner_id IS DISTINCT FROM v_caller
     AND NOT public.is_admin(v_caller) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'You are not authorized to allocate vehicles for this booking.');
  END IF;

  SELECT * INTO v_unit FROM public.fleet_units WHERE id = p_fleet_unit_id;
  IF NOT FOUND OR v_unit.listing_id IS DISTINCT FROM v_booking.listing_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNIT_NOT_FOUND', 'message', 'Vehicle unit does not belong to this listing.');
  END IF;

  IF v_unit.unit_status <> 'ACTIVE' OR v_unit.verification_status <> 'VERIFIED' THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNIT_NOT_ELIGIBLE', 'message', 'Selected vehicle unit must be active and RTO verified.');
  END IF;

  v_req_range := COALESCE(v_booking.booking_range, daterange(v_booking.start_date, GREATEST(v_booking.end_date, v_booking.start_date + 1), '[)'));

  IF EXISTS (
    SELECT 1 FROM public.blocked_dates bd
    WHERE bd.fleet_unit_id = p_fleet_unit_id
      AND bd.reason IS DISTINCT FROM 'BOOKING'
      AND daterange(bd.start_date, bd.end_date, '[]') && v_req_range
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNIT_BLOCKED', 'message', 'This vehicle unit has a manual maintenance block overlapping the booking dates.');
  END IF;

  BEGIN
    UPDATE public.bookings
    SET fleet_unit_id = p_fleet_unit_id,
        vehicle_registration_number = COALESCE(v_unit.registration_number, v_unit.unit_label),
        allocated_at = NOW(),
        updated_at = NOW()
    WHERE id = p_booking_id;
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNIT_CONFLICT', 'message', 'This vehicle unit is already assigned to another overlapping booking.');
  END;

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', p_booking_id,
    'fleet_unit_id', p_fleet_unit_id,
    'vehicle_registration_number', COALESCE(v_unit.registration_number, v_unit.unit_label)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.allocate_fleet_unit_to_booking(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.allocate_fleet_unit_to_booking(UUID, UUID) TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Upgrade acquire_booking_lock (drop 5-arg & 6-arg overloads, multi-unit capacity)
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT);
DROP FUNCTION IF EXISTS public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID);
DROP FUNCTION IF EXISTS public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID, INT);

CREATE OR REPLACE FUNCTION public.acquire_booking_lock(
  p_listing_id UUID,
  p_rental_mode VARCHAR,
  p_start_date DATE,
  p_end_date DATE,
  p_lock_minutes INT DEFAULT 10,
  p_renter_id UUID DEFAULT NULL,
  p_quantity INT DEFAULT 1
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller UUID := (SELECT auth.uid());
  v_renter_id UUID;
  v_listing RECORD;
  v_days INT;
  v_daily_rate_paise BIGINT;
  v_base_rental_paise BIGINT;
  v_platform_fee_paise BIGINT;
  v_gst_paise BIGINT := 0;
  v_deposit_paise BIGINT;
  v_total_trip_paise BIGINT;
  v_advance_amount_paise BIGINT;
  v_balance_handover_paise BIGINT;
  v_existing_booking RECORD;
  v_booking_id UUID;
  v_lock_expires TIMESTAMPTZ;
  v_requested_range DATERANGE;
  v_cap RECORD;
  v_eff_lock_mins INT := LEAST(60, GREATEST(1, COALESCE(p_lock_minutes, 10)));
BEGIN
  IF v_jwt_role = 'service_role' OR (session_user IN ('postgres', 'supabase_admin') AND v_caller IS NULL) THEN
    v_renter_id := COALESCE(v_caller, p_renter_id);
  ELSE
    v_renter_id := v_caller;
  END IF;

  IF v_renter_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Please sign in to reserve.');
  END IF;

  IF COALESCE(p_quantity, 1) <> 1 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_QUANTITY', 'message', 'Each booking reserves 1 physical vehicle.');
  END IF;

  IF p_rental_mode NOT IN ('SELF_DRIVE', 'WITH_DRIVER') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_MODE', 'message', 'Invalid rental mode.');
  END IF;

  IF p_end_date <= p_start_date THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_DATES', 'message', 'Drop-off date must be after pickup date.');
  END IF;

  v_requested_range := daterange(p_start_date, p_end_date, '[)');
  v_lock_expires := NOW() + make_interval(mins => v_eff_lock_mins);

  -- 1. Serialize concurrent lock attempts per listing
  PERFORM pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));

  -- 2. Fetch authoritative listing rates & eligibility rules
  SELECT id, owner_id, category, self_drive_rate_paise, with_driver_rate_paise,
         deposit_paise, advance_pct, min_rental_days, price_per_day,
         security_deposit, status, is_published, is_available, is_bookable,
         verification_status, owner_kyc_eligible, driver_option, fleet_active_units
  INTO v_listing
  FROM public.listings
  WHERE id = p_listing_id
    AND status = 'active'
    AND is_published = true
    AND is_available = true
    AND is_bookable = true
    AND verification_status = 'VERIFIED'
    AND owner_kyc_eligible = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'LISTING_NOT_ELIGIBLE', 'message', 'Listing is unavailable.');
  END IF;

  IF v_listing.owner_id = v_renter_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'SELF_BOOKING', 'message', 'Owners cannot book their own listings.');
  END IF;

  IF v_listing.category IS NULL OR LOWER(v_listing.category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_CATEGORY', 'message', 'This vehicle category is not available for booking.');
  END IF;

  IF v_listing.driver_option = 'self_drive' AND p_rental_mode = 'WITH_DRIVER' THEN
    RETURN jsonb_build_object('success', false, 'code', 'MODE_NOT_ALLOWED', 'message', 'This vehicle is available for self-drive only.');
  END IF;
  IF v_listing.driver_option = 'with_driver' AND p_rental_mode = 'SELF_DRIVE' THEN
    RETURN jsonb_build_object('success', false, 'code', 'MODE_NOT_ALLOWED', 'message', 'This vehicle is available with driver only.');
  END IF;

  v_days := p_end_date - p_start_date;
  IF v_days < COALESCE(v_listing.min_rental_days, 1) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'MIN_DAYS_NOT_MET',
      'message', format('Minimum rental duration is %s days.', COALESCE(v_listing.min_rental_days, 1))
    );
  END IF;

  -- 3. Sweep expired locks on this listing first
  UPDATE public.bookings
  SET status = 'EXPIRED', booking_status = 'EXPIRED', updated_at = NOW()
  WHERE listing_id = p_listing_id
    AND status = 'PENDING_PAYMENT'
    AND lock_expires_at < NOW();

  -- 4. Idempotency: return existing active lock for the same user + dates + mode
  SELECT id, lock_expires_at, total_trip_paise, advance_amount_paise
  INTO v_existing_booking
  FROM public.bookings
  WHERE listing_id = p_listing_id
    AND renter_id = v_renter_id
    AND rental_mode = p_rental_mode
    AND booking_range = v_requested_range
    AND status = 'PENDING_PAYMENT'
    AND lock_expires_at > NOW()
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'booking_id', v_existing_booking.id,
      'lock_expires_at', v_existing_booking.lock_expires_at,
      'total_trip_paise', v_existing_booking.total_trip_paise,
      'advance_amount_paise', v_existing_booking.advance_amount_paise,
      'idempotent', true
    );
  END IF;

  -- 5. Multi-unit daily capacity & continuous-unit feasibility check
  SELECT * INTO v_cap
  FROM public._check_fleet_interval_capacity(
    p_listing_id,
    p_start_date,
    p_end_date,
    1,
    NULL,
    NULL
  );

  IF COALESCE(v_cap.active_verified_units, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'NO_ACTIVE_UNITS', 'message', 'No verified active vehicles available in this fleet.');
  END IF;

  IF NOT COALESCE(v_cap.has_capacity, false) THEN
    RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'All vehicles in this fleet are booked or blocked for the selected dates.');
  END IF;

  -- 6. Server-side authoritative pricing calculation
  v_daily_rate_paise := CASE
    WHEN p_rental_mode = 'WITH_DRIVER' THEN COALESCE(v_listing.with_driver_rate_paise, ROUND(COALESCE(v_listing.price_per_day, 0) * 1.35 * 100))
    ELSE COALESCE(v_listing.self_drive_rate_paise, ROUND(COALESCE(v_listing.price_per_day, 0) * 100))
  END;

  IF v_daily_rate_paise <= 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'RATE_NOT_CONFIGURED', 'message', 'Pricing rate is not configured for this vehicle.');
  END IF;

  v_base_rental_paise := v_days * v_daily_rate_paise;
  v_platform_fee_paise := ROUND(v_base_rental_paise * 0.05);
  v_deposit_paise := COALESCE(v_listing.deposit_paise, ROUND(COALESCE(v_listing.security_deposit, 0) * 100));
  v_total_trip_paise := v_base_rental_paise + v_platform_fee_paise + v_gst_paise;
  v_advance_amount_paise := ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.20)) + v_deposit_paise;
  v_balance_handover_paise := v_total_trip_paise - ROUND(v_total_trip_paise * COALESCE(v_listing.advance_pct, 0.20));

  BEGIN
    INSERT INTO public.bookings (
      listing_id, renter_id, rental_mode, start_date, end_date,
      base_rental_paise, platform_fee_paise, gst_paise, deposit_paise,
      total_trip_paise, advance_amount_paise, balance_handover_paise,
      total_days, rental_amount, security_deposit, total_amount,
      advance_amount, remaining_amount, platform_fee, gst_amount,
      units_requested, status, booking_status, payment_status, escrow_status,
      lock_expires_at
    ) VALUES (
      p_listing_id, v_renter_id, p_rental_mode, p_start_date, p_end_date,
      v_base_rental_paise, v_platform_fee_paise, v_gst_paise, v_deposit_paise,
      v_total_trip_paise, v_advance_amount_paise, v_balance_handover_paise,
      v_days,
      ROUND(v_base_rental_paise / 100.0, 2),
      ROUND(v_deposit_paise / 100.0, 2),
      ROUND((v_total_trip_paise + v_deposit_paise) / 100.0, 2),
      ROUND(v_advance_amount_paise / 100.0, 2),
      ROUND(v_balance_handover_paise / 100.0, 2),
      ROUND(v_platform_fee_paise / 100.0, 2),
      ROUND(v_gst_paise / 100.0, 2),
      1, 'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING', 'PENDING',
      v_lock_expires
    ) RETURNING id INTO v_booking_id;
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'Dates were just booked by another user.');
  END;

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', v_booking_id,
    'lock_expires_at', v_lock_expires,
    'total_trip_paise', v_total_trip_paise,
    'advance_amount_paise', v_advance_amount_paise,
    'balance_handover_paise', v_balance_handover_paise,
    'deposit_paise', v_deposit_paise,
    'platform_fee_paise', v_platform_fee_paise
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID, INT) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Upgrade confirm_payment_and_booking, transition_booking_status,
--    create_booking_transaction, transition_expired_bookings, get_owner_inventory
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.confirm_payment_and_booking(
  p_booking_id UUID,
  p_payment_id TEXT,
  p_razorpay_order_id TEXT,
  p_amount NUMERIC,
  p_payment_kind TEXT,
  p_escrow_status public.escrow_status,
  p_payment_status TEXT,
  p_status TEXT,
  p_booking_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_effective_status TEXT;
  v_effective_booking_status TEXT;
  v_deposit NUMERIC;
  v_total_invoice NUMERIC;
  v_is_paid_in_full BOOLEAN;
  v_cap RECORD;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Booking not found');
  END IF;

  -- Lock listing fleet capacity before re-checking expired locks
  PERFORM pg_advisory_xact_lock(hashtextextended(v_booking.listing_id::text, 0));
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;

  IF p_payment_kind = 'ADVANCE' AND p_amount < (COALESCE(v_booking.advance_amount, (v_booking.advance_amount_paise / 100.0), 0) - 1.0) THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNDERPAID_AMOUNT', 'code', 'PAYMENT_AMOUNT_MISMATCH');
  END IF;

  v_total_invoice := COALESCE(
    v_booking.total_amount,
    ((COALESCE(v_booking.total_trip_paise, 0) + COALESCE(v_booking.deposit_paise, 0)) / 100.0),
    0
  );

  v_is_paid_in_full := (
    p_payment_status = 'PAID'
    OR p_escrow_status = 'FULL_HELD'
    OR (v_total_invoice > 0 AND p_amount >= (v_total_invoice - 1.0))
    OR (COALESCE(v_booking.balance_handover_paise, ROUND(COALESCE(v_booking.remaining_amount, 0) * 100)) <= 0)
  );

  -- Salvage expired lock ONLY if fleet capacity still supports this booking
  IF v_booking.status = 'EXPIRED' OR (v_booking.lock_expires_at IS NOT NULL AND v_booking.lock_expires_at < now() AND v_booking.status = 'PENDING_PAYMENT') THEN
    SELECT * INTO v_cap
    FROM public._check_fleet_interval_capacity(
      v_booking.listing_id,
      v_booking.start_date,
      GREATEST(v_booking.end_date, v_booking.start_date + 1),
      COALESCE(v_booking.units_requested, 1),
      v_booking.id,
      NULL
    );

    IF NOT COALESCE(v_cap.has_capacity, false) THEN
      IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
        INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
        VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
      END IF;

      UPDATE public.bookings
      SET
        status = 'CANCELLED',
        booking_status = 'CANCELLED',
        payment_status = 'NEEDS_REFUND',
        escrow_status = 'REFUND_PENDING',
        razorpay_payment_id = p_payment_id,
        lock_expires_at = NULL,
        updated_at = now()
      WHERE id = p_booking_id;

      RETURN jsonb_build_object(
        'success', false,
        'error', 'LOCK_EXPIRED_DATES_CONFLICT',
        'code', 'NEEDS_REFUND',
        'message', 'Reservation lock expired and all fleet units were booked by other renters. Payment captured and marked for refund.'
      );
    ELSE
      v_effective_status := 'CONFIRMED';
      v_effective_booking_status := 'CONFIRMED';
    END IF;
  ELSE
    IF p_status IN ('PENDING', 'PENDING_PAYMENT') THEN
      v_effective_status := 'CONFIRMED';
    ELSE
      v_effective_status := p_status;
    END IF;

    IF p_booking_status IN ('PENDING', 'PENDING_PAYMENT') THEN
      v_effective_booking_status := 'CONFIRMED';
    ELSE
      v_effective_booking_status := p_booking_status;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
    INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
    VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
  END IF;

  v_deposit := COALESCE(v_booking.security_deposit, (v_booking.deposit_paise / 100.0), 0);

  IF NOT EXISTS (SELECT 1 FROM public.ledger_transactions WHERE reference_id = p_payment_id) THEN
    IF p_payment_kind = 'ADVANCE' AND v_deposit > 0 THEN
      IF (p_amount - v_deposit) > 0 THEN
        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount - v_deposit, 'Advance rental payment held in escrow', p_payment_id, now());

        INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', p_amount - v_deposit, 'Advance rental payment held in escrow', p_payment_id, now());
      END IF;

      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', v_deposit, 'Security deposit held', p_payment_id, now());

      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'SECURITY_HOLD'::public.ledger_account, 'CREDIT', v_deposit, 'Security deposit held', p_payment_id, now());
    ELSE
      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', p_amount, 'Rental payment held in escrow', p_payment_id, now());

      INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', p_amount, 'Rental payment held in escrow', p_payment_id, now());
    END IF;
  END IF;

  UPDATE public.bookings
  SET
    escrow_status = CASE WHEN v_is_paid_in_full THEN 'FULL_HELD'::public.escrow_status ELSE p_escrow_status END,
    payment_status = CASE WHEN v_is_paid_in_full THEN 'PAID' ELSE p_payment_status END,
    status = v_effective_status,
    booking_status = v_effective_booking_status,
    remaining_amount = CASE WHEN v_is_paid_in_full THEN 0 ELSE remaining_amount END,
    balance_handover_paise = CASE WHEN v_is_paid_in_full THEN 0 ELSE balance_handover_paise END,
    razorpay_payment_id = COALESCE(razorpay_payment_id, p_payment_id),
    payment_method = COALESCE(payment_method, 'razorpay'),
    lock_expires_at = NULL,
    updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', p_booking_id,
    'status', v_effective_status,
    'paid_in_full', v_is_paid_in_full
  );
END;
$$;

-- Remove duplicate blocked_dates reason='BOOKING' writes from transition_booking_status and add atomic fleet capacity check on CONFIRMED
CREATE OR REPLACE FUNCTION public.transition_booking_status(
  p_booking_id UUID,
  p_new_status VARCHAR
) RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings;
  v_listing RECORD;
  v_current VARCHAR;
  v_is_valid BOOLEAN := FALSE;
  v_is_renter BOOLEAN := FALSE;
  v_is_owner BOOLEAN := FALSE;
  v_is_service BOOLEAN := FALSE;
  v_caller_uid UUID := (SELECT auth.uid());
  v_refund_amount NUMERIC(12,2) := 0.00;
  v_cap RECORD;
BEGIN
  IF (session_user IN ('postgres', 'supabase_admin') AND v_caller_uid IS NULL)
     OR COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role' THEN
    v_is_service := TRUE;
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found: %', p_booking_id;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_booking.listing_id::text, 0));
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  SELECT * INTO v_listing FROM public.listings WHERE id = v_booking.listing_id;

  v_is_renter := (v_caller_uid IS NOT NULL AND v_booking.renter_id = v_caller_uid);
  v_is_owner := (v_caller_uid IS NOT NULL AND v_listing.owner_id = v_caller_uid);

  IF NOT (v_is_service OR v_is_renter OR v_is_owner) THEN
    RAISE EXCEPTION 'Unauthorized: You do not have permission to mutate booking %', p_booking_id;
  END IF;

  v_current := COALESCE(v_booking.booking_status, v_booking.status);

  CASE p_new_status
    WHEN 'CONFIRMED' THEN
      IF NOT (v_is_service OR v_is_owner) THEN
        RAISE EXCEPTION 'Unauthorized: Only listing owner can confirm booking %', p_booking_id;
      END IF;
    WHEN 'IN_USE' THEN
      IF NOT (v_is_service OR v_is_renter OR v_is_owner) THEN
        RAISE EXCEPTION 'Unauthorized: Cannot start rental for booking %', p_booking_id;
      END IF;
    WHEN 'RETURNED' THEN
      IF NOT (v_is_service OR v_is_renter) THEN
        RAISE EXCEPTION 'Unauthorized: Only renter can initiate return for booking %', p_booking_id;
      END IF;
    WHEN 'COMPLETED' THEN
      IF NOT (v_is_service OR v_is_owner) THEN
        RAISE EXCEPTION 'Unauthorized: Only listing owner can complete return for booking %', p_booking_id;
      END IF;
    WHEN 'DISPUTED' THEN
      IF NOT (v_is_service OR v_is_renter OR v_is_owner) THEN
        RAISE EXCEPTION 'Unauthorized: Only participants can file dispute on booking %', p_booking_id;
      END IF;
    WHEN 'NO_SHOW' THEN
      IF NOT (v_is_service OR v_is_owner) THEN
        RAISE EXCEPTION 'Unauthorized: Only listing owner can mark NO_SHOW on booking %', p_booking_id;
      END IF;
    WHEN 'CANCELLED' THEN
      IF v_current = 'CONFIRMED' AND v_booking.escrow_status = 'NOT_HELD' AND NOT (v_is_service OR v_is_owner) THEN
        RAISE EXCEPTION 'Unauthorized: Renter cannot directly cancel a confirmed owner-collects booking';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported direct status transition to: %', p_new_status;
  END CASE;

  CASE v_current
    WHEN 'PENDING_PAYMENT' THEN
      IF p_new_status IN ('PENDING', 'CONFIRMED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
    WHEN 'PENDING' THEN
      IF p_new_status IN ('CONFIRMED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
    WHEN 'CONFIRMED' THEN
      IF p_new_status IN ('IN_USE', 'CANCELLED', 'NO_SHOW') THEN v_is_valid := TRUE; END IF;
    WHEN 'IN_USE' THEN
      IF p_new_status IN ('RETURNED', 'COMPLETED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'RETURNED' THEN
      IF p_new_status IN ('COMPLETED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'DISPUTED' THEN
      IF p_new_status IN ('COMPLETED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
  END CASE;

  IF NOT v_is_valid THEN
    RAISE EXCEPTION 'Invalid booking transition: % -> % (booking: %)', v_current, p_new_status, p_booking_id;
  END IF;

  -- Multi-unit fleet capacity check on CONFIRMED (no duplicate reason='BOOKING' insert into blocked_dates!)
  IF p_new_status = 'CONFIRMED' THEN
    SELECT * INTO v_cap
    FROM public._check_fleet_interval_capacity(
      v_booking.listing_id,
      v_booking.start_date,
      GREATEST(v_booking.end_date, v_booking.start_date + 1),
      COALESCE(v_booking.units_requested, 1),
      v_booking.id,
      NULL
    );

    IF NOT COALESCE(v_cap.has_capacity, false) THEN
      RAISE EXCEPTION 'Booking conflict: insufficient fleet capacity to confirm booking %', p_booking_id;
    END IF;
  ELSIF p_new_status IN ('CANCELLED', 'COMPLETED', 'NO_SHOW') THEN
    DELETE FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id;
  END IF;

  IF p_new_status = 'CONFIRMED' THEN
    UPDATE public.bookings
    SET booking_status = 'CONFIRMED',
        status = 'CONFIRMED',
        confirmed_at = COALESCE(confirmed_at, NOW()),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'IN_USE' THEN
    UPDATE public.bookings
    SET escrow_status = (CASE
          WHEN COALESCE(payment_model, 'OWNER_COLLECTS') = 'OWNER_COLLECTS' THEN 'NOT_HELD'
          WHEN escrow_status = 'ADVANCE_HELD' THEN 'ADVANCE_HELD'
          ELSE 'FULL_HELD'
        END)::public.escrow_status,
        booking_status = 'IN_USE',
        status = 'IN_USE',
        handover_at = NOW(),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'RETURNED' THEN
    UPDATE public.bookings
    SET booking_status = 'RETURNED',
        status = 'RETURNED',
        returned_at = NOW(),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'COMPLETED' THEN
    UPDATE public.bookings
    SET booking_status = 'COMPLETED',
        status = 'COMPLETED',
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'CANCELLED' THEN
    IF v_booking.escrow_status IN ('ADVANCE_HELD', 'FULL_HELD') THEN
      IF v_booking.escrow_status = 'FULL_HELD' THEN
        v_refund_amount := COALESCE(v_booking.advance_amount, 0) + COALESCE(v_booking.remaining_amount, 0);
      ELSE
        v_refund_amount := COALESCE(v_booking.advance_amount, 0);
      END IF;
      IF v_booking.razorpay_payment_id IS NOT NULL AND v_refund_amount > 0 THEN
        INSERT INTO public.refund_outbox (booking_id, payment_id, amount, reason, status, next_retry_at, created_at, updated_at)
        VALUES (p_booking_id, v_booking.razorpay_payment_id, v_refund_amount, 'Booking cancelled by ' || (CASE WHEN v_is_renter THEN 'renter' ELSE 'owner' END), 'PENDING', NOW(), NOW(), NOW());
      ELSE
        UPDATE public.bookings SET escrow_status = 'REFUNDED' WHERE id = p_booking_id;
      END IF;
    END IF;

    UPDATE public.bookings
    SET booking_status = 'CANCELLED',
        status = 'CANCELLED',
        cancelled_at = NOW(),
        cancellation_reason = CASE
          WHEN v_is_renter THEN 'Cancelled by renter'
          WHEN v_is_owner THEN 'Declined or cancelled by owner'
          ELSE COALESCE(cancellation_reason, 'Cancelled by system')
        END,
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'DISPUTED' THEN
    UPDATE public.bookings
    SET booking_status = 'DISPUTED',
        status = 'DISPUTED',
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  ELSIF p_new_status = 'NO_SHOW' THEN
    UPDATE public.bookings
    SET booking_status = 'NO_SHOW',
        status = 'NO_SHOW',
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  END IF;

  RETURN v_booking;
END;
$$;

-- Upgrade create_booking_transaction (unified hashtextextended lock + fleet capacity math)
CREATE OR REPLACE FUNCTION public.create_booking_transaction(
  p_renter_id UUID,
  p_listing_id UUID,
  p_start_date DATE,
  p_end_date DATE,
  p_quote_id UUID
) RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cap RECORD;
  v_intent RECORD;
  v_listing RECORD;
  v_booking public.bookings;
  v_base_rental NUMERIC(12,2);
  v_platform_fee NUMERIC(12,2);
  v_gst NUMERIC(12,2);
  v_total_amount NUMERIC(12,2);
  v_deposit NUMERIC(12,2);
  v_advance_amount NUMERIC(12,2);
  v_remaining_amount NUMERIC(12,2);
  v_total_days INTEGER;
  v_handover_otp VARCHAR(10);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));

  SELECT * INTO v_booking FROM public.bookings
  WHERE listing_id = p_listing_id
    AND renter_id = p_renter_id
    AND start_date = p_start_date
    AND end_date = p_end_date
    AND status IN ('PENDING', 'PENDING_PAYMENT')
    AND created_at >= NOW() - INTERVAL '30 minutes'
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN v_booking;
  END IF;

  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  SELECT * INTO v_cap
  FROM public._check_fleet_interval_capacity(
    p_listing_id,
    p_start_date,
    GREATEST(p_end_date, p_start_date + 1),
    1,
    NULL,
    NULL
  );

  IF NOT COALESCE(v_cap.has_capacity, false) THEN
    RAISE EXCEPTION 'This item is already booked or blocked for the selected dates';
  END IF;

  SELECT * INTO v_intent FROM public.booking_intents
  WHERE id = p_quote_id AND renter_id = p_renter_id AND status = 'draft';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Valid price quote not found for this user';
  END IF;

  IF v_intent.created_at < NOW() - INTERVAL '15 minutes' THEN
    RAISE EXCEPTION 'The price quote has expired. Please request a new quote';
  END IF;

  IF v_intent.listing_id != p_listing_id OR v_intent.start_date != p_start_date OR v_intent.end_date != p_end_date THEN
    RAISE EXCEPTION 'Quote details do not match the booking request';
  END IF;

  v_total_days := p_end_date - p_start_date;
  v_base_rental := v_intent.rental_amount;
  v_deposit := v_intent.security_deposit;
  v_platform_fee := 0.00;
  v_gst := 0.00;
  v_total_amount := v_intent.total_amount;
  v_advance_amount := 0.00;
  v_remaining_amount := v_total_amount;
  v_handover_otp := lpad(floor(random() * 900000 + 100000)::text, 6, '0');

  INSERT INTO public.bookings (
    id, listing_id, renter_id, start_date, end_date, total_days,
    rental_amount, security_deposit, total_amount,
    status, payment_status, booking_status, escrow_status, payment_model,
    handover_otp, advance_amount, remaining_amount, platform_fee, gst_amount,
    rental_mode, units_requested, created_at, updated_at
  ) VALUES (
    gen_random_uuid(), p_listing_id, p_renter_id, p_start_date, p_end_date, v_total_days,
    v_base_rental, v_deposit, v_total_amount,
    'PENDING', 'UNPAID', 'PENDING', 'NOT_HELD', 'OWNER_COLLECTS',
    v_handover_otp, v_advance_amount, v_remaining_amount, v_platform_fee, v_gst,
    v_intent.rental_mode, 1, NOW(), NOW()
  ) RETURNING * INTO v_booking;

  RETURN v_booking;
END;
$$;

-- Sweep both ended active trips AND expired PENDING_PAYMENT holds in transition_expired_bookings()
CREATE OR REPLACE FUNCTION public.transition_expired_bookings()
RETURNS TABLE (
  transitioned_count INTEGER,
  cleared_blocks_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transitioned INTEGER := 0;
  v_expired_holds INTEGER := 0;
  v_cleared INTEGER := 0;
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
BEGIN
  WITH updated AS (
    UPDATE public.bookings
    SET status = 'COMPLETED',
        booking_status = 'COMPLETED',
        updated_at = NOW()
    WHERE (status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
           OR booking_status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'))
      AND end_date < v_today
    RETURNING id
  )
  SELECT COUNT(*)::INTEGER INTO v_transitioned FROM updated;

  WITH expired_holds AS (
    UPDATE public.bookings
    SET status = 'EXPIRED',
        booking_status = 'EXPIRED',
        updated_at = NOW()
    WHERE status = 'PENDING_PAYMENT'
      AND lock_expires_at IS NOT NULL
      AND lock_expires_at < NOW()
    RETURNING id
  )
  SELECT COUNT(*)::INTEGER INTO v_expired_holds FROM expired_holds;

  WITH deleted AS (
    DELETE FROM public.blocked_dates
    WHERE reason = 'BOOKING'
      AND end_date < v_today
    RETURNING id
  )
  SELECT COUNT(*)::INTEGER INTO v_cleared FROM deleted;

  RETURN QUERY SELECT (v_transitioned + v_expired_holds), v_cleared;
END;
$$;

-- Expose fleet_total_units and fleet_active_units in get_owner_inventory
DROP FUNCTION IF EXISTS public.get_owner_inventory(UUID);

CREATE OR REPLACE FUNCTION public.get_owner_inventory(p_owner_id UUID)
RETURNS TABLE (
  id UUID,
  owner_id UUID,
  title VARCHAR(255),
  description TEXT,
  category VARCHAR(100),
  subcategory VARCHAR(100),
  price_per_day NUMERIC(12,2),
  security_deposit NUMERIC(12,2),
  location VARCHAR(255),
  city VARCHAR(100),
  state VARCHAR(100),
  images JSONB,
  is_available BOOLEAN,
  is_published BOOLEAN,
  status TEXT,
  is_bookable BOOLEAN,
  archived_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  next_booking_date DATE,
  has_future_bookings BOOLEAN,
  offers_self_drive BOOLEAN,
  offers_with_driver BOOLEAN,
  self_drive_price_per_day NUMERIC(10,2),
  with_driver_price_per_day NUMERIC(10,2),
  driver_notes TEXT,
  fleet_total_units INT,
  fleet_active_units INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    l.id,
    l.owner_id,
    l.title,
    l.description,
    l.category,
    l.type AS subcategory,
    l.price_per_day,
    l.security_deposit,
    l.location,
    l.city,
    l.state,
    l.images,
    l.is_available,
    l.is_published,
    l.status,
    l.is_bookable,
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
    COALESCE(l.offers_self_drive, true) AS offers_self_drive,
    COALESCE(l.offers_with_driver, false) AS offers_with_driver,
    l.self_drive_price_per_day,
    l.with_driver_price_per_day,
    l.driver_notes,
    COALESCE(l.fleet_total_units, 1) AS fleet_total_units,
    COALESCE(l.fleet_active_units, 1) AS fleet_active_units
  FROM public.listings l
  WHERE l.owner_id = p_owner_id
    AND l.status <> 'deleted'
    AND l.deleted_at IS NULL
  ORDER BY l.created_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.get_owner_inventory(UUID) TO authenticated, service_role;

-- Register public.fleet_units in supabase_realtime publication safely
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'fleet_units'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.fleet_units;
    END IF;
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
