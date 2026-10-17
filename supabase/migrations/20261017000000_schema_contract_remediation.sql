-- ==============================================================================
-- Migration: Schema Contract Remediation & Integrity Hardening
-- Version: 20261017000000
-- Description:
--   1. Idempotently resolve trust_scores view/table collision (DROP VIEW CASCADE)
--   2. Update bookings_status_check check constraint to include 'RETURNED'
--   3. Create missing public.handover_logs relation with RLS and policies
--   4. Ensure public.reviews has listing_id column for stats sync
--   5. Harden SECURITY DEFINER functions (including notify_booking_event) with explicit SET search_path = public, pg_temp
--   6. Notify PostgREST to reload schema cache
-- ==============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. IDEMPOTENT TRUST SCORES VIEW / TABLE COLLISION REMEDIATION
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'trust_scores'
    ) THEN
        DROP VIEW IF EXISTS public.trust_scores CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.trust_scores (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    average_rating NUMERIC(3,2) DEFAULT NULL,
    total_reviews INTEGER NOT NULL DEFAULT 0,
    completion_rate NUMERIC(5,2) DEFAULT NULL,
    cancellation_rate NUMERIC(5,2) DEFAULT NULL,
    dispute_rate NUMERIC(5,2) DEFAULT NULL,
    reputation_score NUMERIC(5,2) DEFAULT NULL,
    updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.trust_scores ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Trust scores viewable by everyone' AND tablename = 'trust_scores'
    ) THEN
        CREATE POLICY "Trust scores viewable by everyone" ON public.trust_scores
            FOR SELECT USING (true);
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. UPDATE BOOKINGS STATUS CHECK CONSTRAINT (INCLUDE 'RETURNED')
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
    IF to_regclass('public.bookings') IS NOT NULL THEN
        ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
        ALTER TABLE public.bookings ADD CONSTRAINT bookings_status_check
            CHECK (status IN (
                'PENDING',
                'PENDING_OWNER_REVIEW',
                'PENDING_PAYMENT',
                'CONFIRMED',
                'IN_USE',
                'IN_PROGRESS',
                'RETURNED',
                'COMPLETED',
                'CANCELLED',
                'REJECTED',
                'PAYMENT_FAILED',
                'NO_SHOW',
                'DISPUTED',
                'EXPIRED',
                'ACTIVE'
            ));
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. CREATE HANDOVER LOGS RELATION & RLS POLICIES
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.handover_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    log_type TEXT NOT NULL CHECK (log_type IN ('PICKUP', 'RETURN')),
    logged_by UUID NOT NULL REFERENCES auth.users(id),
    item_condition TEXT,
    evidence_images TEXT[] DEFAULT '{}',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_handover_logs_booking_id ON public.handover_logs(booking_id);
CREATE INDEX IF NOT EXISTS idx_handover_logs_logged_by ON public.handover_logs(logged_by);
CREATE INDEX IF NOT EXISTS idx_handover_logs_log_type ON public.handover_logs(log_type);

ALTER TABLE public.handover_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Users can view own handover logs' AND tablename = 'handover_logs'
    ) THEN
        CREATE POLICY "Users can view own handover logs" ON public.handover_logs
            FOR SELECT TO authenticated
            USING (auth.uid() = logged_by);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Users can insert own handover logs' AND tablename = 'handover_logs'
    ) THEN
        CREATE POLICY "Users can insert own handover logs" ON public.handover_logs
            FOR INSERT TO authenticated
            WITH CHECK (auth.uid() = logged_by);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Service role manages handover logs' AND tablename = 'handover_logs'
    ) THEN
        CREATE POLICY "Service role manages handover logs" ON public.handover_logs
            FOR ALL TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3.1 ENSURE REVIEWS.LISTING_ID COLUMN EXISTS FOR STATS SYNC & QUERIES
-- ─────────────────────────────────────────────────────────────────────────────
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'reviews' AND column_name = 'listing_id'
    ) THEN
        ALTER TABLE public.reviews ADD COLUMN listing_id UUID REFERENCES public.listings(id) ON DELETE CASCADE;
        CREATE INDEX IF NOT EXISTS idx_reviews_listing_id ON public.reviews(listing_id);
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. HARDEN SECURITY DEFINER FUNCTIONS (EXPLICIT SET search_path = public, pg_temp)
-- ─────────────────────────────────────────────────────────────────────────────

-- 4.1 check_and_increment_rate_limit
CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_key TEXT, 
  p_limit INTEGER, 
  p_window_seconds INTEGER
) RETURNS TABLE(is_blocked BOOLEAN, current_count INTEGER) 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO public.rate_limit_buckets (key, request_count, window_start)
  VALUES (p_key, 1, now())
  ON CONFLICT (key) DO UPDATE SET
    request_count = CASE 
      WHEN rate_limit_buckets.window_start < now() - (p_window_seconds || ' seconds')::interval 
      THEN 1
      ELSE rate_limit_buckets.request_count + 1 
    END,
    window_start = CASE 
      WHEN rate_limit_buckets.window_start < now() - (p_window_seconds || ' seconds')::interval 
      THEN now() 
      ELSE rate_limit_buckets.window_start 
    END,
    updated_at = now()
  RETURNING rate_limit_buckets.request_count INTO v_count;

  RETURN QUERY SELECT (v_count > p_limit), v_count;
END;
$$;

-- 4.2 cleanup_rate_limit_buckets
CREATE OR REPLACE FUNCTION public.cleanup_rate_limit_buckets() 
RETURNS void 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.rate_limit_buckets WHERE window_start < now() - INTERVAL '1 hour';
END;
$$;

-- 4.3 reset_listing_review_stats
CREATE OR REPLACE FUNCTION public.reset_listing_review_stats()
RETURNS void 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.listings
  SET rating_count = 0, total_ratings = 0
  WHERE id NOT IN (
    SELECT DISTINCT listing_id FROM public.reviews
    WHERE moderation_status = 'APPROVED' AND listing_id IS NOT NULL
  );
  UPDATE public.listings l
  SET rating_count  = s.review_count,
      total_ratings = s.total_rating
  FROM public.listing_review_stats s
  WHERE l.id = s.listing_id AND s.review_count > 0;
END;
$$;

-- 4.4 sync_listing_review_stats
CREATE OR REPLACE FUNCTION public.sync_listing_review_stats()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
DECLARE target_listing_id UUID;
BEGIN
  target_listing_id := COALESCE(NEW.listing_id, OLD.listing_id);
  IF target_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET rating_count  = (SELECT COUNT(*) FROM public.reviews WHERE listing_id = target_listing_id AND moderation_status = 'APPROVED'),
        total_ratings = (SELECT COALESCE(SUM(rating), 0) FROM public.reviews WHERE listing_id = target_listing_id AND moderation_status = 'APPROVED')
    WHERE id = target_listing_id;
  END IF;
  RETURN NEW;
END;
$$;

-- 4.5 handle_new_message_sync
CREATE OR REPLACE FUNCTION public.handle_new_message_sync()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
DECLARE
  v_renter_id UUID;
  v_owner_id UUID;
BEGIN
  SELECT renter_id, owner_id INTO v_renter_id, v_owner_id
  FROM public.conversations
  WHERE id = NEW.conversation_id;

  IF NEW.sender_id = v_renter_id THEN
    UPDATE public.conversations
    SET 
      last_message = NEW.message_text,
      last_message_at = NEW.created_at,
      updated_at = NOW(),
      owner_unread = owner_unread + 1
    WHERE id = NEW.conversation_id;
  ELSE
    UPDATE public.conversations
    SET 
      last_message = NEW.message_text,
      last_message_at = NEW.created_at,
      updated_at = NOW(),
      renter_unread = renter_unread + 1
    WHERE id = NEW.conversation_id;
  END IF;
  
  RETURN NEW;
END;
$$;

-- 4.6 sync_listing_ratings
CREATE OR REPLACE FUNCTION public.sync_listing_ratings()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
DECLARE
    v_total_ratings NUMERIC(12,2);
    v_rating_count INTEGER;
    v_target_listing_id UUID;
BEGIN
    IF (TG_OP = 'INSERT') THEN
        v_target_listing_id := NEW.listing_id;
    ELSIF (TG_OP = 'UPDATE') THEN
        v_target_listing_id := NEW.listing_id;
    ELSIF (TG_OP = 'DELETE') THEN
        v_target_listing_id := OLD.listing_id;
    END IF;

    SELECT COALESCE(SUM(rating), 0), COUNT(id)
    INTO v_total_ratings, v_rating_count
    FROM public.reviews
    WHERE listing_id = v_target_listing_id;

    UPDATE public.listings
    SET total_ratings = v_total_ratings,
        rating_count = v_rating_count
    WHERE id = v_target_listing_id;

    RETURN NULL;
END;
$$;

-- 4.7 notify_booking_event
CREATE OR REPLACE FUNCTION public.notify_booking_event()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Notify renter when booking is CONFIRMED
  IF NEW.status = 'CONFIRMED' AND (OLD.status = 'PENDING_PAYMENT' OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.renter_id, 'BOOKING_CONFIRMED',
      'Booking Confirmed!',
      'Your booking for item (ID: ' || NEW.listing_id || ') has been confirmed.');

    -- Also notify owner
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.owner_id, 'NEW_BOOKING',
      'New Booking Received',
      'You have a new confirmed booking for item (ID: ' || NEW.listing_id || ').');
  END IF;

  -- Notify renter on CANCELLED
  IF NEW.status = 'CANCELLED' AND (OLD.status != 'CANCELLED' OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.renter_id, 'BOOKING_CANCELLED',
      'Booking Cancelled',
      'Your booking for item (ID: ' || NEW.listing_id || ') has been cancelled.');
  END IF;

  -- Notify owner on completion / payout processed
  IF NEW.status = 'COMPLETED' AND (OLD.status != 'COMPLETED' OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.owner_id, 'PAYOUT_QUEUED',
      'Payout Queued',
      'Your rental is complete. Payout is being processed.');
  END IF;

  RETURN NEW;
END;
$$;

-- Ensure ALTER FUNCTION SET search_path is also executed on any existing definitions
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON p.pronamespace = n.oid
        WHERE n.nspname = 'public' AND p.proname = 'check_and_increment_rate_limit'
    ) THEN
        ALTER FUNCTION public.check_and_increment_rate_limit(TEXT, INTEGER, INTEGER) SET search_path = public, pg_temp;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON p.pronamespace = n.oid
        WHERE n.nspname = 'public' AND p.proname = 'cleanup_rate_limit_buckets'
    ) THEN
        ALTER FUNCTION public.cleanup_rate_limit_buckets() SET search_path = public, pg_temp;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON p.pronamespace = n.oid
        WHERE n.nspname = 'public' AND p.proname = 'reset_listing_review_stats'
    ) THEN
        ALTER FUNCTION public.reset_listing_review_stats() SET search_path = public, pg_temp;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON p.pronamespace = n.oid
        WHERE n.nspname = 'public' AND p.proname = 'sync_listing_review_stats'
    ) THEN
        ALTER FUNCTION public.sync_listing_review_stats() SET search_path = public, pg_temp;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON p.pronamespace = n.oid
        WHERE n.nspname = 'public' AND p.proname = 'handle_new_message_sync'
    ) THEN
        ALTER FUNCTION public.handle_new_message_sync() SET search_path = public, pg_temp;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON p.pronamespace = n.oid
        WHERE n.nspname = 'public' AND p.proname = 'sync_listing_ratings'
    ) THEN
        ALTER FUNCTION public.sync_listing_ratings() SET search_path = public, pg_temp;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON p.pronamespace = n.oid
        WHERE n.nspname = 'public' AND p.proname = 'notify_booking_event'
    ) THEN
        ALTER FUNCTION public.notify_booking_event() SET search_path = public, pg_temp;
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. SCHEMA DRIFT REMEDIATION: MISSING TABLES, COLUMNS & VIEWS
-- ─────────────────────────────────────────────────────────────────────────────

-- 6.1 Bookings table drift columns
DO $$ BEGIN
    IF to_regclass('public.bookings') IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'invoice_url') THEN
            ALTER TABLE public.bookings ADD COLUMN invoice_url TEXT;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'tax_amount') THEN
            ALTER TABLE public.bookings ADD COLUMN tax_amount NUMERIC(12,2) DEFAULT 0.00 NOT NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'recovery_sent_at') THEN
            ALTER TABLE public.bookings ADD COLUMN recovery_sent_at TIMESTAMPTZ;
        END IF;
    END IF;
END $$;

-- 6.2 Owner KYC Applications drift columns
DO $$ BEGIN
    IF to_regclass('public.owner_kyc_applications') IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'owner_kyc_applications' AND column_name = 'google_business_url') THEN
            ALTER TABLE public.owner_kyc_applications ADD COLUMN google_business_url TEXT;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'owner_kyc_applications' AND column_name = 'google_rating') THEN
            ALTER TABLE public.owner_kyc_applications ADD COLUMN google_rating NUMERIC(3,2);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'owner_kyc_applications' AND column_name = 'google_review_count') THEN
            ALTER TABLE public.owner_kyc_applications ADD COLUMN google_review_count INTEGER DEFAULT 0;
        END IF;
    END IF;
END $$;

-- 6.3 Payment Reconciliation Issues drift columns
DO $$ 
DECLARE
    v_col TEXT;
BEGIN
    IF to_regclass('public.payment_reconciliation_issues') IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_reconciliation_issues' AND column_name = 'alert_sent_at') THEN
            ALTER TABLE public.payment_reconciliation_issues ADD COLUMN alert_sent_at TIMESTAMPTZ;
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_reconciliation_issues' AND column_name = 'observed_at') THEN
            v_col := 'observed_at';
        ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_reconciliation_issues' AND column_name = 'created_at') THEN
            v_col := 'created_at';
        END IF;

        IF v_col IS NOT NULL THEN
            EXECUTE format('CREATE INDEX IF NOT EXISTS idx_recon_unsent ON public.payment_reconciliation_issues(%I) WHERE alert_sent_at IS NULL', v_col);
        END IF;
    END IF;
END $$;

-- 6.4 CSP Violations Table & RLS
CREATE TABLE IF NOT EXISTS public.csp_violations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    violated_directive TEXT,
    blocked_uri TEXT,
    document_uri TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.csp_violations ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Service role manages csp_violations' AND tablename = 'csp_violations'
    ) THEN
        CREATE POLICY "Service role manages csp_violations" ON public.csp_violations
            FOR ALL TO service_role USING (true) WITH CHECK (true);
    END IF;
END $$;

-- 6.5 Processed Events Table & RLS
CREATE TABLE IF NOT EXISTS public.processed_events (
    razorpay_payment_id TEXT PRIMARY KEY,
    booking_id UUID REFERENCES public.bookings(id) ON DELETE CASCADE,
    source TEXT NOT NULL CHECK (source IN ('webhook', 'callback')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_processed_events_booking_id ON public.processed_events(booking_id);
ALTER TABLE public.processed_events ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Service role manages processed_events' AND tablename = 'processed_events'
    ) THEN
        CREATE POLICY "Service role manages processed_events" ON public.processed_events
            FOR ALL TO service_role USING (true) WITH CHECK (true);
    END IF;
END $$;

-- 6.6 Invoice Generation Jobs Table & RLS
CREATE TABLE IF NOT EXISTS public.invoice_generation_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_invoice_jobs_pending ON public.invoice_generation_jobs(status, created_at) WHERE status = 'PENDING';
ALTER TABLE public.invoice_generation_jobs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Service role manages invoice_generation_jobs' AND tablename = 'invoice_generation_jobs'
    ) THEN
        CREATE POLICY "Service role manages invoice_generation_jobs" ON public.invoice_generation_jobs
            FOR ALL TO service_role USING (true) WITH CHECK (true);
    END IF;
END $$;

-- 6.7 Store Public Ratings View
DROP VIEW IF EXISTS public.store_public_ratings CASCADE;
CREATE OR REPLACE VIEW public.store_public_ratings AS
SELECT
    user_id,
    store_name,
    store_type,
    google_rating,
    google_review_count,
    google_business_url
FROM public.owner_kyc_applications
WHERE status = 'APPROVED';
GRANT SELECT ON public.store_public_ratings TO anon, authenticated, service_role;

-- 6.8 User Profiles drift columns
DO $$ BEGIN
    IF to_regclass('public.user_profiles') IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_profiles' AND column_name = 'kyc_rejection_reason') THEN
            ALTER TABLE public.user_profiles ADD COLUMN kyc_rejection_reason TEXT;
        END IF;
    END IF;
END $$;

-- 6.9 Schema Columns View (for static contract and drift verification)
CREATE OR REPLACE VIEW public.schema_columns AS
SELECT 
    c.relname::text AS table_name,
    a.attname::text AS column_name,
    t.typname::text AS data_type
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid
JOIN pg_type t ON t.oid = a.atttypid
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'v', 'm', 'p')
  AND a.attnum > 0
  AND NOT a.attisdropped;
GRANT SELECT ON public.schema_columns TO anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. RELOAD POSTGREST CACHE
-- ─────────────────────────────────────────────────────────────────────────────
NOTIFY pgrst, 'reload schema';
