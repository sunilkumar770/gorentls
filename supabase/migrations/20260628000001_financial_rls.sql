-- Migration: Enable Row-Level Security on Financial Tables
-- Created: 2026-06-28
-- Scope: Protects payments, ledger_transactions, payouts, refund_outbox, and webhook_events.

-- 1. Enable RLS on all 5 tables
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refund_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;

-- 2. Restrictive Policies (Block ALL INSERT/UPDATE/DELETE writes for authenticated and anon users)
-- Since server-side actions use service_role client and security_definer SPs, they bypass these RLS checks.

-- Payments policies
CREATE POLICY block_client_writes_payments ON public.payments
    AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

CREATE POLICY allow_renter_read_payments ON public.payments
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT renter_id FROM public.bookings WHERE id = booking_id
        ) OR auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN')
    );

-- Ledger transactions policies
CREATE POLICY block_client_writes_ledger ON public.ledger_transactions
    AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

CREATE POLICY allow_renter_read_ledger ON public.ledger_transactions
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT renter_id FROM public.bookings WHERE id = booking_id
        ) OR auth.uid() IN (
            SELECT owner_id FROM public.listings WHERE id = (
                SELECT listing_id FROM public.bookings WHERE id = booking_id
            )
        ) OR auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN')
    );

-- Payouts policies
CREATE POLICY block_client_writes_payouts ON public.payouts
    AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

CREATE POLICY allow_owner_read_payouts ON public.payouts
    FOR SELECT TO authenticated
    USING (
        auth.uid() = owner_id OR auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN')
    );

-- Refund outbox policies
CREATE POLICY block_client_writes_refund ON public.refund_outbox
    AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

CREATE POLICY allow_admin_read_refund ON public.refund_outbox
    FOR SELECT TO authenticated
    USING (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'));

-- Webhook events policies
CREATE POLICY block_client_writes_webhook_events ON public.webhook_events
    AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

CREATE POLICY allow_admin_read_webhook_events ON public.webhook_events
    FOR SELECT TO authenticated
    USING (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'));
