-- ==============================================================================
-- Migration: 20261020000000_database_hardening_and_perf_optimization.sql
-- Description:
--   1. Create covering indexes on 23 unindexed foreign keys identified by Supabase Advisor
--   2. Enforce immutable search_path on trigger functions (CWE-426 defense)
--   3. Configure security_invoker = true on active_rental_bookings and schema_columns
--   4. Optimize core RLS policies with scalar subqueries (select auth.uid()) to enable InitPlan
-- ==============================================================================

-- -----------------------------------------------------------------------------
-- SECTION 1: COVERING INDEXES FOR UNINDEXED FOREIGN KEYS (PERFORMANCE)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_advance_rules_owner_id 
    ON public.advance_rules(owner_id);

CREATE INDEX IF NOT EXISTS idx_blocked_dates_booking_id 
    ON public.blocked_dates(booking_id);

CREATE INDEX IF NOT EXISTS idx_booking_events_booking_intent_id 
    ON public.booking_events(booking_intent_id);

CREATE INDEX IF NOT EXISTS idx_conversations_booking_id 
    ON public.conversations(booking_id);

CREATE INDEX IF NOT EXISTS idx_damage_reports_booking_id 
    ON public.damage_reports(booking_id);

CREATE INDEX IF NOT EXISTS idx_damage_reports_reported_by 
    ON public.damage_reports(reported_by);

CREATE INDEX IF NOT EXISTS idx_dispute_records_booking_id 
    ON public.dispute_records(booking_id);

CREATE INDEX IF NOT EXISTS idx_dispute_records_opened_by 
    ON public.dispute_records(opened_by);

CREATE INDEX IF NOT EXISTS idx_favorites_listing_id 
    ON public.favorites(listing_id);

CREATE INDEX IF NOT EXISTS idx_financial_incident_logs_resolved_by 
    ON public.financial_incident_logs(resolved_by);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_booking_intent_id 
    ON public.financial_ledger(booking_intent_id);

CREATE INDEX IF NOT EXISTS idx_invoice_generation_jobs_booking_id 
    ON public.invoice_generation_jobs(booking_id);

CREATE INDEX IF NOT EXISTS idx_ledger_audit_alerts_booking_id 
    ON public.ledger_audit_alerts(booking_id);

CREATE INDEX IF NOT EXISTS idx_ledger_transactions_booking_id 
    ON public.ledger_transactions(booking_id);

CREATE INDEX IF NOT EXISTS idx_owner_kyc_applications_reviewed_by 
    ON public.owner_kyc_applications(reviewed_by);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
          AND table_name = 'owner_kyc_applications' 
          AND column_name = 'verified_by'
    ) THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS idx_owner_kyc_applications_verified_by ON public.owner_kyc_applications(verified_by)';
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_payouts_owner_id 
    ON public.payouts(owner_id);

CREATE INDEX IF NOT EXISTS idx_reconciliation_results_run_id 
    ON public.reconciliation_results(run_id);

CREATE INDEX IF NOT EXISTS idx_refund_outbox_booking_id 
    ON public.refund_outbox(booking_id);

CREATE INDEX IF NOT EXISTS idx_refund_requests_booking_intent_id 
    ON public.refund_requests(booking_intent_id);

CREATE INDEX IF NOT EXISTS idx_reviews_moderated_by 
    ON public.reviews(moderated_by);

CREATE INDEX IF NOT EXISTS idx_role_change_log_user_id 
    ON public.role_change_log(user_id);

CREATE INDEX IF NOT EXISTS idx_settlement_requests_booking_intent_id 
    ON public.settlement_requests(booking_intent_id);

CREATE INDEX IF NOT EXISTS idx_trust_audit_logs_changed_by 
    ON public.trust_audit_logs(changed_by);

-- -----------------------------------------------------------------------------
-- SECTION 2: FUNCTION SEARCH PATH HARDENING (SECURITY)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regprocedure('private.enforce_append_only()') IS NOT NULL THEN
        ALTER FUNCTION private.enforce_append_only() SET search_path = '';
    END IF;
    IF to_regprocedure('public.update_updated_at_column()') IS NOT NULL THEN
        ALTER FUNCTION public.update_updated_at_column() SET search_path = '';
    END IF;
    IF to_regprocedure('public.validate_review_eligibility()') IS NOT NULL THEN
        ALTER FUNCTION public.validate_review_eligibility() SET search_path = public, pg_temp;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- SECTION 3: VIEW SECURITY INVOKER (SECURITY)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.active_rental_bookings') IS NOT NULL THEN
        ALTER VIEW public.active_rental_bookings SET (security_invoker = true);
    END IF;
    IF to_regclass('public.schema_columns') IS NOT NULL THEN
        ALTER VIEW public.schema_columns SET (security_invoker = true);
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- SECTION 4: RLS INITPLAN OPTIMIZATION ((SELECT AUTH.UID()))
-- -----------------------------------------------------------------------------

-- 1. Listings
DROP POLICY IF EXISTS "Anyone can view published listings" ON public.listings;
CREATE POLICY "Anyone can view published listings" ON public.listings
    FOR SELECT TO public
    USING (
        (is_published = true AND owner_kyc_eligible = true AND status = 'active' AND is_bookable = true)
        OR ((SELECT auth.uid()) = owner_id)
        OR is_admin((SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Owners can insert their listings" ON public.listings;
CREATE POLICY "Owners can insert their listings" ON public.listings
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Owners can update their listings" ON public.listings;
CREATE POLICY "Owners can update their listings" ON public.listings
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = owner_id)
    WITH CHECK (
        (SELECT auth.uid()) = owner_id
        AND (is_published = false OR owner_kyc_eligible = true)
    );

DROP POLICY IF EXISTS "Owners can delete their listings" ON public.listings;
CREATE POLICY "Owners can delete their listings" ON public.listings
    FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = owner_id);

-- 2. Bookings
DROP POLICY IF EXISTS "Users can view bookings they are involved in" ON public.bookings;
CREATE POLICY "Users can view bookings they are involved in" ON public.bookings
    FOR SELECT TO authenticated
    USING (
        (SELECT auth.uid()) = renter_id
        OR EXISTS (
            SELECT 1 FROM public.listings
            WHERE listings.id = bookings.listing_id
              AND listings.owner_id = (SELECT auth.uid())
        )
    );

-- 3. User Profiles
DROP POLICY IF EXISTS "Profiles are restricted to owners and administrators" ON public.user_profiles;
CREATE POLICY "Profiles are restricted to owners and administrators" ON public.user_profiles
    FOR SELECT TO authenticated
    USING (
        (SELECT auth.uid()) = user_id
        OR get_auth_user_type() = ANY (ARRAY['ADMIN'::text, 'SUPER_ADMIN'::text])
    );

DROP POLICY IF EXISTS "Users can update their own profile" ON public.user_profiles;
CREATE POLICY "Users can update their own profile" ON public.user_profiles
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- 4. Favorites
DROP POLICY IF EXISTS "Users can manage their own favorites" ON public.favorites;
CREATE POLICY "Users can manage their own favorites" ON public.favorites
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- 5. Notifications
DROP POLICY IF EXISTS "Users can manage their own notifications" ON public.notifications;
CREATE POLICY "Users can manage their own notifications" ON public.notifications
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- 6. KYC Drafts
DROP POLICY IF EXISTS "Users can manage own kyc_drafts" ON public.kyc_drafts;
CREATE POLICY "Users can manage own kyc_drafts" ON public.kyc_drafts
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- 7. Payout Methods
DROP POLICY IF EXISTS "Users can manage own payout methods" ON public.payout_methods;
CREATE POLICY "Users can manage own payout methods" ON public.payout_methods
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- 8. Owner Tax Profile
DROP POLICY IF EXISTS "Users can view own tax profile" ON public.owner_tax_profile;
CREATE POLICY "Users can view own tax profile" ON public.owner_tax_profile
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- 9. KYC Declarations
DROP POLICY IF EXISTS "Users can view own declarations" ON public.kyc_declarations;
CREATE POLICY "Users can view own declarations" ON public.kyc_declarations
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert own declarations" ON public.kyc_declarations;
CREATE POLICY "Users can insert own declarations" ON public.kyc_declarations
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- 10. Owner KYC Applications
DROP POLICY IF EXISTS "owner_own_kyc" ON public.owner_kyc_applications;
CREATE POLICY "owner_own_kyc" ON public.owner_kyc_applications
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

-- 11. Reviews
DROP POLICY IF EXISTS "insert_own_reviews" ON public.reviews;
CREATE POLICY "insert_own_reviews" ON public.reviews
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = reviewer_id);

DROP POLICY IF EXISTS "select_participant_reviews" ON public.reviews;
CREATE POLICY "select_participant_reviews" ON public.reviews
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = reviewer_id OR (SELECT auth.uid()) = reviewee_id);

-- 12. Conversations
DROP POLICY IF EXISTS "Allow users to see their own conversations" ON public.conversations;
DROP POLICY IF EXISTS "Participants can view conversations" ON public.conversations;
CREATE POLICY "Participants can view conversations" ON public.conversations
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = renter_id OR (SELECT auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Participants can insert conversations" ON public.conversations;
CREATE POLICY "Participants can insert conversations" ON public.conversations
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = renter_id OR (SELECT auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Participants can update conversations" ON public.conversations;
CREATE POLICY "Participants can update conversations" ON public.conversations
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = renter_id OR (SELECT auth.uid()) = owner_id)
    WITH CHECK ((SELECT auth.uid()) = renter_id OR (SELECT auth.uid()) = owner_id);

-- 13. Messages
DROP POLICY IF EXISTS "sender id" ON public.messages;
DROP POLICY IF EXISTS "Participants can view messages" ON public.messages;
CREATE POLICY "Participants can view messages" ON public.messages
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.conversations
            WHERE conversations.id = messages.conversation_id
              AND (conversations.renter_id = (SELECT auth.uid()) OR conversations.owner_id = (SELECT auth.uid()))
        )
    );

DROP POLICY IF EXISTS "Participants can insert messages" ON public.messages;
CREATE POLICY "Participants can insert messages" ON public.messages
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = sender_id
        AND EXISTS (
            SELECT 1 FROM public.conversations
            WHERE conversations.id = messages.conversation_id
              AND (conversations.renter_id = (SELECT auth.uid()) OR conversations.owner_id = (SELECT auth.uid()))
        )
    );
