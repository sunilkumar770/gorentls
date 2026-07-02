-- 1. Update create_booking_transaction to include transaction-level advisory locks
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
  v_has_overlap BOOLEAN;
  v_is_blocked BOOLEAN;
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
BEGIN
  -- Acquire advisory lock for this listing ID to serialize booking attempts at transaction level
  PERFORM pg_advisory_xact_lock(hashtext(p_listing_id::text));

  -- Lock listing using FOR UPDATE to serialize booking attempts for this listing
  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  -- Check overlapping bookings (excluding cancelled/rejected/expired, and excluding expired PENDING_PAYMENT drafts > 15m)
  SELECT EXISTS (
    SELECT 1 FROM public.bookings
    WHERE listing_id = p_listing_id
      AND status NOT IN ('CANCELLED', 'REJECTED', 'EXPIRED')
      AND NOT (
        status = 'PENDING_PAYMENT' 
        AND created_at < NOW() - INTERVAL '15 minutes'
      )
      AND (start_date <= p_end_date AND end_date >= p_start_date)
  ) INTO v_has_overlap;

  IF v_has_overlap THEN
    RAISE EXCEPTION 'This item is already booked for the selected dates';
  END IF;

  -- Check manual blocks in blocked_dates table
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_dates
    WHERE listing_id = p_listing_id
      AND (start_date <= p_end_date AND end_date >= p_start_date)
  ) INTO v_is_blocked;

  IF v_is_blocked THEN
    RAISE EXCEPTION 'This item is blocked for the selected dates';
  END IF;

  -- Retrieve and validate the pricing intent quote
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

  -- Perform final calculation splits
  v_total_days := p_end_date - p_start_date;
  v_base_rental := v_intent.rental_amount;
  v_deposit := v_intent.security_deposit;
  v_platform_fee := ROUND(v_base_rental * 0.05, 2);
  v_gst := 0.00; -- GST is 0% in Phase 1
  v_total_amount := v_intent.total_amount;
  
  -- Deposit is always collected upfront; advancePct applies only to the subtotal
  v_advance_amount := ROUND((v_base_rental + v_platform_fee + v_gst) * v_intent.advance_pct, 2) + v_deposit;
  v_remaining_amount := v_total_amount - v_advance_amount;

  -- Create booking record in PENDING_PAYMENT status
  INSERT INTO public.bookings (
    id,
    listing_id,
    renter_id,
    start_date,
    end_date,
    total_days,
    rental_amount,
    security_deposit,
    total_amount,
    status,
    payment_status,
    booking_status,
    escrow_status,
    advance_amount,
    remaining_amount,
    platform_fee,
    gst_amount,
    created_at,
    updated_at
  ) VALUES (
    gen_random_uuid(),
    p_listing_id,
    p_renter_id,
    p_start_date,
    p_end_date,
    v_total_days,
    v_base_rental,
    v_deposit,
    v_total_amount,
    'PENDING_PAYMENT',
    'PENDING',
    'PENDING_PAYMENT',
    'PENDING',
    v_advance_amount,
    v_remaining_amount,
    v_platform_fee,
    v_gst,
    NOW(),
    NOW()
  ) RETURNING * INTO v_booking;

  -- Mark the booking intent as converted to prevent reuse
  UPDATE public.booking_intents SET status = 'converted' WHERE id = p_quote_id;

  RETURN v_booking;
END;
$$;


-- 2. Define standard table-level overlap check trigger to prevent double-booking at all entry points
CREATE OR REPLACE FUNCTION public.check_booking_overlap()
RETURNS TRIGGER AS $$
DECLARE
  v_has_overlap BOOLEAN;
BEGIN
  -- We only validate status of bookings that are active
  IF NEW.status IN ('CANCELLED', 'REJECTED', 'EXPIRED') THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.bookings
    WHERE listing_id = NEW.listing_id
      AND id != NEW.id
      AND status NOT IN ('CANCELLED', 'REJECTED', 'EXPIRED')
      AND NOT (
        status = 'PENDING_PAYMENT' 
        AND created_at < NOW() - INTERVAL '15 minutes'
      )
      AND (start_date <= NEW.end_date AND end_date >= NEW.start_date)
  ) INTO v_has_overlap;

  IF v_has_overlap THEN
    RAISE EXCEPTION 'Double-booking prevention: Selected dates (% to %) overlap with an existing active booking for this item.', NEW.start_date, NEW.end_date;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_booking_overlap ON public.bookings;
CREATE TRIGGER trg_prevent_booking_overlap
  BEFORE INSERT OR UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.check_booking_overlap();
