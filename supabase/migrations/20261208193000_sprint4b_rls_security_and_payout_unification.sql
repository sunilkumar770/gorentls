-- ============================================================================
-- Migration: 20261208193000_sprint4b_rls_security_and_payout_unification.sql
-- Purpose:   Sprint 4B (PR 2) + Supabase Security Audit Remediation
--            - A.1-A.9: RLS hardening, view security_invoker, RPC EXECUTE revokes,
--              and storage bucket/policy hardening.
--            - B.1: acquire_booking_lock with service_role p_renter_id, full
--              listing eligibility checks, and self-booking rejection.
--            - B.2: process_payout_split with 0.1% TDS (194-O), ADVANCE_HELD +
--              FULL_HELD support, and duplicate payout guard.
--            - B.3: Schema contract columns (handover_logs odometer_reading,
--              fuel_level, and pending remediation columns/tables).
-- ============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- A.1 public.owner_payout_accounts (F-03)
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Users can manage their own payout account" ON public.owner_payout_accounts;
DROP POLICY IF EXISTS "Users can view their own payout account" ON public.owner_payout_accounts;

CREATE POLICY "Users can view their own payout account"
  ON public.owner_payout_accounts
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = owner_id
    OR public.is_admin((SELECT auth.uid()))
  );

REVOKE INSERT, UPDATE, DELETE ON public.owner_payout_accounts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.protect_payout_account_status_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_privileged BOOLEAN;
BEGIN
  v_is_privileged := (
    current_setting('request.jwt.claim.role', true) = 'service_role'
    OR ((SELECT auth.uid()) IS NOT NULL AND public.is_admin((SELECT auth.uid())))
  );

  IF NOT v_is_privileged THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IS DISTINCT FROM 'PENDING'
         OR NEW.verified_at IS NOT NULL
         OR NEW.razorpay_contact_id IS NOT NULL
         OR NEW.fund_account_id IS NOT NULL
         OR NEW.account_number_ciphertext IS NOT NULL
         OR NEW.account_number_hash IS NOT NULL
         OR NEW.bank_account_number_masked IS NOT NULL THEN
        RAISE EXCEPTION 'Unauthorized: Only service_role or administrators can set protected payout account fields'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.status IS DISTINCT FROM OLD.status
         OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
         OR NEW.razorpay_contact_id IS DISTINCT FROM OLD.razorpay_contact_id
         OR NEW.fund_account_id IS DISTINCT FROM OLD.fund_account_id
         OR NEW.account_number_ciphertext IS DISTINCT FROM OLD.account_number_ciphertext
         OR NEW.account_number_hash IS DISTINCT FROM OLD.account_number_hash
         OR NEW.bank_account_number_masked IS DISTINCT FROM OLD.bank_account_number_masked THEN
        RAISE EXCEPTION 'Unauthorized: Only service_role or administrators can modify protected payout account fields'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_payout_account_status_update ON public.owner_payout_accounts;
CREATE TRIGGER trg_protect_payout_account_status_update
  BEFORE INSERT OR UPDATE ON public.owner_payout_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_payout_account_status_update();

-- ─────────────────────────────────────────────────────────────────────────────
-- A.2 public.user_subscriptions
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Users can update their own subscriptions" ON public.user_subscriptions;
DROP POLICY IF EXISTS "Users can insert their own subscriptions" ON public.user_subscriptions;
DROP POLICY IF EXISTS "Users can view their own subscriptions" ON public.user_subscriptions;

CREATE POLICY "Users can view their own subscriptions"
  ON public.user_subscriptions
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.user_subscriptions FROM anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- A.3 public.reviews
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Reviews are viewable by everyone" ON public.reviews;
DROP POLICY IF EXISTS "Renters can create reviews" ON public.reviews;
DROP POLICY IF EXISTS "Renters can update their own reviews" ON public.reviews;

-- ─────────────────────────────────────────────────────────────────────────────
-- A.4 public.booking_enquiries
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Owners and admins can update listing enquiries" ON public.booking_enquiries;
DROP POLICY IF EXISTS "Owners can update enquiry status" ON public.booking_enquiries;
DROP POLICY IF EXISTS "Owners can update their received enquiries" ON public.booking_enquiries;

CREATE POLICY "Owners and admins can update listing enquiries"
  ON public.booking_enquiries
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = booking_enquiries.listing_id
        AND (l.owner_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))
    )
  )
  WITH CHECK (
    status IN ('PENDING', 'CONTACTED', 'CONVERTED', 'REJECTED')
    AND EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = booking_enquiries.listing_id
        AND (l.owner_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))
    )
  );

REVOKE UPDATE ON public.booking_enquiries FROM anon, authenticated;
GRANT UPDATE (status) ON public.booking_enquiries TO authenticated;
GRANT UPDATE ON public.booking_enquiries TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- A.5 public.blocked_dates
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Listing owners can manage blocked dates" ON public.blocked_dates;
DROP POLICY IF EXISTS "Listing owners can insert manual blocked dates" ON public.blocked_dates;
DROP POLICY IF EXISTS "Listing owners can update manual blocked dates" ON public.blocked_dates;
DROP POLICY IF EXISTS "Listing owners can delete manual blocked dates" ON public.blocked_dates;

CREATE POLICY "Listing owners can insert manual blocked dates"
  ON public.blocked_dates
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reason IS DISTINCT FROM 'BOOKING'
    AND EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_id
        AND l.owner_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "Listing owners can update manual blocked dates"
  ON public.blocked_dates
  FOR UPDATE
  TO authenticated
  USING (
    reason IS DISTINCT FROM 'BOOKING'
    AND EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_id
        AND l.owner_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    reason IS DISTINCT FROM 'BOOKING'
    AND EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_id
        AND l.owner_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "Listing owners can delete manual blocked dates"
  ON public.blocked_dates
  FOR DELETE
  TO authenticated
  USING (
    reason IS DISTINCT FROM 'BOOKING'
    AND EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_id
        AND l.owner_id = (SELECT auth.uid())
    )
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- A.6 public.system_config
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Allow admins full access to system_config" ON public.system_config;

CREATE POLICY "Allow admins full access to system_config"
  ON public.system_config
  FOR ALL
  TO authenticated
  USING (public.is_admin((SELECT auth.uid())))
  WITH CHECK (public.is_admin((SELECT auth.uid())));

-- ─────────────────────────────────────────────────────────────────────────────
-- A.7 Views (security_invoker = true) & public.users_public
-- ─────────────────────────────────────────────────────────────────────────────
ALTER VIEW IF EXISTS public.trust_scores SET (security_invoker = true);
ALTER VIEW IF EXISTS public.listing_review_stats SET (security_invoker = true);
ALTER VIEW IF EXISTS public.store_public_ratings SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_compliance_audit_store_register SET (security_invoker = true);

CREATE OR REPLACE VIEW public.schema_columns
WITH (security_invoker = true) AS
SELECT
  c.relname::text AS table_name,
  a.attname::text AS column_name,
  t.typname::text AS data_type
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid
JOIN pg_type t ON t.oid = a.atttypid
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'v', 'm', 'p')
  AND a.attnum > 0
  AND NOT a.attisdropped;

REVOKE ALL ON public.schema_columns FROM anon, authenticated, PUBLIC;
GRANT SELECT ON public.schema_columns TO service_role;

DO $$
BEGIN
  IF to_regclass('public.users_public') IS NOT NULL THEN
    REVOKE SELECT ON public.users_public FROM anon;
    GRANT SELECT ON public.users_public TO authenticated;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- A.9 Storage Hardening
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    UPDATE storage.buckets
    SET public = false
    WHERE id = 'rentals-evidence';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "Owners can update own KYC documents" ON storage.objects;
    CREATE POLICY "Owners can update own KYC documents"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'kyc-documents-private'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      )
      WITH CHECK (
        bucket_id = 'kyc-documents-private'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      );
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- B.1 acquire_booking_lock (F-04)
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT);
DROP FUNCTION IF EXISTS public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID);

CREATE OR REPLACE FUNCTION public.acquire_booking_lock(
  p_listing_id UUID,
  p_rental_mode VARCHAR,
  p_start_date DATE,
  p_end_date DATE,
  p_lock_minutes INT DEFAULT 10,
  p_renter_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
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
  v_conflicting_booking UUID;
  v_conflicting_block UUID;
  v_booking_id UUID;
  v_lock_expires TIMESTAMPTZ;
  v_requested_range DATERANGE;
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    v_renter_id := COALESCE(auth.uid(), p_renter_id);
  ELSE
    v_renter_id := auth.uid();
  END IF;

  IF v_renter_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Please sign in to reserve.');
  END IF;

  IF p_rental_mode NOT IN ('SELF_DRIVE', 'WITH_DRIVER') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_MODE', 'message', 'Invalid rental mode.');
  END IF;

  IF p_end_date <= p_start_date THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_DATES', 'message', 'Drop-off date must be after pickup date.');
  END IF;

  v_requested_range := daterange(p_start_date, p_end_date, '[)');
  v_lock_expires := NOW() + make_interval(mins => p_lock_minutes);

  -- 1. Serialize concurrent lock attempts per listing using 64-bit advisory lock
  PERFORM pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));

  -- 2. Fetch authoritative listing rates & eligibility rules
  SELECT id, owner_id, category, self_drive_rate_paise, with_driver_rate_paise,
         deposit_paise, advance_pct, min_rental_days, price_per_day,
         security_deposit, status, is_published, is_available, is_bookable,
         verification_status, owner_kyc_eligible, driver_option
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
    RETURN jsonb_build_object('success', false, 'code', 'LISTING_NOT_FOUND', 'message', 'Listing is unavailable.');
  END IF;

  -- Reject self-booking
  IF v_listing.owner_id = v_renter_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'SELF_BOOKING_NOT_ALLOWED', 'message', 'Owners cannot book their own listings.');
  END IF;

  -- Category Validation
  IF v_listing.category IS NULL OR LOWER(v_listing.category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_CATEGORY', 'message', 'This vehicle category is not available for booking.');
  END IF;

  -- Driver Option Validation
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

  -- 3. Sweep expired locks on this listing
  UPDATE public.bookings
  SET status = 'EXPIRED', updated_at = NOW()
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

  -- 5. Check active booking conflicts
  SELECT id INTO v_conflicting_booking
  FROM public.bookings
  WHERE listing_id = p_listing_id
    AND status IN ('PENDING_PAYMENT', 'CONFIRMED', 'IN_USE')
    AND booking_range && v_requested_range
  LIMIT 1;

  IF v_conflicting_booking IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'DATE_CONFLICT', 'message', 'Selected dates are no longer available.');
  END IF;

  -- 6. Check owner manual blocks
  SELECT id INTO v_conflicting_block
  FROM public.blocked_dates
  WHERE listing_id = p_listing_id
    AND daterange(start_date, end_date, '[]') && v_requested_range
  LIMIT 1;

  IF v_conflicting_block IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'OWNER_BLOCKED', 'message', 'Vehicle is blocked by the host.');
  END IF;

  -- 7. Server-side authoritative pricing calculation with robust fallback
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

  -- 8. Insert locked booking row populating BOTH integer paise and legacy rupee columns
  BEGIN
    INSERT INTO public.bookings (
      listing_id, renter_id, rental_mode, start_date, end_date,
      base_rental_paise, platform_fee_paise, gst_paise, deposit_paise,
      total_trip_paise, advance_amount_paise, balance_handover_paise,
      total_days, rental_amount, security_deposit, total_amount,
      advance_amount, remaining_amount, platform_fee, gst_amount,
      status, booking_status, payment_status, escrow_status,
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
      'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING', 'PENDING',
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
    'advance_amount_paise', v_advance_amount_paise
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- B.2 process_payout_split (F-07, F-25)
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.process_payout_split(UUID, NUMERIC);

CREATE OR REPLACE FUNCTION public.process_payout_split(
  p_booking_id UUID,
  p_owner_ytd_gross NUMERIC
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_base NUMERIC(12,2);
  v_platform_fee NUMERIC(12,2);
  v_gst_amount NUMERIC(12,2);
  v_tcs_amount NUMERIC(12,2);
  v_tds_amount NUMERIC(12,2);
  v_deposit_bal NUMERIC(12,2);
  v_owner_gross NUMERIC(12,2);
  v_net_payout_amount NUMERIC(12,2);
  v_fund_account_id VARCHAR(100);
  v_owner_id UUID;
  v_escrow_bal NUMERIC(12,2);
  v_payment_id VARCHAR(100);
  v_tcs_rate NUMERIC(6,4) := 0.01;  -- 1.00% TCS (Section 52 CGST)
  v_tds_rate NUMERIC(6,4) := 0.001; -- 0.10% TDS (Section 194-O)
BEGIN
  -- A. Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  -- Guard against duplicate payout
  IF v_booking.booking_status = 'COMPLETED'
     OR v_booking.status = 'COMPLETED'
     OR EXISTS (
       SELECT 1 FROM public.payouts
       WHERE booking_id = p_booking_id
         AND status IS DISTINCT FROM 'FAILED'
     ) THEN
    RAISE EXCEPTION 'Payout already processed or booking % already completed', p_booking_id;
  END IF;

  IF v_booking.escrow_status NOT IN ('ADVANCE_HELD', 'FULL_HELD') THEN
    RAISE EXCEPTION 'Invalid escrow_status % for payout split on booking %', v_booking.escrow_status, p_booking_id;
  END IF;

  -- B. Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing owner not found';
  END IF;

  -- C. Read held RENTER_ESCROW balance (supports both ADVANCE_HELD and FULL_HELD)
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_escrow_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'RENTER_ESCROW';

  IF v_escrow_bal < 0 THEN
    RAISE EXCEPTION 'Negative escrow balance % for booking %', v_escrow_bal, p_booking_id;
  END IF;

  v_gst_amount := COALESCE(v_booking.gst_amount, 0);
  v_platform_fee := LEAST(COALESCE(v_booking.platform_fee, 0), v_escrow_bal);
  v_base := GREATEST(0, v_escrow_bal - v_platform_fee - LEAST(v_gst_amount, GREATEST(0, v_escrow_bal - v_platform_fee)));

  -- TCS is 1% of net taxable value (base + GST)
  v_tcs_amount := ROUND((v_base + v_gst_amount) * v_tcs_rate, 2);

  -- Resolve SECURITY_HOLD balance
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_deposit_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'SECURITY_HOLD';

  v_owner_gross := v_base;

  -- TDS calculation (0.1% of gross under Section 194-O if YTD + gross > 5L)
  IF (COALESCE(p_owner_ytd_gross, 0) + v_owner_gross) > 500000.00 THEN
    v_tds_amount := ROUND(v_owner_gross * v_tds_rate, 2);
  ELSE
    v_tds_amount := 0.00;
  END IF;

  v_net_payout_amount := GREATEST(0, v_base - v_tcs_amount - v_tds_amount);

  -- D. Ledger Posts: Platform Fee & Taxes Splits
  IF v_base > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'CREDIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());
  END IF;

  IF v_platform_fee > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'PLATFORM_FEE', 'CREDIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());
  END IF;

  IF v_tcs_amount > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'DEBIT', v_tcs_amount, 'TCS collected under CGST Section 52', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'TAX_TCS', 'CREDIT', v_tcs_amount, 'TCS collected under CGST Section 52', NULL, NOW());
  END IF;

  IF v_tds_amount > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'DEBIT', v_tds_amount, 'TDS withheld under Section 194-O', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'TAX_TDS', 'CREDIT', v_tds_amount, 'TDS withheld under Section 194-O', NULL, NOW());
  END IF;

  -- Refund security deposit back to renter (released to bank)
  IF v_deposit_bal > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'SECURITY_HOLD', 'DEBIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT', 'CREDIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());

    v_payment_id := COALESCE(
      v_booking.razorpay_payment_id,
      (SELECT razorpay_payment_id FROM public.payments WHERE booking_id = p_booking_id AND razorpay_payment_id IS NOT NULL ORDER BY created_at DESC LIMIT 1),
      'PAYMENT_PENDING'
    );

    INSERT INTO public.refund_outbox (
      booking_id,
      payment_id,
      amount,
      reason,
      status,
      retry_count,
      next_retry_at,
      created_at,
      updated_at
    ) VALUES (
      p_booking_id,
      v_payment_id,
      v_deposit_bal,
      'Equipment security deposit refund',
      'PENDING',
      0,
      NOW(),
      NOW(),
      NOW()
    );
  END IF;

  -- E. Queue Payout Job
  SELECT fund_account_id INTO v_fund_account_id
  FROM public.owner_payout_accounts
  WHERE owner_id = v_owner_id AND status = 'VERIFIED'
  LIMIT 1;

  INSERT INTO public.payouts (
    booking_id,
    owner_id,
    status,
    gross_amount,
    tds_amount,
    net_amount,
    fund_account_id,
    scheduled_at,
    created_at,
    updated_at
  ) VALUES (
    p_booking_id,
    v_owner_id,
    'PENDING',
    v_owner_gross,
    v_tds_amount,
    v_net_payout_amount,
    COALESCE(v_fund_account_id, 'UNCONFIGURED_OWNER_ACCOUNT'),
    NOW(),
    NOW(),
    NOW()
  );

  -- Transition final booking states
  UPDATE public.bookings
  SET escrow_status = 'READY_FOR_PAYOUT',
      booking_status = 'COMPLETED',
      status = 'COMPLETED',
      updated_at = NOW()
  WHERE id = p_booking_id;
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- A.8 SECURITY DEFINER RPC EXECUTE Privileges
-- ─────────────────────────────────────────────────────────────────────────────
REVOKE EXECUTE ON FUNCTION public.check_and_increment_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

REVOKE EXECUTE ON FUNCTION public.cleanup_rate_limit_buckets() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_rate_limit_buckets() TO service_role;

REVOKE EXECUTE ON FUNCTION public.reset_listing_review_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_listing_review_stats() TO service_role;

REVOKE EXECUTE ON FUNCTION public.process_payout_split(UUID, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_payout_split(UUID, NUMERIC) TO service_role;

REVOKE EXECUTE ON FUNCTION public.process_refund_split(UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_refund_split(UUID, NUMERIC, TEXT, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_owner_live_order_count(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_active_blocked_intervals(UUID, DATE, DATE) FROM PUBLIC, anon;

-- ─────────────────────────────────────────────────────────────────────────────
-- B.3 Schema Contract Columns (F-29)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.handover_logs') IS NOT NULL THEN
    ALTER TABLE public.handover_logs
      ADD COLUMN IF NOT EXISTS odometer_reading NUMERIC,
      ADD COLUMN IF NOT EXISTS fuel_level NUMERIC;
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
