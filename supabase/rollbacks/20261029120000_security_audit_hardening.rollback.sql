-- ============================================================================
-- GoRentls — Database Security Audit Hardening Rollback Script
-- File: supabase/migrations/20261029120000_security_audit_hardening.rollback.sql
-- Description:
--   Symmetrically rolls back all changes introduced in 20261029120000_security_audit_hardening.sql:
--   1. Drop zero plaintext constraints (chk_user_profiles_pan_null, chk_business_owners_pan_null)
--   2. Restore booking_intents write policies (insert_booking_intents, update_booking_intents)
--   3. Restore storage policy on rentals-evidence (Allow authenticated insert/update/delete)
--   4. Restore reviews policies (insert_own_reviews, baseline Owners can flag dispute reviews)
--   5. Restore process_payout_split to pre-hardening baseline (without refund_outbox queueing)
-- ============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. ROLLBACK: ZERO PLAINTEXT PAN CONSTRAINTS
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'user_profiles'
  ) THEN
    ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS chk_user_profiles_pan_null;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'business_owners'
  ) THEN
    ALTER TABLE public.business_owners DROP CONSTRAINT IF EXISTS chk_business_owners_pan_null;
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. ROLLBACK: RESTORE BOOKING_INTENTS WRITE POLICIES
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'booking_intents'
  ) THEN
    DROP POLICY IF EXISTS insert_booking_intents ON public.booking_intents;
    CREATE POLICY insert_booking_intents ON public.booking_intents
      FOR INSERT TO authenticated
      WITH CHECK (renter_id = auth.uid());

    DROP POLICY IF EXISTS update_booking_intents ON public.booking_intents;
    CREATE POLICY update_booking_intents ON public.booking_intents
      FOR UPDATE TO authenticated
      USING (renter_id = auth.uid());
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. ROLLBACK: RESTORE RENTALS-EVIDENCE STORAGE POLICY
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "Users can upload own rental evidence" ON storage.objects;

    DROP POLICY IF EXISTS "Allow authenticated insert/update/delete for rentals-evidence" ON storage.objects;
    CREATE POLICY "Allow authenticated insert/update/delete for rentals-evidence" ON storage.objects
      FOR ALL TO authenticated
      USING (bucket_id = 'rentals-evidence')
      WITH CHECK (bucket_id = 'rentals-evidence');
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. ROLLBACK: RESTORE REVIEWS POLICIES & DROP IMMUTABILITY TRIGGER
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'reviews'
  ) THEN
    -- Drop trigger and function
    DROP TRIGGER IF EXISTS trg_protect_review_immutability ON public.reviews;

    -- Drop tightened policies
    DROP POLICY IF EXISTS "Renters with completed bookings can insert reviews" ON public.reviews;
    DROP POLICY IF EXISTS "Owners can flag dispute reviews" ON public.reviews;

    -- Restore permissive insert_own_reviews
    DROP POLICY IF EXISTS "insert_own_reviews" ON public.reviews;
    CREATE POLICY "insert_own_reviews" ON public.reviews
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT auth.uid()) = reviewer_id);

    -- Restore baseline owner dispute policy
    CREATE POLICY "Owners can flag dispute reviews" ON public.reviews
      FOR UPDATE TO authenticated
      USING (auth.uid() = owner_id OR auth.uid() = reviewer_id);
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.protect_review_immutability();


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. ROLLBACK: RESTORE PROCESS_PAYOUT_SPLIT TO PRE-HARDENING DEFINITION
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.process_payout_split(
  p_booking_id UUID,
  p_owner_annual_running NUMERIC
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
  v_tcs_rate NUMERIC(4,2) := 0.01;
  v_tds_rate NUMERIC(4,2) := 0.01;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing owner not found';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_escrow_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'RENTER_ESCROW';

  IF v_escrow_bal != (v_booking.total_amount - v_booking.security_deposit) THEN
    RAISE EXCEPTION 'Escrow balance % does not match expected % for booking %', v_escrow_bal, (v_booking.total_amount - v_booking.security_deposit), p_booking_id;
  END IF;

  v_base := v_booking.total_amount - v_booking.security_deposit - v_booking.platform_fee - v_booking.gst_amount;
  v_platform_fee := v_booking.platform_fee;
  
  v_tcs_amount := ROUND((v_base + v_booking.gst_amount) * v_tcs_rate, 2);
  
  SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0)
  INTO v_deposit_bal
  FROM public.ledger_transactions
  WHERE booking_id = p_booking_id AND account = 'SECURITY_HOLD';

  v_owner_gross := v_base;
  
  IF (p_owner_annual_running + v_owner_gross) > 500000.00 THEN
    v_tds_amount := ROUND(v_owner_gross * v_tds_rate, 2);
  ELSE
    v_tds_amount := 0.00;
  END IF;

  v_net_payout_amount := v_base - v_tcs_amount - v_tds_amount;

  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'OWNER_ESCROW', 'CREDIT', v_base, 'Payout split: base rental allocated to owner', NULL, NOW());

  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'RENTER_ESCROW', 'DEBIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());
  INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
  VALUES (p_booking_id, 'PLATFORM_FEE', 'CREDIT', v_platform_fee, 'Payout split: platform commission', NULL, NOW());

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

  IF v_deposit_bal > 0 THEN
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'SECURITY_HOLD', 'DEBIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());
    INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at)
    VALUES (p_booking_id, 'BANK_SETTLEMENT', 'CREDIT', v_deposit_bal, 'Security deposit refunded to renter', NULL, NOW());
  END IF;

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
    COALESCE(v_fund_account_id, 'MOCK_ACCOUNT'),
    NOW(),
    NOW(),
    NOW()
  );

  UPDATE public.bookings
  SET escrow_status = 'READY_FOR_PAYOUT',
      booking_status = 'COMPLETED',
      status = 'COMPLETED',
      updated_at = NOW()
  WHERE id = p_booking_id;
END;
$$;
