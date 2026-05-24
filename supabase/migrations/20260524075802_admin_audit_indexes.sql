-- FILE 3: Admin Audit Indexes
-- Optimize performance of admin panel reads and audit logging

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
