-- Rollback: 20261114170000_reverification_and_policy_hardening.rollback.sql
BEGIN;

GRANT INSERT ON public.booking_enquiries TO anon, authenticated;
DROP POLICY IF EXISTS "Enquiries inserted via server route only" ON public.booking_enquiries;
CREATE POLICY "Anyone can insert booking enquiries"
  ON public.booking_enquiries FOR INSERT
  TO public
  WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_reset_listing_verification_on_critical_edit ON public.listings;
DROP FUNCTION IF EXISTS public.reset_listing_verification_on_critical_edit();

DROP POLICY IF EXISTS "Anyone can view published listings" ON public.listings;
CREATE POLICY "Anyone can view published listings"
  ON public.listings FOR SELECT
  USING (
    (
      (status = 'active')
      AND (is_published = true)
      AND (is_available = true)
      AND (is_bookable = true)
    )
    OR (auth.uid() = owner_id)
    OR public.is_admin(auth.uid())
  );

COMMIT;
