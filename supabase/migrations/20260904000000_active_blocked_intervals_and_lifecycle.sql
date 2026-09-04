-- ==============================================================================
-- Migration: 20260904000000_active_blocked_intervals_and_lifecycle.sql
-- Description: Canonical active blocked intervals RPC, active_rental_bookings view,
--              expired booking lifecycle transition, IST timezone pinning,
--              and Realtime publication for Availability Command Center.
-- ==============================================================================

-- 1. Canonical View: active_rental_bookings pinned to IST (Asia/Kolkata)
CREATE OR REPLACE VIEW public.active_rental_bookings AS
SELECT 
  b.id,
  b.listing_id,
  l.owner_id,
  b.renter_id,
  b.start_date,
  b.end_date,
  b.status,
  b.booking_status
FROM public.bookings b
JOIN public.listings l ON b.listing_id = l.id
WHERE 
  (b.status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
   OR b.booking_status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'))
  AND b.end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;

GRANT SELECT ON public.active_rental_bookings TO authenticated, anon, service_role;

-- 2. Function: get_active_blocked_intervals
CREATE OR REPLACE FUNCTION public.get_active_blocked_intervals(
  p_listing_id UUID,
  p_start_date DATE DEFAULT NULL,
  p_end_date DATE DEFAULT NULL
)
RETURNS TABLE (
  id TEXT,
  listing_id UUID,
  start_date DATE,
  end_date DATE,
  reason VARCHAR(50),
  reason_label TEXT,
  is_booking BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
BEGIN
  RETURN QUERY
  -- (a) Confirmed active renter bookings intersecting today or future
  SELECT 
    ('booking-' || b.id::text) AS id,
    b.listing_id,
    b.start_date,
    b.end_date,
    'BOOKING'::VARCHAR(50) AS reason,
    'Renter Booking'::TEXT AS reason_label,
    TRUE AS is_booking
  FROM public.active_rental_bookings b
  WHERE b.listing_id = p_listing_id
    AND (p_start_date IS NULL OR b.end_date >= p_start_date)
    AND (p_end_date IS NULL OR b.start_date <= p_end_date)

  UNION ALL

  -- (b) Active manual blocks intersecting today or future
  SELECT 
    bd.id::text AS id,
    bd.listing_id,
    bd.start_date,
    bd.end_date,
    COALESCE(bd.reason, 'MANUAL')::VARCHAR(50) AS reason,
    COALESCE(bd.reason, 'Manual Block')::TEXT AS reason_label,
    FALSE AS is_booking
  FROM public.blocked_dates bd
  WHERE bd.listing_id = p_listing_id
    AND (bd.reason IS NULL OR bd.reason != 'BOOKING')
    AND bd.end_date >= v_today
    AND (p_start_date IS NULL OR bd.end_date >= p_start_date)
    AND (p_end_date IS NULL OR bd.start_date <= p_end_date)

  ORDER BY start_date ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_active_blocked_intervals(UUID, DATE, DATE) TO authenticated, anon, service_role;

-- 3. Function: get_owner_live_order_count
CREATE OR REPLACE FUNCTION public.get_owner_live_order_count(
  p_owner_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  SELECT COUNT(*)::INTEGER INTO v_count
  FROM public.active_rental_bookings b
  WHERE b.owner_id = p_owner_id;

  RETURN COALESCE(v_count, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_owner_live_order_count(UUID) TO authenticated, anon, service_role;

-- 4. Function: transition_expired_bookings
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
  v_cleared INTEGER := 0;
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
BEGIN
  -- Mark ended bookings as COMPLETED (both status and booking_status)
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

  -- Delete expired booking-linked blocked dates
  WITH deleted AS (
    DELETE FROM public.blocked_dates
    WHERE reason = 'BOOKING'
      AND end_date < v_today
    RETURNING id
  )
  SELECT COUNT(*)::INTEGER INTO v_cleared FROM deleted;

  RETURN QUERY SELECT v_transitioned, v_cleared;
END;
$$;

GRANT EXECUTE ON FUNCTION public.transition_expired_bookings() TO authenticated, service_role;

-- 5. Ensure RLS on public.blocked_dates allows public reads for availability
ALTER TABLE public.blocked_dates ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'blocked_dates' AND policyname = 'Anyone can view blocked dates'
  ) THEN
    CREATE POLICY "Anyone can view blocked dates"
      ON public.blocked_dates
      FOR SELECT
      TO public, anon, authenticated
      USING (true);
  END IF;
END $$;

-- 6. Realtime publication check & add blocked_dates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'blocked_dates'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.blocked_dates;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
