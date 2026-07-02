-- Update process_payout_split to deduct 1% TDS (v_tds_rate := 0.01) for Section 194-O compliance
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
    COALESCE(v_fund_account_id, 'MOCK_ACCOUNT'),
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
