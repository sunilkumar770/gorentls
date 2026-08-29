-- =============================================================================
-- Migration: Milestone M1 — Security & Database Remediation Hardening
-- Path: supabase/migrations/20260829180000_m1_security_and_database_remediation.sql
-- Covers: VULN-01, VULN-02, VULN-03, VULN-05, VULN-06, VULN-11
-- =============================================================================

-- =============================================================================
-- 1. VULN-01: Fix transition_booking_status Stored Procedure
-- Remove p_caller_id and p_caller_role parameters; derive identity strictly
-- from auth.uid() and public.is_admin(auth.uid()). Revoke execute from PUBLIC, anon.
-- =============================================================================

-- Drop legacy signature
DROP FUNCTION IF EXISTS public.transition_booking_status(UUID, VARCHAR, UUID, VARCHAR);

CREATE OR REPLACE FUNCTION public.transition_booking_status(
  p_booking_id UUID,
  p_new_status VARCHAR(50)
) RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_current VARCHAR(50);
  v_caller_id UUID;
  v_is_owner BOOLEAN;
  v_is_renter BOOLEAN;
  v_is_admin BOOLEAN;
  v_is_valid BOOLEAN;
  v_owner_id UUID;
  v_refund_amount NUMERIC(12,2);
BEGIN
  -- Derive caller identity and admin status strictly from session
  v_caller_id := auth.uid();
  v_is_admin := (auth.role() = 'service_role' OR (v_caller_id IS NOT NULL AND public.is_admin(v_caller_id)));

  -- Fetch and lock booking row
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  v_current := v_booking.booking_status;
  
  -- Resolve Listing Owner ID
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_booking.listing_id;

  v_is_owner := (v_caller_id IS NOT NULL AND v_owner_id = v_caller_id);
  v_is_renter := (v_caller_id IS NOT NULL AND v_booking.renter_id = v_caller_id);

  -- RBAC Validation on state transition authorization
  CASE p_new_status
    WHEN 'CONFIRMED', 'IN_USE', 'COMPLETED', 'NO_SHOW', 'DISPUTED' THEN
      IF NOT v_is_owner AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Only the listing owner or admin can perform this action';
      END IF;
    WHEN 'RETURNED' THEN
      IF NOT v_is_owner AND NOT v_is_renter AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Only the listing owner, renter, or admin can perform this action';
      END IF;
    WHEN 'CANCELLED' THEN
      IF NOT v_is_owner AND NOT v_is_renter AND NOT v_is_admin THEN
        RAISE EXCEPTION 'Not authorized to cancel this booking';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported direct status transition to: %', p_new_status;
  END CASE;

  -- Validate state machine transition pathway
  v_is_valid := FALSE;
  CASE v_current
    WHEN 'PENDING_PAYMENT' THEN
      IF p_new_status IN ('PENDING', 'CONFIRMED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
    WHEN 'PENDING' THEN
      IF p_new_status IN ('CONFIRMED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
    WHEN 'CONFIRMED' THEN
      IF p_new_status IN ('IN_USE', 'CANCELLED', 'NO_SHOW') THEN v_is_valid := TRUE; END IF;
    WHEN 'IN_USE' THEN
      IF p_new_status IN ('RETURNED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'RETURNED' THEN
      IF p_new_status IN ('COMPLETED', 'DISPUTED') THEN v_is_valid := TRUE; END IF;
    WHEN 'DISPUTED' THEN
      IF p_new_status IN ('COMPLETED', 'CANCELLED') THEN v_is_valid := TRUE; END IF;
  END CASE;

  IF NOT v_is_valid THEN
    RAISE EXCEPTION 'Invalid booking transition: % -> % (booking: %)', v_current, p_new_status, p_booking_id;
  END IF;

  -- Execute state transition side-effects
  IF p_new_status = 'CONFIRMED' THEN
    IF NOT EXISTS (SELECT 1 FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id) THEN
      INSERT INTO public.blocked_dates (listing_id, booking_id, start_date, end_date, reason, created_at)
      VALUES (v_booking.listing_id, p_booking_id, v_booking.start_date, v_booking.end_date, 'BOOKING', NOW());
    END IF;
  ELSIF p_new_status = 'CANCELLED' THEN
    DELETE FROM public.blocked_dates WHERE listing_id = v_booking.listing_id AND booking_id = p_booking_id;
  END IF;

  -- Handle Escrow status updates and refund outbox enqueue
  IF p_new_status = 'IN_USE' THEN
    UPDATE public.bookings
    SET escrow_status = 'FULL_HELD',
        booking_status = 'IN_USE',
        status = 'IN_USE',
        handover_at = NOW(),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;

  ELSIF p_new_status = 'RETURNED' THEN
    UPDATE public.bookings
    SET escrow_status = 'READY_FOR_PAYOUT',
        booking_status = 'RETURNED',
        status = 'RETURNED',
        returned_at = NOW(),
        dispute_window_ends_at = NOW() + INTERVAL '24 hours',
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;

  ELSIF p_new_status = 'CANCELLED' THEN
    IF v_booking.escrow_status IN ('ADVANCE_HELD', 'FULL_HELD') THEN
      -- Apply renter cancellation time-bands
      IF v_is_renter THEN
        DECLARE
          v_hours_until_start INTEGER;
          v_advance_refund_fraction NUMERIC(4,2);
          v_advance_rental NUMERIC(12,2);
          v_paid_rental NUMERIC(12,2);
          v_rental_refund NUMERIC(12,2);
          v_security_deposit NUMERIC(12,2);
        BEGIN
          v_hours_until_start := EXTRACT(EPOCH FROM (v_booking.start_date::timestamp - NOW())) / 3600;
          
          IF v_hours_until_start >= 72 THEN
            v_advance_refund_fraction := 1.00;
          ELSIF v_hours_until_start >= 24 THEN
            v_advance_refund_fraction := 0.50;
          ELSE
            v_advance_refund_fraction := 0.00;
          END IF;

          v_security_deposit := COALESCE(v_booking.security_deposit, 0);
          v_advance_rental := GREATEST(0.00, COALESCE(v_booking.advance_amount, 0) - v_security_deposit);
          
          IF v_booking.escrow_status = 'FULL_HELD' THEN
            v_paid_rental := v_advance_rental + COALESCE(v_booking.remaining_amount, 0);
          ELSE
            v_paid_rental := v_advance_rental;
          END IF;

          v_rental_refund := ROUND(v_paid_rental * v_advance_refund_fraction, 2);
          v_refund_amount := v_rental_refund + v_security_deposit;
        END;
      ELSE
        -- Owner or Admin cancels: 100% refund of all paid amounts
        DECLARE
          v_total_held NUMERIC(12,2);
        BEGIN
          IF v_booking.escrow_status = 'FULL_HELD' THEN
            v_total_held := COALESCE(v_booking.advance_amount, 0) + COALESCE(v_booking.remaining_amount, 0);
          ELSE
            v_total_held := COALESCE(v_booking.advance_amount, 0);
          END IF;
          v_refund_amount := v_total_held;
        END;
      END IF;

      -- Enqueue outbox job if there is a refund amount and payment ID
      IF v_booking.razorpay_payment_id IS NOT NULL AND v_refund_amount > 0 THEN
        INSERT INTO public.refund_outbox (booking_id, payment_id, amount, reason, status, next_retry_at, created_at, updated_at)
        VALUES (p_booking_id, v_booking.razorpay_payment_id, v_refund_amount, 'Booking cancelled by ' || (CASE WHEN v_is_renter THEN 'renter' ELSE 'owner' END), 'PENDING', NOW(), NOW(), NOW());
      ELSE
        UPDATE public.bookings SET escrow_status = 'REFUNDED' WHERE id = p_booking_id;
      END IF;
    END IF;

    UPDATE public.bookings
    SET booking_status = 'CANCELLED',
        status = 'CANCELLED',
        cancellation_reason = COALESCE(cancellation_reason, 
          CASE 
            WHEN v_is_renter THEN 'RENTER_CANCELLED'
            WHEN v_is_owner THEN 'OWNER_CANCELLED'
            ELSE 'ADMIN_CANCELLED'
          END
        ),
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;

  ELSE
    UPDATE public.bookings
    SET booking_status = p_new_status,
        status = p_new_status,
        updated_at = NOW()
    WHERE id = p_booking_id
    RETURNING * INTO v_booking;
  END IF;

  RETURN v_booking;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.transition_booking_status(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_booking_status(UUID, VARCHAR) TO authenticated, service_role;


-- =============================================================================
-- 2. VULN-02: Fix owner_kyc_applications Public PII Leak & Create store_public_ratings View
-- Drop the overly permissive public SELECT policy and expose only non-sensitive columns
-- through a secure view with security_barrier = true.
-- =============================================================================

DROP POLICY IF EXISTS "Public can view approved KYC google rating fields" ON public.owner_kyc_applications;

CREATE OR REPLACE VIEW public.store_public_ratings
WITH (security_barrier = true) AS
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


-- =============================================================================
-- 3. VULN-03: Prevent KYC Self-Approval
-- Split owner_own_kyc RLS policy into distinct SELECT, INSERT, and restricted UPDATE.
-- Add BEFORE UPDATE trigger preventing non-admins from modifying status or review metadata.
-- =============================================================================

DROP POLICY IF EXISTS owner_own_kyc ON public.owner_kyc_applications;
DROP POLICY IF EXISTS owner_select_own_kyc ON public.owner_kyc_applications;
DROP POLICY IF EXISTS owner_insert_own_kyc ON public.owner_kyc_applications;
DROP POLICY IF EXISTS owner_update_own_kyc ON public.owner_kyc_applications;

-- Owners can view their own application
CREATE POLICY owner_select_own_kyc ON public.owner_kyc_applications
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());

-- Owners can insert their initial application with default/pending status
CREATE POLICY owner_insert_own_kyc ON public.owner_kyc_applications
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() AND (status IS NULL OR status IN ('SUBMITTED', 'PENDING')));

-- Owners can update non-privileged application fields
CREATE POLICY owner_update_own_kyc ON public.owner_kyc_applications
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- BEFORE UPDATE Trigger enforcing admin privilege for status & review metadata changes
CREATE OR REPLACE FUNCTION public.protect_kyc_status_update()
RETURNS TRIGGER AS $$
BEGIN
    IF (NEW.status IS DISTINCT FROM OLD.status OR 
        NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by OR 
        NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR 
        NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason OR
        NEW.verified_by IS DISTINCT FROM OLD.verified_by OR
        NEW.verified_at IS DISTINCT FROM OLD.verified_at OR
        NEW.admin_notes IS DISTINCT FROM OLD.admin_notes) THEN
        
        IF NOT (auth.role() = 'service_role' OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))) THEN
            RAISE EXCEPTION 'Unauthorized: Only administrators can modify KYC review status or audit fields';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_protect_kyc_status_update ON public.owner_kyc_applications;
CREATE TRIGGER trg_protect_kyc_status_update
    BEFORE UPDATE ON public.owner_kyc_applications
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_kyc_status_update();


-- =============================================================================
-- 4. VULN-05: Revoke Execute on Internal Financial & Admin Stored Procedures
-- Revoke PUBLIC, anon, and authenticated from calling high-privilege procedures directly.
-- =============================================================================

DO $$
BEGIN
    -- create_booking_transaction
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'create_booking_transaction') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.create_booking_transaction FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_booking_transaction TO service_role;';
    END IF;

    -- process_refund_split
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'process_refund_split') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.process_refund_split FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.process_refund_split TO service_role;';
    END IF;

    -- process_payout_split
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'process_payout_split') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.process_payout_split FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.process_payout_split TO service_role;';
    END IF;

    -- process_payout_success
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'process_payout_success') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.process_payout_success FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.process_payout_success TO service_role;';
    END IF;

    -- confirm_payment_and_booking
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'confirm_payment_and_booking') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking FROM PUBLIC, anon;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.confirm_payment_and_booking TO authenticated, service_role;';
    END IF;

    -- check_ledger_imbalances
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'check_ledger_imbalances') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.check_ledger_imbalances FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.check_ledger_imbalances TO service_role;';
    END IF;

    -- reset_listing_review_stats
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'reset_listing_review_stats') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.reset_listing_review_stats FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.reset_listing_review_stats TO service_role;';
    END IF;

    -- cleanup_rate_limit_buckets
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'cleanup_rate_limit_buckets') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.cleanup_rate_limit_buckets FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.cleanup_rate_limit_buckets TO service_role;';
    END IF;

    -- expire_pending_bookings
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'expire_pending_bookings') THEN
        EXECUTE 'REVOKE EXECUTE ON FUNCTION public.expire_pending_bookings FROM PUBLIC, anon, authenticated;';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.expire_pending_bookings TO service_role;';
    END IF;
END $$;


-- =============================================================================
-- 5. VULN-06: Replace Non-Existent auth.jwt()->>'user_type' with public.is_admin(auth.uid())
-- Update all financial, audit, and admin RLS policies across the schema.
-- =============================================================================

-- A. Payments table
DROP POLICY IF EXISTS allow_renter_read_payments ON public.payments;
CREATE POLICY allow_renter_read_payments ON public.payments
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT renter_id FROM public.bookings WHERE id = booking_id
        ) OR public.is_admin(auth.uid())
    );

-- B. Ledger Transactions table
DROP POLICY IF EXISTS allow_renter_read_ledger ON public.ledger_transactions;
CREATE POLICY allow_renter_read_ledger ON public.ledger_transactions
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT renter_id FROM public.bookings WHERE id = booking_id
        ) OR auth.uid() IN (
            SELECT owner_id FROM public.listings WHERE id = (
                SELECT listing_id FROM public.bookings WHERE id = booking_id
            )
        ) OR public.is_admin(auth.uid())
    );

-- C. Payouts table
DROP POLICY IF EXISTS allow_owner_read_payouts ON public.payouts;
CREATE POLICY allow_owner_read_payouts ON public.payouts
    FOR SELECT TO authenticated
    USING (
        auth.uid() = owner_id OR public.is_admin(auth.uid())
    );

-- D. Refund Outbox table
DROP POLICY IF EXISTS allow_admin_read_refund ON public.refund_outbox;
CREATE POLICY allow_admin_read_refund ON public.refund_outbox
    FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

-- E. Webhook Events table
DROP POLICY IF EXISTS allow_admin_read_webhook_events ON public.webhook_events;
CREATE POLICY allow_admin_read_webhook_events ON public.webhook_events
    FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

-- F. Ledger Audit Alerts table
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'ledger_audit_alerts' AND relnamespace = 'public'::regnamespace) THEN
        DROP POLICY IF EXISTS admin_read_alerts ON public.ledger_audit_alerts;
        DROP POLICY IF EXISTS admin_update_alerts ON public.ledger_audit_alerts;

        CREATE POLICY admin_read_alerts ON public.ledger_audit_alerts
            FOR SELECT TO authenticated
            USING (public.is_admin(auth.uid()));

        CREATE POLICY admin_update_alerts ON public.ledger_audit_alerts
            FOR UPDATE TO authenticated
            USING (public.is_admin(auth.uid()))
            WITH CHECK (public.is_admin(auth.uid()));
    END IF;
END $$;

-- G. Reconciliation Runs & Results
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'reconciliation_runs' AND relnamespace = 'public'::regnamespace) THEN
        DROP POLICY IF EXISTS admin_read_reconciliation_runs ON public.reconciliation_runs;
        DROP POLICY IF EXISTS admin_write_reconciliation_runs ON public.reconciliation_runs;

        CREATE POLICY admin_read_reconciliation_runs ON public.reconciliation_runs
            FOR SELECT TO authenticated
            USING (public.is_admin(auth.uid()));

        CREATE POLICY admin_write_reconciliation_runs ON public.reconciliation_runs
            FOR ALL TO authenticated
            USING (public.is_admin(auth.uid()))
            WITH CHECK (public.is_admin(auth.uid()));
    END IF;

    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'reconciliation_results' AND relnamespace = 'public'::regnamespace) THEN
        DROP POLICY IF EXISTS admin_read_reconciliation_results ON public.reconciliation_results;
        DROP POLICY IF EXISTS admin_write_reconciliation_results ON public.reconciliation_results;

        CREATE POLICY admin_read_reconciliation_results ON public.reconciliation_results
            FOR SELECT TO authenticated
            USING (public.is_admin(auth.uid()));

        CREATE POLICY admin_write_reconciliation_results ON public.reconciliation_results
            FOR ALL TO authenticated
            USING (public.is_admin(auth.uid()))
            WITH CHECK (public.is_admin(auth.uid()));
    END IF;
END $$;

-- H. Owner KYC Applications Admin Policies
DROP POLICY IF EXISTS admin_read_kyc ON public.owner_kyc_applications;
DROP POLICY IF EXISTS admin_select_kyc ON public.owner_kyc_applications;
DROP POLICY IF EXISTS admin_update_kyc ON public.owner_kyc_applications;

CREATE POLICY admin_select_kyc ON public.owner_kyc_applications
    FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

CREATE POLICY admin_update_kyc ON public.owner_kyc_applications
    FOR UPDATE TO authenticated
    USING (public.is_admin(auth.uid()))
    WITH CHECK (public.is_admin(auth.uid()));

-- I. Admin Dashboard Stats Function
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    stats json;
    is_admin_user boolean;
BEGIN
    is_admin_user := public.is_admin(auth.uid()) OR auth.role() = 'service_role';
    IF is_admin_user IS NOT TRUE THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can access dashboard statistics';
    END IF;

    SELECT json_build_object(
        'totalUsers', (SELECT COUNT(*) FROM public.users),
        'totalListings', (SELECT COUNT(*) FROM public.listings),
        'totalBookings', (SELECT COUNT(*) FROM public.bookings),
        'totalRevenue', (SELECT COALESCE(SUM(total_amount), 0) FROM public.bookings WHERE status = 'COMPLETED'),
        'activeRentals', (SELECT COUNT(*) FROM public.bookings WHERE status = 'IN_USE'),
        'pendingKYC', (SELECT COUNT(*) FROM public.user_profiles WHERE kyc_status = 'SUBMITTED'),
        'pendingDisputes', (SELECT COUNT(*) FROM public.disputes WHERE status = 'OPEN')
    ) INTO stats;

    RETURN stats;
END;
$$;


-- =============================================================================
-- 6. VULN-11: Standardize KYC Storage Bucket to 'kyc-documents'
-- Ensure canonical bucket id 'kyc-documents' exists and has strict RLS policies.
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kyc-documents', 'kyc-documents', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET 
    public = FALSE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- Clean up storage policies
DROP POLICY IF EXISTS "Allow users to view/manage their own KYC docs" ON storage.objects;
DROP POLICY IF EXISTS "Allow admins to view all KYC docs" ON storage.objects;
DROP POLICY IF EXISTS "owner_upload_own_kyc_docs" ON storage.objects;
DROP POLICY IF EXISTS "owner_read_own_kyc_docs" ON storage.objects;
DROP POLICY IF EXISTS "owner_update_own_kyc_docs" ON storage.objects;
DROP POLICY IF EXISTS "admin_read_all_kyc_docs" ON storage.objects;

-- Storage RLS on 'kyc-documents' bucket
CREATE POLICY "owner_upload_own_kyc_docs" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'kyc-documents' AND
        (storage.foldername(name))[1] = auth.uid()::text
    );

CREATE POLICY "owner_read_own_kyc_docs" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'kyc-documents' AND
        ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin(auth.uid()))
    );

CREATE POLICY "owner_update_own_kyc_docs" ON storage.objects
    FOR UPDATE TO authenticated
    USING (
        bucket_id = 'kyc-documents' AND
        (storage.foldername(name))[1] = auth.uid()::text
    )
    WITH CHECK (
        bucket_id = 'kyc-documents' AND
        (storage.foldername(name))[1] = auth.uid()::text
    );

CREATE POLICY "admin_all_kyc_docs" ON storage.objects
    FOR ALL TO authenticated
    USING (
        bucket_id = 'kyc-documents' AND
        public.is_admin(auth.uid())
    )
    WITH CHECK (
        bucket_id = 'kyc-documents' AND
        public.is_admin(auth.uid())
    );
