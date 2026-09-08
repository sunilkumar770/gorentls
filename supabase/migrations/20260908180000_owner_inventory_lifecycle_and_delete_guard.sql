-- Migration: Owner Inventory Lifecycle and Delete Guard
-- Created: 2026-09-08
-- Purpose: Add status, is_bookable, archived_at, deleted_at lifecycle fields to public.listings,
--          implement listing_has_future_bookings guardrail, atomic soft delete/archive/restore RPCs,
--          and update RLS policies for renter visibility.

-- 1. Add lifecycle columns to listings table if not present
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS is_bookable BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 2. Normalize and backfill status values safely
UPDATE public.listings
SET status = LOWER(status)
WHERE status IS NOT NULL AND status <> LOWER(status);

UPDATE public.listings
SET status = 'deleted', is_bookable = false
WHERE deleted_at IS NOT NULL OR status = 'deleted';

UPDATE public.listings
SET status = 'draft', is_bookable = true
WHERE is_published = false AND status NOT IN ('deleted', 'archived');

UPDATE public.listings
SET status = 'active', is_bookable = true
WHERE is_published = true AND status NOT IN ('deleted', 'archived');

-- 3. Constraint on valid status values
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'listings_status_check'
  ) THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT listings_status_check
      CHECK (status IN ('draft', 'active', 'archived', 'deleted'));
  END IF;
END $$;

-- 4. Indexes for performance
CREATE INDEX IF NOT EXISTS idx_listings_owner_status ON public.listings(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_listings_bookable ON public.listings(status, is_bookable);
CREATE INDEX IF NOT EXISTS idx_listings_deleted_at ON public.listings(deleted_at);

-- 5. Booking-check SQL helper: listing_has_future_bookings
CREATE OR REPLACE FUNCTION public.listing_has_future_bookings(p_listing_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.listing_id = p_listing_id
      AND UPPER(COALESCE(b.booking_status, '')) NOT IN ('CANCELLED', 'REJECTED', 'COMPLETED', 'EXPIRED')
      AND UPPER(COALESCE(b.status, '')) NOT IN ('CANCELLED', 'REJECTED', 'COMPLETED', 'EXPIRED')
      AND NOT (
        UPPER(COALESCE(b.booking_status, b.status, '')) = 'PENDING_PAYMENT'
        AND b.created_at < (NOW() - INTERVAL '1 hour')
      )
      AND (
        b.end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE
        OR UPPER(COALESCE(b.booking_status, b.status, '')) IN ('IN_USE', 'IN_PROGRESS', 'DISPUTED', 'RETURNED')
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.listing_has_future_bookings(UUID) TO authenticated, anon, service_role;

-- 6. Atomic RPCs for Owner Inventory Management
CREATE OR REPLACE FUNCTION public.archive_owner_listing(
  p_listing_id UUID,
  p_owner_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing RECORD;
BEGIN
  SELECT * INTO v_listing
  FROM public.listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Listing not found');
  END IF;

  IF v_listing.owner_id <> p_owner_id AND NOT public.is_admin(p_owner_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'You do not own this listing');
  END IF;

  IF v_listing.status = 'deleted' THEN
    RETURN jsonb_build_object('success', false, 'code', 'DELETED', 'message', 'Cannot archive a deleted listing');
  END IF;

  UPDATE public.listings
  SET status = 'archived',
      is_bookable = false,
      archived_at = NOW(),
      updated_at = NOW()
  WHERE id = p_listing_id;

  RETURN jsonb_build_object('success', true, 'status', 'archived', 'is_bookable', false);
END;
$$;
GRANT EXECUTE ON FUNCTION public.archive_owner_listing(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.restore_owner_listing(
  p_listing_id UUID,
  p_owner_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing RECORD;
BEGIN
  SELECT * INTO v_listing
  FROM public.listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Listing not found');
  END IF;

  IF v_listing.owner_id <> p_owner_id AND NOT public.is_admin(p_owner_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'You do not own this listing');
  END IF;

  IF v_listing.status <> 'archived' THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_ARCHIVED', 'message', 'Only archived listings can be restored');
  END IF;

  UPDATE public.listings
  SET status = 'active',
      is_bookable = true,
      archived_at = NULL,
      updated_at = NOW()
  WHERE id = p_listing_id;

  RETURN jsonb_build_object('success', true, 'status', 'active', 'is_bookable', true);
END;
$$;
GRANT EXECUTE ON FUNCTION public.restore_owner_listing(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_owner_listing(
  p_listing_id UUID,
  p_owner_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing RECORD;
  v_has_future BOOLEAN;
BEGIN
  SELECT * INTO v_listing
  FROM public.listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Listing not found');
  END IF;

  IF v_listing.owner_id <> p_owner_id AND NOT public.is_admin(p_owner_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'You do not own this listing');
  END IF;

  IF v_listing.status = 'deleted' THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_DELETED', 'message', 'Listing is already deleted');
  END IF;

  v_has_future := public.listing_has_future_bookings(p_listing_id);
  IF v_has_future THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'LISTING_HAS_FUTURE_BOOKINGS',
      'message', 'This item has upcoming bookings. Turn off new bookings instead.'
    );
  END IF;

  UPDATE public.listings
  SET status = 'deleted',
      is_bookable = false,
      is_published = false,
      is_available = false,
      deleted_at = NOW(),
      updated_at = NOW()
  WHERE id = p_listing_id;

  RETURN jsonb_build_object('success', true);
END;
$$;
GRANT EXECUTE ON FUNCTION public.delete_owner_listing(UUID, UUID) TO authenticated, service_role;

-- 7. High performance owner inventory retrieval with lifecycle data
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
  has_future_bookings BOOLEAN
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
    public.listing_has_future_bookings(l.id) AS has_future_bookings
  FROM public.listings l
  WHERE l.owner_id = p_owner_id
    AND l.status <> 'deleted'
  ORDER BY l.created_at DESC;
$$;
GRANT EXECUTE ON FUNCTION public.get_owner_inventory(UUID) TO authenticated, service_role;

-- 8. Update RLS policies to enforce status = 'active' and is_bookable = true on public SELECT
DROP POLICY IF EXISTS "Anyone can view published listings" ON public.listings;
CREATE POLICY "Anyone can view published listings" ON public.listings
    FOR SELECT
    USING (
        (is_published = true AND owner_kyc_eligible = true AND status = 'active' AND is_bookable = true)
        OR auth.uid() = owner_id
        OR public.is_admin(auth.uid())
    );

NOTIFY pgrst, 'reload schema';
