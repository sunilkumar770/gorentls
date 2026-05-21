-- ==============================================================================
-- Migration: Add Subscriptions & Setup Full RLS + Storage Policies
-- ==============================================================================

-- ── 1. Helper Functions ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_admin(user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (SELECT 1 FROM public.admin_users WHERE public.admin_users.user_id = $1);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ── 2. Create User Subscriptions Table ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_subscriptions (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                  UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
    razorpay_customer_id     VARCHAR(100),
    razorpay_subscription_id VARCHAR(100),
    payment_status           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    plan_type                VARCHAR(50) NOT NULL,
    start_date               TIMESTAMPTZ,
    expiry_date              TIMESTAMPTZ,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Sync updated_at trigger for subscriptions
CREATE OR REPLACE TRIGGER trg_user_subscriptions_updated_at 
BEFORE UPDATE ON public.user_subscriptions 
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Enable RLS on user_subscriptions
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own subscriptions" 
    ON public.user_subscriptions 
    FOR SELECT 
    TO authenticated 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can update their own subscriptions" 
    ON public.user_subscriptions 
    FOR UPDATE
    TO authenticated 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own subscriptions" 
    ON public.user_subscriptions 
    FOR INSERT
    TO authenticated 
    WITH CHECK (auth.uid() = user_id);

-- ── 3. Enable RLS on Main Tables ──────────────────────────────────────────────
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_payout_accounts ENABLE ROW LEVEL SECURITY;

-- ── 4. Define Table Policies ─────────────────────────────────────────────────

-- Users
CREATE POLICY "Users can view users" ON public.users FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can update their own user record" ON public.users FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- User Profiles
CREATE POLICY "Profiles are viewable by authenticated users" ON public.user_profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can update their own profile" ON public.user_profiles FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- User Settings
CREATE POLICY "Users can view their own settings" ON public.user_settings FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can update their own settings" ON public.user_settings FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can insert their own settings" ON public.user_settings FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- Admin Users
CREATE POLICY "Admins can view admin list" ON public.admin_users FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

-- Business Owners
CREATE POLICY "Business owners are viewable by authenticated users" ON public.business_owners FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can register as business owner" ON public.business_owners FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own business owner profile" ON public.business_owners FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Listings
CREATE POLICY "Anyone can view published listings" ON public.listings FOR SELECT USING (is_published = true OR auth.uid() = owner_id);
CREATE POLICY "Owners can insert their listings" ON public.listings FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "Owners can update their listings" ON public.listings FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "Owners can delete their listings" ON public.listings FOR DELETE TO authenticated USING (auth.uid() = owner_id);

-- Bookings
CREATE POLICY "Users can view bookings they are involved in" ON public.bookings FOR SELECT TO authenticated USING (auth.uid() = renter_id OR EXISTS (SELECT 1 FROM public.listings WHERE public.listings.id = listing_id AND public.listings.owner_id = auth.uid()));
CREATE POLICY "Renters can create bookings" ON public.bookings FOR INSERT TO authenticated WITH CHECK (auth.uid() = renter_id);
CREATE POLICY "Participants can update bookings" ON public.bookings FOR UPDATE TO authenticated USING (auth.uid() = renter_id OR EXISTS (SELECT 1 FROM public.listings WHERE public.listings.id = listing_id AND public.listings.owner_id = auth.uid())) WITH CHECK (auth.uid() = renter_id OR EXISTS (SELECT 1 FROM public.listings WHERE public.listings.id = listing_id AND public.listings.owner_id = auth.uid()));

-- Blocked Dates
CREATE POLICY "Anyone can view blocked dates" ON public.blocked_dates FOR SELECT USING (true);
CREATE POLICY "Listing owners can manage blocked dates" ON public.blocked_dates FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.listings WHERE public.listings.id = listing_id AND public.listings.owner_id = auth.uid()));

-- Payments
CREATE POLICY "Users can view payments for their bookings" ON public.payments FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.bookings WHERE public.bookings.id = booking_id AND (public.bookings.renter_id = auth.uid() OR EXISTS (SELECT 1 FROM public.listings WHERE public.listings.id = public.bookings.listing_id AND public.listings.owner_id = auth.uid()))));

-- Conversations
CREATE POLICY "Participants can view conversations" ON public.conversations FOR SELECT TO authenticated USING (auth.uid() = renter_id OR auth.uid() = owner_id);
CREATE POLICY "Participants can insert conversations" ON public.conversations FOR INSERT TO authenticated WITH CHECK (auth.uid() = renter_id OR auth.uid() = owner_id);
CREATE POLICY "Participants can update conversations" ON public.conversations FOR UPDATE TO authenticated USING (auth.uid() = renter_id OR auth.uid() = owner_id) WITH CHECK (auth.uid() = renter_id OR auth.uid() = owner_id);

-- Messages
CREATE POLICY "Participants can view messages" ON public.messages FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.conversations WHERE public.conversations.id = conversation_id AND (public.conversations.renter_id = auth.uid() OR public.conversations.owner_id = auth.uid())));
CREATE POLICY "Participants can insert messages" ON public.messages FOR INSERT TO authenticated WITH CHECK (auth.uid() = sender_id AND EXISTS (SELECT 1 FROM public.conversations WHERE public.conversations.id = conversation_id AND (public.conversations.renter_id = auth.uid() OR public.conversations.owner_id = auth.uid())));

-- Favorites
CREATE POLICY "Users can manage their own favorites" ON public.favorites FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Notifications
CREATE POLICY "Users can manage their own notifications" ON public.notifications FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Disputes
CREATE POLICY "Users can view disputes for their bookings" ON public.disputes FOR SELECT TO authenticated USING (auth.uid() = opened_by OR EXISTS (SELECT 1 FROM public.bookings WHERE public.bookings.id = booking_id AND (public.bookings.renter_id = auth.uid() OR EXISTS (SELECT 1 FROM public.listings WHERE public.listings.id = public.bookings.listing_id AND public.listings.owner_id = auth.uid()))));
CREATE POLICY "Users can open disputes" ON public.disputes FOR INSERT TO authenticated WITH CHECK (auth.uid() = opened_by AND EXISTS (SELECT 1 FROM public.bookings WHERE public.bookings.id = booking_id AND (public.bookings.renter_id = auth.uid() OR EXISTS (SELECT 1 FROM public.listings WHERE public.listings.id = public.bookings.listing_id AND public.listings.owner_id = auth.uid()))));

-- Owner Payout Accounts
CREATE POLICY "Users can view their own payout account" ON public.owner_payout_accounts FOR SELECT TO authenticated USING (auth.uid() = owner_id);
CREATE POLICY "Users can manage their own payout account" ON public.owner_payout_accounts FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- ── 5. Enable RLS on Financial/Internal Tables (No Client Access) ───────────
ALTER TABLE public.ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refund_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- ── 6. Storage Buckets Setup & Policies ──────────────────────────────────────

-- Create buckets if they don't exist
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES 
  ('listing-images', 'listing-images', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('kyc-documents', 'kyc-documents', false, 5242880, ARRAY['image/jpeg', 'image/png', 'application/pdf']),
  ('rentals-evidence', 'rentals-evidence', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- listing-images policies
CREATE POLICY "Allow public select for listing-images" ON storage.objects FOR SELECT USING (bucket_id = 'listing-images');
CREATE POLICY "Allow authenticated insert/update/delete for listing-images" ON storage.objects FOR ALL TO authenticated USING (bucket_id = 'listing-images') WITH CHECK (bucket_id = 'listing-images');

-- kyc-documents policies
CREATE POLICY "Allow users to view/manage their own KYC docs" ON storage.objects FOR ALL TO authenticated USING (bucket_id = 'kyc-documents' AND owner = auth.uid()) WITH CHECK (bucket_id = 'kyc-documents' AND owner = auth.uid());
CREATE POLICY "Allow admins to view all KYC docs" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'kyc-documents' AND public.is_admin(auth.uid()));

-- rentals-evidence policies
CREATE POLICY "Allow public select for rentals-evidence" ON storage.objects FOR SELECT USING (bucket_id = 'rentals-evidence');
CREATE POLICY "Allow authenticated insert/update/delete for rentals-evidence" ON storage.objects FOR ALL TO authenticated USING (bucket_id = 'rentals-evidence') WITH CHECK (bucket_id = 'rentals-evidence');
