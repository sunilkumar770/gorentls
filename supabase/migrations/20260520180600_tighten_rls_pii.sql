-- ============================================
-- Fix 1: user_profiles — Hide KYC & Address from other users
-- ============================================

DROP POLICY IF EXISTS "Profiles are viewable by authenticated users" ON public.user_profiles;

CREATE POLICY "Users can view own full profile"
ON public.user_profiles FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Admins can view all profiles"
ON public.user_profiles FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()
  )
);

-- ============================================
-- Fix 2: business_owners — Hide GST/PAN from other users
-- ============================================

DROP POLICY IF EXISTS "Business owners are viewable by authenticated users" ON public.business_owners;

CREATE POLICY "Owners can view own business record"
ON public.business_owners FOR SELECT
TO authenticated
USING (user_id = auth.uid());

CREATE POLICY "Admins can view all business records"
ON public.business_owners FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()
  )
);

-- ============================================
-- Fix 3: rentals-evidence bucket — Restrict to involved parties
-- ============================================

DROP POLICY IF EXISTS "Allow public select for rentals-evidence" ON storage.objects;

CREATE POLICY "Users can manage own evidence" 
ON storage.objects FOR SELECT TO authenticated 
USING (bucket_id = 'rentals-evidence' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Admins can read all evidence" 
ON storage.objects FOR SELECT TO authenticated 
USING (bucket_id = 'rentals-evidence' AND EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()));
