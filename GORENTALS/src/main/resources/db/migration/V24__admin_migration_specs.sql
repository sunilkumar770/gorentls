-- Migration V24: Consolidated Admin panel migration (RLS policies, dashboard stats function, and indices)
-- This ensures that when the Spring Boot backend restarts, the Neon DB is automatically configured for Supabase direct access.

DO $_DO$
BEGIN
    -- Only run Supabase/Admin specific setup if the auth schema and authenticated role exist
    IF EXISTS (
        SELECT 1 
        FROM information_schema.schemata 
        WHERE schema_name = 'auth'
    ) AND EXISTS (
        SELECT 1 
        FROM pg_roles 
        WHERE rolname = 'authenticated'
    ) THEN
        -- Enable Row Level Security (RLS)
        ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.owner_payout_accounts ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

        -- ── USERS POLICIES ──────────────────────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_users ON public.users $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_users ON public.users $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_users ON public.users $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_users ON public.users $_$;

        EXECUTE $_$ CREATE POLICY admin_select_users ON public.users 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_users ON public.users 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_users ON public.users 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_users ON public.users 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ── USER PROFILES POLICIES ──────────────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_user_profiles ON public.user_profiles $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_user_profiles ON public.user_profiles $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_user_profiles ON public.user_profiles $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_user_profiles ON public.user_profiles $_$;

        EXECUTE $_$ CREATE POLICY admin_select_user_profiles ON public.user_profiles 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_user_profiles ON public.user_profiles 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_user_profiles ON public.user_profiles 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_user_profiles ON public.user_profiles 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ── LISTINGS POLICIES ───────────────────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_listings ON public.listings $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_listings ON public.listings $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_listings ON public.listings $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_listings ON public.listings $_$;

        EXECUTE $_$ CREATE POLICY admin_select_listings ON public.listings 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_listings ON public.listings 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_listings ON public.listings 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_listings ON public.listings 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ── BOOKINGS POLICIES ───────────────────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_bookings ON public.bookings $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_bookings ON public.bookings $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_bookings ON public.bookings $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_bookings ON public.bookings $_$;

        EXECUTE $_$ CREATE POLICY admin_select_bookings ON public.bookings 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_bookings ON public.bookings 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_bookings ON public.bookings 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_bookings ON public.bookings 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ── PAYMENTS POLICIES ───────────────────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_payments ON public.payments $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_payments ON public.payments $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_payments ON public.payments $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_payments ON public.payments $_$;

        EXECUTE $_$ CREATE POLICY admin_select_payments ON public.payments 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_payments ON public.payments 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_payments ON public.payments 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_payments ON public.payments 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ── ADMIN AUDIT LOGS POLICIES ───────────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_audit_logs ON public.admin_audit_logs $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_audit_logs ON public.admin_audit_logs $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_audit_logs ON public.admin_audit_logs $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_audit_logs ON public.admin_audit_logs $_$;

        EXECUTE $_$ CREATE POLICY admin_select_audit_logs ON public.admin_audit_logs 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_audit_logs ON public.admin_audit_logs 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_audit_logs ON public.admin_audit_logs 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_audit_logs ON public.admin_audit_logs 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ── OWNER PAYOUT ACCOUNTS POLICIES ──────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_owner_payout_accounts ON public.owner_payout_accounts $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_owner_payout_accounts ON public.owner_payout_accounts $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_owner_payout_accounts ON public.owner_payout_accounts $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_owner_payout_accounts ON public.owner_payout_accounts $_$;

        EXECUTE $_$ CREATE POLICY admin_select_owner_payout_accounts ON public.owner_payout_accounts 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_owner_payout_accounts ON public.owner_payout_accounts 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_owner_payout_accounts ON public.owner_payout_accounts 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_owner_payout_accounts ON public.owner_payout_accounts 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ── PAYOUTS POLICIES ────────────────────────────────────────────────────────
        EXECUTE $_$ DROP POLICY IF EXISTS admin_select_payouts ON public.payouts $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_insert_payouts ON public.payouts $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_update_payouts ON public.payouts $_$;
        EXECUTE $_$ DROP POLICY IF EXISTS admin_delete_payouts ON public.payouts $_$;

        EXECUTE $_$ CREATE POLICY admin_select_payouts ON public.payouts 
          FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_insert_payouts ON public.payouts 
          FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_update_payouts ON public.payouts 
          FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        EXECUTE $_$ CREATE POLICY admin_delete_payouts ON public.payouts 
          FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') $_$;

        -- ─────────────────────────────────────────────────────────────────────────────
        -- 2. CREATE STATS FUNCTION
        -- ─────────────────────────────────────────────────────────────────────────────
        EXECUTE $_$
        CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
        RETURNS json AS $$
        DECLARE
            result json;
            is_admin_user boolean;
        BEGIN
            SELECT (auth.jwt()->>'user_type') = 'ADMIN' INTO is_admin_user;
            
            IF is_admin_user IS NOT TRUE THEN
                RAISE EXCEPTION 'Access denied. Admin role required.';
            END IF;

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
                'totalRevenue', COALESCE((SELECT SUM(amount) FROM public.payments WHERE status = 'COMPLETED'), 0),
                'platformCommission', COALESCE((SELECT SUM(platform_fee) FROM public.bookings WHERE payment_status = 'COMPLETED' OR payment_status = 'PAID'), 0),
                'pendingKYC', (SELECT COUNT(*) FROM public.user_profiles WHERE kyc_status = 'SUBMITTED'),
                'pendingOwnerVerifications', (SELECT COUNT(*) FROM public.owner_payout_accounts WHERE status = 'PENDING')
            ) INTO result;

            RETURN result;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        $_$;
    END IF;
END $_DO$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. CREATE INDEXES
-- ─────────────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_users_user_type ON public.users(user_type);
CREATE INDEX IF NOT EXISTS idx_users_is_active ON public.users(is_active);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON public.users(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_listings_is_published ON public.listings(is_published);
CREATE INDEX IF NOT EXISTS idx_listings_created_at ON public.listings(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_booking_status ON public.bookings(booking_status);
CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON public.bookings(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_admin_id ON public.admin_audit_logs(admin_user_id);

CREATE INDEX IF NOT EXISTS idx_user_profiles_kyc ON public.user_profiles(kyc_status);

CREATE INDEX IF NOT EXISTS idx_payout_accounts_status ON public.owner_payout_accounts(status);
