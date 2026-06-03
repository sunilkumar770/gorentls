-- Migration: Fix Admin Auth Gating, Helper Functions, and RLS Policies

-- 1. Create a secure, hardened helper function to extract user type safely
CREATE OR REPLACE FUNCTION public.get_auth_user_type()
RETURNS TEXT AS $$
DECLARE
  v_user_id UUID;
  v_user_type TEXT;
BEGIN
  -- Extract user ID directly from active Supabase authenticated session claims
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN 'RENTER';
  END IF;

  -- Enforce lookup from source-of-truth table, ignoring client-modifiable user_metadata
  SELECT user_type INTO v_user_type 
  FROM public.users 
  WHERE id = v_user_id;

  RETURN COALESCE(v_user_type, 'RENTER');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 2. Redefine public.is_admin function to use the same secure logic
CREATE OR REPLACE FUNCTION public.is_admin(user_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  v_user_type TEXT;
BEGIN
  IF user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT user_type INTO v_user_type 
  FROM public.users 
  WHERE id = user_id;

  RETURN COALESCE(v_user_type, 'RENTER') IN ('ADMIN', 'SUPER_ADMIN');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 3. BEFORE UPDATE trigger to prevent non-admins from self-promoting user_type
CREATE OR REPLACE FUNCTION public.protect_user_role_update()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.user_type IS DISTINCT FROM OLD.user_type THEN
    IF public.get_auth_user_type() NOT IN ('ADMIN', 'SUPER_ADMIN') THEN
      NEW.user_type := OLD.user_type;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_protect_user_role_update ON public.users;
CREATE TRIGGER trg_protect_user_role_update
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_role_update();

-- 4. Drop old admin policies to avoid conflicts
-- Users Table
DROP POLICY IF EXISTS admin_select_users ON public.users;
DROP POLICY IF EXISTS admin_insert_users ON public.users;
DROP POLICY IF EXISTS admin_update_users ON public.users;
DROP POLICY IF EXISTS admin_delete_users ON public.users;

-- User Profiles Table
DROP POLICY IF EXISTS admin_select_user_profiles ON public.user_profiles;
DROP POLICY IF EXISTS admin_insert_user_profiles ON public.user_profiles;
DROP POLICY IF EXISTS admin_update_user_profiles ON public.user_profiles;
DROP POLICY IF EXISTS admin_delete_user_profiles ON public.user_profiles;
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.user_profiles;

-- Business Owners Table
DROP POLICY IF EXISTS "Admins can view all business records" ON public.business_owners;
DROP POLICY IF EXISTS admin_select_business_owners ON public.business_owners;

-- Listings Table
DROP POLICY IF EXISTS admin_select_listings ON public.listings;
DROP POLICY IF EXISTS admin_insert_listings ON public.listings;
DROP POLICY IF EXISTS admin_update_listings ON public.listings;
DROP POLICY IF EXISTS admin_delete_listings ON public.listings;

-- Bookings Table
DROP POLICY IF EXISTS admin_select_bookings ON public.bookings;
DROP POLICY IF EXISTS admin_insert_bookings ON public.bookings;
DROP POLICY IF EXISTS admin_update_bookings ON public.bookings;
DROP POLICY IF EXISTS admin_delete_bookings ON public.bookings;

-- Payments Table
DROP POLICY IF EXISTS admin_select_payments ON public.payments;
DROP POLICY IF EXISTS admin_insert_payments ON public.payments;
DROP POLICY IF EXISTS admin_update_payments ON public.payments;
DROP POLICY IF EXISTS admin_delete_payments ON public.payments;

-- Admin Audit Logs Table
DROP POLICY IF EXISTS admin_select_audit_logs ON public.admin_audit_logs;
DROP POLICY IF EXISTS admin_insert_audit_logs ON public.admin_audit_logs;
DROP POLICY IF EXISTS admin_update_audit_logs ON public.admin_audit_logs;
DROP POLICY IF EXISTS admin_delete_audit_logs ON public.admin_audit_logs;

-- Owner Payout Accounts Table
DROP POLICY IF EXISTS admin_select_owner_payout_accounts ON public.owner_payout_accounts;
DROP POLICY IF EXISTS admin_insert_owner_payout_accounts ON public.owner_payout_accounts;
DROP POLICY IF EXISTS admin_update_owner_payout_accounts ON public.owner_payout_accounts;
DROP POLICY IF EXISTS admin_delete_owner_payout_accounts ON public.owner_payout_accounts;

-- Payouts Table
DROP POLICY IF EXISTS admin_select_payouts ON public.payouts;
DROP POLICY IF EXISTS admin_insert_payouts ON public.payouts;
DROP POLICY IF EXISTS admin_update_payouts ON public.payouts;
DROP POLICY IF EXISTS admin_delete_payouts ON public.payouts;

-- Owner KYC Applications Table
DROP POLICY IF EXISTS admin_select_kyc ON public.owner_kyc_applications;
DROP POLICY IF EXISTS admin_read_kyc ON public.owner_kyc_applications;
DROP POLICY IF EXISTS admin_update_kyc ON public.owner_kyc_applications;

-- Storage Objects Policies
DROP POLICY IF EXISTS "Allow admins to view all KYC docs" ON storage.objects;
DROP POLICY IF EXISTS "admin_read_all_kyc_docs" ON storage.objects;
DROP POLICY IF EXISTS "Admins can read all evidence" ON storage.objects;
DROP POLICY IF EXISTS admin_select_kyc_docs ON storage.objects;
DROP POLICY IF EXISTS admin_select_rentals_evidence ON storage.objects;

-- 5. Re-create secure admin-only policies using get_auth_user_type()
-- Users
CREATE POLICY admin_select_users ON public.users 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_users ON public.users 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_users ON public.users 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_users ON public.users 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- User Profiles
CREATE POLICY admin_select_user_profiles ON public.user_profiles 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_user_profiles ON public.user_profiles 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_user_profiles ON public.user_profiles 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_user_profiles ON public.user_profiles 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Business Owners
CREATE POLICY admin_select_business_owners ON public.business_owners
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Listings
CREATE POLICY admin_select_listings ON public.listings 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_listings ON public.listings 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_listings ON public.listings 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_listings ON public.listings 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Bookings
CREATE POLICY admin_select_bookings ON public.bookings 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_bookings ON public.bookings 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_bookings ON public.bookings 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_bookings ON public.bookings 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Payments
CREATE POLICY admin_select_payments ON public.payments 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_payments ON public.payments 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_payments ON public.payments 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_payments ON public.payments 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Admin Audit Logs
CREATE POLICY admin_select_audit_logs ON public.admin_audit_logs 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_audit_logs ON public.admin_audit_logs 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_audit_logs ON public.admin_audit_logs 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_audit_logs ON public.admin_audit_logs 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Owner Payout Accounts
CREATE POLICY admin_select_owner_payout_accounts ON public.owner_payout_accounts 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_owner_payout_accounts ON public.owner_payout_accounts 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_owner_payout_accounts ON public.owner_payout_accounts 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_owner_payout_accounts ON public.owner_payout_accounts 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Payouts
CREATE POLICY admin_select_payouts ON public.payouts 
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_insert_payouts ON public.payouts 
  FOR INSERT TO authenticated WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_payouts ON public.payouts 
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')) 
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_delete_payouts ON public.payouts 
  FOR DELETE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Owner KYC Applications
CREATE POLICY admin_select_kyc ON public.owner_kyc_applications
  FOR SELECT TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_update_kyc ON public.owner_kyc_applications
  FOR UPDATE TO authenticated USING (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- Storage Objects Policies
CREATE POLICY admin_select_kyc_docs ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'kyc-documents' AND public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));
CREATE POLICY admin_select_rentals_evidence ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'rentals-evidence' AND public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN'));

-- 6. Re-create secure get_admin_dashboard_stats function
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS json AS $$
DECLARE
    result json;
BEGIN
    -- Enforce admin/super_admin privilege check
    IF public.get_auth_user_type() NOT IN ('ADMIN', 'SUPER_ADMIN') THEN
        RAISE EXCEPTION 'Access denied. Admin role required.';
    END IF;

    -- Build and return the statistics JSON object
    SELECT json_build_object(
        'totalUsers', (SELECT COUNT(*) FROM public.users),
        'totalOwners', (SELECT COUNT(*) FROM public.users WHERE user_type = 'OWNER'),
        'totalRenters', (SELECT COUNT(*) FROM public.users WHERE user_type = 'RENTER'),
        'totalListings', (SELECT COUNT(*) FROM public.listings),
        'activeListings', (SELECT COUNT(*) FROM public.listings WHERE is_published = true AND is_available = true),
        'pendingListings', (SELECT COUNT(*) FROM public.listings WHERE is_published = false),
        'totalBookings', (SELECT COUNT(*) FROM public.bookings),
        'activeBookings', (SELECT COUNT(*) FROM public.bookings WHERE booking_status = 'CONFIRMED'),
        'completedBookings', (SELECT COUNT(*) FROM public.bookings WHERE booking_status = 'COMPLETED'),
        'totalRevenue', COALESCE((SELECT SUM(amount) FROM public.payments WHERE status IN ('COMPLETED', 'CAPTURED')), 0),
        'platformCommission', COALESCE((SELECT SUM(platform_fee) FROM public.bookings WHERE payment_status IN ('COMPLETED', 'PAID')), 0),
        'pendingKYC', (SELECT COUNT(*) FROM public.user_profiles WHERE kyc_status = 'SUBMITTED'),
        'pendingOwnerVerifications', (SELECT COUNT(*) FROM public.owner_payout_accounts WHERE status = 'PENDING')
    ) INTO result;

    RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
