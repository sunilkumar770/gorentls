-- Migration: Fix Public Profiles View (Bypass RLS for non-sensitive public details)
-- Created: 2026-07-13
-- Scope: public.users_public view and public.get_public_user_profiles helper function

-- 1. Create a security definer helper function to fetch non-sensitive profile columns
CREATE OR REPLACE FUNCTION public.get_public_user_profiles()
RETURNS TABLE(user_id UUID, profile_picture TEXT, kyc_status VARCHAR(20))
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT user_id, profile_picture, kyc_status FROM public.user_profiles;
$$;

-- Revoke default public execute permissions and grant strictly to authenticated/anon roles
REVOKE ALL ON FUNCTION public.get_public_user_profiles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_user_profiles() TO anon, authenticated;

-- 2. Drop existing view to redefine it
DROP VIEW IF EXISTS public.users_public;

-- 3. Redefine users_public view using the helper function to bypass RLS safely
CREATE VIEW public.users_public 
WITH (security_barrier = true) AS
SELECT 
  u.id,
  u.full_name,
  u.user_type,
  p.kyc_status,
  p.profile_picture
FROM public.users u
LEFT JOIN public.get_public_user_profiles() p ON u.id = p.user_id;

-- 4. Grant read permissions on the public view
GRANT SELECT ON public.users_public TO anon, authenticated;

-- 5. Inject PostgREST virtual foreign key routing hints
COMMENT ON VIEW public.users_public IS E'@foreignKey (id) references public.users(id)';
