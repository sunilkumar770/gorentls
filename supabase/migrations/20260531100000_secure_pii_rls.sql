-- Migration: Secure PII with Table Decoupling Views (Dynamic Masking)
-- Date: 2026-05-31

-- 1. Drop existing policies to prevent conflicts
DROP POLICY IF EXISTS "Users can view users" ON public.users;
DROP POLICY IF EXISTS "Users can read own record or connected partners" ON public.users;
DROP POLICY IF EXISTS "Profiles are viewable by authenticated users" ON public.user_profiles;
DROP POLICY IF EXISTS "Users can view own full profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Profiles are restricted to owners and administrators" ON public.user_profiles;

-- 2. Drop existing views to prevent "relation already exists" errors
DROP VIEW IF EXISTS public.users_public;

-- 3. Create the security barrier view for public user details
CREATE VIEW public.users_public 
WITH (security_barrier = true) AS
SELECT 
  u.id,
  u.full_name,
  u.user_type,
  p.kyc_status,
  p.profile_picture
FROM public.users u
LEFT JOIN public.user_profiles p ON u.id = p.user_id;

-- 4. Grant read permissions on the public view
GRANT SELECT ON public.users_public TO anon, authenticated;

-- 5. Inject PostgREST virtual foreign key routing hints
-- This explicitly links public.users_public (id) to public.users (id) allowing PostgREST embeds
COMMENT ON VIEW public.users_public IS E'@foreignKey (id) references public.users(id)';

-- 6. Enable and tighten Row-Level Security (RLS) on users table
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own record or connected partners" ON public.users
  FOR SELECT TO authenticated
  USING (
    auth.uid() = id 
    OR public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')
    OR id IN (
      SELECT renter_id FROM public.bookings b
      JOIN public.listings l ON b.listing_id = l.id
      WHERE l.owner_id = auth.uid()
      UNION
      SELECT l.owner_id FROM public.bookings b
      JOIN public.listings l ON b.listing_id = l.id
      WHERE b.renter_id = auth.uid()
      UNION
      SELECT renter_id FROM public.conversations WHERE owner_id = auth.uid()
      UNION
      SELECT owner_id FROM public.conversations WHERE renter_id = auth.uid()
    )
  );

-- 7. Enable and tighten Row-Level Security (RLS) on user_profiles table
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Profiles are restricted to owners and administrators" ON public.user_profiles
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id 
    OR public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')
  );
