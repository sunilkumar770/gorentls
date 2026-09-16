-- Migration: 20260910183000_add_car_rental_modes_and_harden.sql
-- Description: Forward-only migration adding car rental mode columns, booking rental_mode, and updating inventory RPC

-- 1. Safely add car rental mode columns to public.listings
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS offers_self_drive BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS offers_with_driver BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS self_drive_price_per_day NUMERIC(10,2) NULL,
  ADD COLUMN IF NOT EXISTS with_driver_price_per_day NUMERIC(10,2) NULL,
  ADD COLUMN IF NOT EXISTS driver_notes TEXT NULL;

-- 2. Safely add rental_mode to public.bookings
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS rental_mode VARCHAR(30) NULL;

-- 3. Safely add rental_mode to public.booking_intents if present
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'booking_intents') THEN
    ALTER TABLE public.booking_intents
      ADD COLUMN IF NOT EXISTS rental_mode VARCHAR(30) NULL;
  END IF;
END $$;

-- 4. Backfill existing active car listings so they default to self_drive
UPDATE public.listings
SET offers_self_drive = TRUE,
    self_drive_price_per_day = price_per_day
WHERE LOWER(category) IN ('car', 'cars')
  AND (offers_self_drive = FALSE AND offers_with_driver = FALSE)
  AND price_per_day IS NOT NULL
  AND price_per_day > 0;

-- 5. Backfill historical bookings for cars to SELF_DRIVE
UPDATE public.bookings
SET rental_mode = 'SELF_DRIVE'
WHERE rental_mode IS NULL
  AND listing_id IN (
    SELECT id FROM public.listings WHERE LOWER(category) IN ('car', 'cars')
  );

-- Backfill booking intents to SELF_DRIVE for cars
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'booking_intents') THEN
    UPDATE public.booking_intents
    SET rental_mode = 'SELF_DRIVE'
    WHERE rental_mode IS NULL
      AND listing_id IN (
        SELECT id FROM public.listings WHERE LOWER(category) IN ('car', 'cars')
      );
  END IF;
END $$;

-- 6. Add constraint on bookings rental_mode idempotently
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_rental_mode_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_rental_mode_check
      CHECK (rental_mode IN ('SELF_DRIVE', 'WITH_DRIVER') OR rental_mode IS NULL);
  END IF;
END $$;

-- 7. Performance indexes
CREATE INDEX IF NOT EXISTS idx_listings_car_modes ON public.listings(category, offers_self_drive, offers_with_driver);
CREATE INDEX IF NOT EXISTS idx_bookings_rental_mode ON public.bookings(rental_mode);

-- 8. Refresh get_owner_inventory RPC to expose the 5 new car columns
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
  driver_notes TEXT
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
        AND UPPER(COALESCE(b.booking_status, b.status, '')) IN ('PENDING', 'CONFIRMED', 'IN_USE', 'IN_PROGRESS', 'RETURNED', 'DISPUTED')
        AND b.start_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE
    ) AS next_booking_date,
    public.listing_has_future_bookings(l.id) AS has_future_bookings,
    COALESCE(l.offers_self_drive, FALSE) AS offers_self_drive,
    COALESCE(l.offers_with_driver, FALSE) AS offers_with_driver,
    l.self_drive_price_per_day,
    l.with_driver_price_per_day,
    l.driver_notes
  FROM public.listings l
  WHERE l.owner_id = p_owner_id
    AND l.status <> 'deleted'
  ORDER BY l.created_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.get_owner_inventory(UUID) TO authenticated, service_role;

-- 9. Refresh create_booking_transaction to persist rental_mode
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

  -- Create booking record in PENDING_PAYMENT status with rental_mode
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
    rental_mode,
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
    v_intent.rental_mode,
    NOW(),
    NOW()
  ) RETURNING * INTO v_booking;

  -- Mark the booking intent as converted to prevent reuse
  UPDATE public.booking_intents SET status = 'converted' WHERE id = p_quote_id;

  RETURN v_booking;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_booking_transaction(UUID, UUID, DATE, DATE, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_booking_transaction(UUID, UUID, DATE, DATE, UUID) TO service_role;

-- 10. Record migration in schema_migrations
INSERT INTO supabase_migrations.schema_migrations (version) 
VALUES ('20260910183000') 
ON CONFLICT (version) DO NOTHING;

-- 11. Invalidate and reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
