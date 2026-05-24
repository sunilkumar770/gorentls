-- FILE 1: Admin RLS Policies
-- Enable RLS and create admin-only policies on key tables

-- Ensure RLS is enabled on all target tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_payout_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

-- ── 1. USERS POLICIES ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_users ON public.users;
DROP POLICY IF EXISTS admin_insert_users ON public.users;
DROP POLICY IF EXISTS admin_update_users ON public.users;
DROP POLICY IF EXISTS admin_delete_users ON public.users;

CREATE POLICY admin_select_users ON public.users 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_users ON public.users 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_users ON public.users 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_users ON public.users 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

-- ── 2. USER PROFILES POLICIES ──────────────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_user_profiles ON public.user_profiles;
DROP POLICY IF EXISTS admin_insert_user_profiles ON public.user_profiles;
DROP POLICY IF EXISTS admin_update_user_profiles ON public.user_profiles;
DROP POLICY IF EXISTS admin_delete_user_profiles ON public.user_profiles;

CREATE POLICY admin_select_user_profiles ON public.user_profiles 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_user_profiles ON public.user_profiles 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_user_profiles ON public.user_profiles 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_user_profiles ON public.user_profiles 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

-- ── 3. LISTINGS POLICIES ───────────────────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_listings ON public.listings;
DROP POLICY IF EXISTS admin_insert_listings ON public.listings;
DROP POLICY IF EXISTS admin_update_listings ON public.listings;
DROP POLICY IF EXISTS admin_delete_listings ON public.listings;

CREATE POLICY admin_select_listings ON public.listings 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_listings ON public.listings 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_listings ON public.listings 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_listings ON public.listings 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

-- ── 4. BOOKINGS POLICIES ───────────────────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_bookings ON public.bookings;
DROP POLICY IF EXISTS admin_insert_bookings ON public.bookings;
DROP POLICY IF EXISTS admin_update_bookings ON public.bookings;
DROP POLICY IF EXISTS admin_delete_bookings ON public.bookings;

CREATE POLICY admin_select_bookings ON public.bookings 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_bookings ON public.bookings 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_bookings ON public.bookings 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_bookings ON public.bookings 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

-- ── 5. PAYMENTS POLICIES ───────────────────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_payments ON public.payments;
DROP POLICY IF EXISTS admin_insert_payments ON public.payments;
DROP POLICY IF EXISTS admin_update_payments ON public.payments;
DROP POLICY IF EXISTS admin_delete_payments ON public.payments;

CREATE POLICY admin_select_payments ON public.payments 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_payments ON public.payments 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_payments ON public.payments 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_payments ON public.payments 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

-- ── 6. ADMIN AUDIT LOGS POLICIES ───────────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_audit_logs ON public.admin_audit_logs;
DROP POLICY IF EXISTS admin_insert_audit_logs ON public.admin_audit_logs;
DROP POLICY IF EXISTS admin_update_audit_logs ON public.admin_audit_logs;
DROP POLICY IF EXISTS admin_delete_audit_logs ON public.admin_audit_logs;

CREATE POLICY admin_select_audit_logs ON public.admin_audit_logs 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_audit_logs ON public.admin_audit_logs 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_audit_logs ON public.admin_audit_logs 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_audit_logs ON public.admin_audit_logs 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

-- ── 7. OWNER PAYOUT ACCOUNTS POLICIES ──────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_owner_payout_accounts ON public.owner_payout_accounts;
DROP POLICY IF EXISTS admin_insert_owner_payout_accounts ON public.owner_payout_accounts;
DROP POLICY IF EXISTS admin_update_owner_payout_accounts ON public.owner_payout_accounts;
DROP POLICY IF EXISTS admin_delete_owner_payout_accounts ON public.owner_payout_accounts;

CREATE POLICY admin_select_owner_payout_accounts ON public.owner_payout_accounts 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_owner_payout_accounts ON public.owner_payout_accounts 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_owner_payout_accounts ON public.owner_payout_accounts 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_owner_payout_accounts ON public.owner_payout_accounts 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

-- ── 8. PAYOUTS POLICIES ────────────────────────────────────────────────────────
DROP POLICY IF EXISTS admin_select_payouts ON public.payouts;
DROP POLICY IF EXISTS admin_insert_payouts ON public.payouts;
DROP POLICY IF EXISTS admin_update_payouts ON public.payouts;
DROP POLICY IF EXISTS admin_delete_payouts ON public.payouts;

CREATE POLICY admin_select_payouts ON public.payouts 
  FOR SELECT TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_insert_payouts ON public.payouts 
  FOR INSERT TO authenticated WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_update_payouts ON public.payouts 
  FOR UPDATE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN') WITH CHECK ((auth.jwt()->>'user_type') = 'ADMIN');

CREATE POLICY admin_delete_payouts ON public.payouts 
  FOR DELETE TO authenticated USING ((auth.jwt()->>'user_type') = 'ADMIN');
