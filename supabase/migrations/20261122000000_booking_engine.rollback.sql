-- ==============================================================================
-- Rollback Migration: Booking Engine & Availability Matrix
-- Version: 20261122000000
-- ==============================================================================

BEGIN;

-- Restore previous confirm_payment_and_booking implementation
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
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Booking not found');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
    INSERT INTO public.payments (id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
    VALUES (gen_random_uuid(), p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
  END IF;

  UPDATE public.bookings
  SET 
    escrow_status = p_escrow_status,
    payment_status = p_payment_status,
    status = p_status,
    booking_status = p_booking_status,
    razorpay_payment_id = p_payment_id,
    updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object('success', true, 'booking_id', p_booking_id);
END;
$$;

DROP FUNCTION IF EXISTS public.get_listing_unavailable_ranges(UUID, DATE, DATE);
DROP FUNCTION IF EXISTS public.acquire_booking_lock(UUID, VARCHAR, DATE, DATE, INT);

DROP INDEX IF EXISTS public.idx_blocked_dates_range;
DROP INDEX IF EXISTS public.idx_bookings_stale_locks;
DROP INDEX IF EXISTS public.idx_bookings_availability;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS prevent_overlapping_active_bookings;

ALTER TABLE public.bookings
    DROP COLUMN IF EXISTS lock_expires_at,
    DROP COLUMN IF EXISTS balance_handover_paise,
    DROP COLUMN IF EXISTS advance_amount_paise,
    DROP COLUMN IF EXISTS total_trip_paise,
    DROP COLUMN IF EXISTS deposit_paise,
    DROP COLUMN IF EXISTS gst_paise,
    DROP COLUMN IF EXISTS platform_fee_paise,
    DROP COLUMN IF EXISTS base_rental_paise,
    DROP COLUMN IF EXISTS booking_range,
    DROP COLUMN IF EXISTS rental_mode;

COMMIT;
