-- ============================================================================
-- GoRentls — Database Security Audit Hardening Migration
-- File: supabase/migrations/20261029120000_security_audit_hardening.sql
-- Description:
--   1. Zero Plaintext PAN Hard Constraints (R3.2 & VULN-07):
--      - Null and scrub legacy plaintext PAN columns on user_profiles & business_owners
--      - Enforce hard check constraints: chk_user_profiles_pan_null, chk_business_owners_pan_null
--   2. Booking Price Forgery Defense (VULN-04):
--      - Drop permissive client write RLS policies on public.booking_intents
--   3. Storage RLS Hardening on rentals-evidence (VULN-14):
--      - Drop lingering permissive FOR ALL policy on storage.objects
--      - Add folder-scoped INSERT policy without arbitrary delete/overwrite
--   4. Review RLS Hardening against Poisoning & Tampering (VULN-15):
--      - Drop permissive insert_own_reviews OR-union policy
--      - Enforce completed booking check on review creation
--      - Prevent review tampering on owner dispute updates via WITH CHECK and immutability trigger
--   5. Equipment Security Deposit Refund Outbox Insertion (VULN-10):
--      - Enqueue deposit refund into public.refund_outbox in process_payout_split
--   6. Function Search Path Security:
--      - Pin SET search_path = public, pg_temp on all created/altered functions
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. ZERO PLAINTEXT PAN HARD CONSTRAINTS ON LEGACY TABLES (R3.2 & VULN-07)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1a. user_profiles
DO $$ 
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'user_profiles'
  ) THEN
    -- Ensure vaulted columns exist if backfill is needed
    ALTER TABLE public.user_profiles
      ADD COLUMN IF NOT EXISTS pan_ciphertext TEXT,
      ADD COLUMN IF NOT EXISTS pan_hash TEXT,
      ADD COLUMN IF NOT EXISTS pan_last4 TEXT;

    -- One-time backfill legacy plaintext rows into hashed/masked vault
    UPDATE public.user_profiles
    SET 
      pan_ciphertext = COALESCE(pan_ciphertext, 'enc:v1:legacy:' || encode(sha256(pan_number::bytea), 'hex')),
      pan_hash = COALESCE(pan_hash, encode(extensions.hmac(upper(trim(pan_number)), 'compliance_blind_index_salt', 'sha256'), 'hex')),
      pan_last4 = COALESCE(pan_last4, right(trim(pan_number), 4))
    WHERE pan_number IS NOT NULL AND (pan_ciphertext IS NULL OR pan_hash IS NULL OR pan_last4 IS NULL);

    -- Null all plaintext PAN numbers at rest
    UPDATE public.user_profiles
    SET pan_number = NULL
    WHERE pan_number IS NOT NULL;

    -- Drop NOT NULL if present
    ALTER TABLE public.user_profiles ALTER COLUMN pan_number DROP NOT NULL;

    -- Add hard check constraint: pan_number MUST be NULL at rest
    ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS chk_user_profiles_pan_null;
    ALTER TABLE public.user_profiles ADD CONSTRAINT chk_user_profiles_pan_null CHECK (pan_number IS NULL);
  END IF;
END $$;

-- 1b. business_owners
DO $$ 
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'business_owners'
  ) THEN
    -- Ensure vaulted columns exist if backfill is needed
    ALTER TABLE public.business_owners
      ADD COLUMN IF NOT EXISTS pan_ciphertext TEXT,
      ADD COLUMN IF NOT EXISTS pan_hash TEXT,
      ADD COLUMN IF NOT EXISTS pan_last4 TEXT;

    -- One-time backfill legacy plaintext rows into hashed/masked vault
    UPDATE public.business_owners
    SET 
      pan_ciphertext = COALESCE(pan_ciphertext, 'enc:v1:legacy:' || encode(sha256(pan_number::bytea), 'hex')),
      pan_hash = COALESCE(pan_hash, encode(extensions.hmac(upper(trim(pan_number)), 'compliance_blind_index_salt', 'sha256'), 'hex')),
      pan_last4 = COALESCE(pan_last4, right(trim(pan_number), 4))
    WHERE pan_number IS NOT NULL AND (pan_ciphertext IS NULL OR pan_hash IS NULL OR pan_last4 IS NULL);

    -- Null all plaintext PAN numbers at rest
    UPDATE public.business_owners
    SET pan_number = NULL
    WHERE pan_number IS NOT NULL;

    -- Drop NOT NULL if present
    ALTER TABLE public.business_owners ALTER COLUMN pan_number DROP NOT NULL;

    -- Add hard check constraint: pan_number MUST be NULL at rest
    ALTER TABLE public.business_owners DROP CONSTRAINT IF EXISTS chk_business_owners_pan_null;
    ALTER TABLE public.business_owners ADD CONSTRAINT chk_business_owners_pan_null CHECK (pan_number IS NULL);
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. BOOKING PRICE FORGERY PREVENTION ON BOOKING_INTENTS (VULN-04)
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'booking_intents'
  ) THEN
    -- Drop permissive client write policies so price/deposit forging is impossible
    DROP POLICY IF EXISTS insert_booking_intents ON public.booking_intents;
    DROP POLICY IF EXISTS update_booking_intents ON public.booking_intents;
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. STORAGE RLS HARDENING ON RENTALS-EVIDENCE (VULN-14)
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    -- Drop lingering permissive FOR ALL policy that allowed arbitrary delete/overwrite
    DROP POLICY IF EXISTS "Allow authenticated insert/update/delete for rentals-evidence" ON storage.objects;

    -- Install strict folder-scoped upload policy without granting delete/overwrite
    DROP POLICY IF EXISTS "Users can upload own rental evidence" ON storage.objects;
    CREATE POLICY "Users can upload own rental evidence" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'rentals-evidence'
        AND (storage.foldername(name))[1] = (auth.uid())::text
      );
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. REVIEW SYSTEM RLS HARDENING AGAINST POISONING & TAMPERING (VULN-15)
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'reviews'
  ) THEN
    -- Ensure dispute tracking columns and owner_id exist
    ALTER TABLE public.reviews
      ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS comment TEXT,
      ADD COLUMN IF NOT EXISTS dispute_status TEXT,
      ADD COLUMN IF NOT EXISTS dispute_reason TEXT,
      ADD COLUMN IF NOT EXISTS disputed_at TIMESTAMPTZ;

    -- Drop permissive insert_own_reviews OR-union policy
    DROP POLICY IF EXISTS "insert_own_reviews" ON public.reviews;

    -- Strictly enforce completed booking check on review creation
    DROP POLICY IF EXISTS "Renters with completed bookings can insert reviews" ON public.reviews;
    CREATE POLICY "Renters with completed bookings can insert reviews"
      ON public.reviews FOR INSERT
      TO authenticated
      WITH CHECK (
        auth.uid() = reviewer_id
        AND EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.id = booking_id
            AND b.renter_id = auth.uid()
            AND b.status = 'COMPLETED'
        )
      );

    -- Replace owner dispute update policy with strict WITH CHECK preventing core review tampering
    DROP POLICY IF EXISTS "Owners can flag dispute reviews" ON public.reviews;
    CREATE POLICY "Owners can flag dispute reviews"
      ON public.reviews FOR UPDATE
      TO authenticated
      USING (
        (SELECT auth.uid()) = owner_id
      )
      WITH CHECK (
        (SELECT auth.uid()) = owner_id
        AND EXISTS (
          SELECT 1 FROM public.reviews r
          WHERE r.id = reviews.id
            AND r.rating = reviews.rating
            AND r.review_text IS NOT DISTINCT FROM reviews.review_text
            AND r.comment IS NOT DISTINCT FROM reviews.comment
            AND r.booking_id = reviews.booking_id
            AND r.reviewer_id = reviews.reviewer_id
        )
      );
  END IF;
END $$;

-- Defense-in-depth trigger to guarantee core review fields cannot be altered by non-admins
CREATE OR REPLACE FUNCTION public.protect_review_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_admin(auth.uid()) THEN
    IF NEW.rating IS DISTINCT FROM OLD.rating OR
       NEW.review_text IS DISTINCT FROM OLD.review_text OR
       NEW.comment IS DISTINCT FROM OLD.comment OR
       NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id OR
       NEW.owner_id IS DISTINCT FROM OLD.owner_id OR
       NEW.booking_id IS DISTINCT FROM OLD.booking_id THEN
      RAISE EXCEPTION 'CANNOT_ALTER_REVIEW_CORE_FIELDS: rating and review text are immutable'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.protect_review_immutability() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.protect_review_immutability() TO service_role;

DROP TRIGGER IF EXISTS trg_protect_review_immutability ON public.reviews;
CREATE TRIGGER trg_protect_review_immutability
  BEFORE UPDATE ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_review_immutability();


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. EQUIPMENT SECURITY DEPOSIT REFUND OUTBOX INSERTION (VULN-10)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.process_payout_split(
  p_booking_id UUID,
  p_owner_annual_running NUMERIC
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_base NUMERIC(12,2);
  v_platform_fee NUMERIC(12,2);
  v_tcs_amount NUMERIC(12,2);
  v_tds_amount NUMERIC(12,2);
  v_deposit_bal NUMERIC(12,2);
  v_owner_gross NUMERIC(12,2);
  v_net_payout_amount NUMERIC(12,2);
  v_fund_account_id VARCHAR(100);
  v_owner_id UUID;
  v_escrow_bal NUMERIC(12,2);
  v_payment_id VARCHAR(100);
  v_tcs_rate NUMERIC(4,2) := 0.01; -- 1.00% TCS (Section 52 CGST)
  v_tds_rate NUMERIC(4,2) := 0.01; -- 1.00% TDS (Section 194-O)
BEGIN
  -- A. Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  -- B. Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing owner not found';
  END IF;

  -- C. Validate RENTER_ESCROW balance matches total rental subtotal
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_escrow_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'RENTER_ESCROW';

  IF v_escrow_bal != (v_booking.total_amount - v_booking.security_deposit) THEN
    RAISE EXCEPTION 'Escrow balance % does not match expected % for booking %', v_escrow_bal, (v_booking.total_amount - v_booking.security_deposit), p_booking_id;
  END IF;

  v_base := v_booking.total_amount - v_booking.security_deposit - v_booking.platform_fee - v_booking.gst_amount;
  v_platform_fee := v_booking.platform_fee;
  
  -- TCS is 1% of net taxable value (base + GST)
  v_tcs_amount := ROUND((v_base + v_booking.gst_amount) * v_tcs_rate, 2);
  
  -- Resolve SECURITY_HOLD balance
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_deposit_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'SECURITY_HOLD';

  v_owner_gross := v_base;
  
  -- TDS calculation (1% of gross if YTD + gross > 5L)
  IF (p_owner_annual_running + v_owner_gross) > 500000.00 THEN
    v_tds_amount := ROUND(v_owner_gross * v_tds_rate, 2);
  ELSE
    v_tds_amount := 0.00;
  END IF;

  v_net_payout_amount := v_base - v_tcs_amount - v_tds_amount;

  -- D. Ledger Posts: Platform Fee & Taxes Splits
  -- Allocate base to owner escrow: DEBIT RENTER_ESCROW, CREDIT OWNER_ESCROW
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'OWNER_ESCROW', 'CREDIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());

  -- Platform commission: DEBIT RENTER_ESCROW, CREDIT PLATFORM_FEE
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'PLATFORM_FEE', 'CREDIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());

  -- TCS withholding: DEBIT OWNER_ESCROW, CREDIT TAX_TCS
  IF v_tcs_amount > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'DEBIT', v_tcs_amount, 'TCS collected under CGST Section 52', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'TAX_TCS', 'CREDIT', v_tcs_amount, 'TCS collected under CGST Section 52', NULL, NOW());
  END IF;

  -- TDS withholding: DEBIT OWNER_ESCROW, CREDIT TAX_TDS
  IF v_tds_amount > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'OWNER_ESCROW', 'DEBIT', v_tds_amount, 'TDS withheld under Section 194-O', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'TAX_TDS', 'CREDIT', v_tds_amount, 'TDS withheld under Section 194-O', NULL, NOW());
  END IF;

  -- Refund security deposit back to renter (released to bank): DEBIT SECURITY_HOLD, CREDIT BANK_SETTLEMENT
  IF v_deposit_bal > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'SECURITY_HOLD', 'DEBIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT', 'CREDIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());

    -- Resolve valid payment ID for Razorpay refund
    v_payment_id := COALESCE(
      v_booking.razorpay_payment_id,
      (SELECT razorpay_payment_id FROM public.payments WHERE booking_id = p_booking_id AND razorpay_payment_id IS NOT NULL ORDER BY created_at DESC LIMIT 1),
      'PAYMENT_PENDING'
    );

    -- Enqueue deposit refund into refund_outbox for automated Razorpay refund execution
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

REVOKE EXECUTE ON FUNCTION public.process_payout_split(UUID, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_payout_split(UUID, NUMERIC) TO service_role;
