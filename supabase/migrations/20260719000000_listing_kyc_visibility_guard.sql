-- Migration: KYC Gated Listings and Revocation Cascade
-- Created: 2026-07-19

-- 1. Add denormalized eligibility column
ALTER TABLE public.listings 
  ADD COLUMN IF NOT EXISTS owner_kyc_eligible boolean NOT NULL DEFAULT false;

-- 2. Create index on listings for visibility filter
CREATE INDEX IF NOT EXISTS idx_listings_visibility_lookup 
  ON public.listings(is_published, owner_kyc_eligible);

-- 3. Backfill column from existing profiles
UPDATE public.listings l
SET owner_kyc_eligible = COALESCE(up.kyc_status = 'APPROVED', false)
FROM public.user_profiles up
WHERE up.user_id = l.owner_id;

-- 4. Trigger function to keep owner_kyc_eligible in sync and cascade revocation
CREATE OR REPLACE FUNCTION public.sync_listing_kyc_eligible()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.listings
  SET owner_kyc_eligible = (NEW.kyc_status = 'APPROVED'),
      is_published = CASE 
        WHEN NEW.kyc_status = 'APPROVED' THEN is_published
        ELSE false -- Automatically unpublish (cascade revocation)
      END
  WHERE owner_id = NEW.user_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_listing_kyc_eligible ON public.user_profiles;
CREATE TRIGGER trg_sync_listing_kyc_eligible
AFTER UPDATE OF kyc_status ON public.user_profiles
FOR EACH ROW
EXECUTE FUNCTION public.sync_listing_kyc_eligible();

-- 5. Trigger function to guard listings publication (hard fail on publish attempt)
CREATE OR REPLACE FUNCTION public.check_listing_kyc_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kyc text;
BEGIN
  SELECT kyc_status INTO v_kyc
  FROM public.user_profiles WHERE user_id = NEW.owner_id;

  NEW.owner_kyc_eligible := COALESCE(v_kyc = 'APPROVED', false);

  IF NEW.is_published = true AND NOT NEW.owner_kyc_eligible THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_published := false;
    ELSE
      -- TG_OP = 'UPDATE'
      RAISE EXCEPTION 'KYC_NOT_APPROVED: Complete identity verification before publishing'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_listing_kyc_status ON public.listings;
CREATE TRIGGER trg_check_listing_kyc_status
BEFORE INSERT OR UPDATE ON public.listings
FOR EACH ROW
EXECUTE FUNCTION public.check_listing_kyc_status();

-- 6. Redefine SELECT and UPDATE policies
DROP POLICY IF EXISTS "Anyone can view published listings" ON public.listings;
CREATE POLICY "Anyone can view published listings" ON public.listings
    FOR SELECT
    USING (
        (is_published = true AND owner_kyc_eligible = true)
        OR auth.uid() = owner_id
        OR public.is_admin(auth.uid())
    );

DROP POLICY IF EXISTS "Owners can update their listings" ON public.listings;
CREATE POLICY "Owners can update their listings" ON public.listings
    FOR UPDATE
    TO authenticated
    USING (auth.uid() = owner_id)
    WITH CHECK (
        auth.uid() = owner_id AND (is_published = false OR owner_kyc_eligible = true)
    );
