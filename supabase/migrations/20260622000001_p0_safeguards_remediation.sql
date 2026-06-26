-- Migration: Phase 4.1 Safeguards & Reconciliation Setup
-- Created: 2026-06-22
-- Scope: Duplicate payment protection index, PROCESSING payout status, reconciliation tables

-- 1. Create a partial unique index on payments(razorpay_payment_id)
-- Prevents duplicate payment rows while allowing multiple null values for pending orders.
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_razorpay_payment_id_unique 
ON public.payments (razorpay_payment_id) 
WHERE razorpay_payment_id IS NOT NULL;

-- 2. Add 'PROCESSING' status to payout_status enum
-- Required for payout execution locking.
ALTER TYPE public.payout_status ADD VALUE IF NOT EXISTS 'PROCESSING';

-- 3. Create public.reconciliation_runs table
CREATE TABLE IF NOT EXISTS public.reconciliation_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status VARCHAR(20) NOT NULL, -- 'SUCCESS', 'FAILED', 'MISMATCH'
    total_records_processed INTEGER NOT NULL,
    total_mismatches INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Create public.reconciliation_results table
CREATE TABLE IF NOT EXISTS public.reconciliation_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID NOT NULL REFERENCES public.reconciliation_runs(id) ON DELETE CASCADE,
    entity_type VARCHAR(20) NOT NULL, -- 'PAYMENT', 'PAYOUT', 'REFUND'
    external_id VARCHAR(100), -- razorpay_payment_id, rp_payout_id, rp_refund_id
    internal_id UUID, -- booking_id or payment_id or payout_id
    discrepancy_type VARCHAR(50) NOT NULL, -- 'MISSING_IN_DB', 'MISSING_IN_GATEWAY', 'AMOUNT_MISMATCH', 'STATUS_MISMATCH'
    external_amount NUMERIC(12,2),
    internal_amount NUMERIC(12,2),
    external_status VARCHAR(50),
    internal_status VARCHAR(50),
    resolved BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Enable RLS
ALTER TABLE public.reconciliation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliation_results ENABLE ROW LEVEL SECURITY;

-- 6. Add RLS Policies for Admin / Super Admin access
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'admin_read_reconciliation_runs' AND polrelid = 'public.reconciliation_runs'::regclass
    ) THEN
        CREATE POLICY admin_read_reconciliation_runs ON public.reconciliation_runs
            FOR SELECT TO authenticated
            USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'admin_write_reconciliation_runs' AND polrelid = 'public.reconciliation_runs'::regclass
    ) THEN
        CREATE POLICY admin_write_reconciliation_runs ON public.reconciliation_runs
            FOR ALL TO authenticated
            USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN')
            WITH CHECK (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'admin_read_reconciliation_results' AND polrelid = 'public.reconciliation_results'::regclass
    ) THEN
        CREATE POLICY admin_read_reconciliation_results ON public.reconciliation_results
            FOR SELECT TO authenticated
            USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'admin_write_reconciliation_results' AND polrelid = 'public.reconciliation_results'::regclass
    ) THEN
        CREATE POLICY admin_write_reconciliation_results ON public.reconciliation_results
            FOR ALL TO authenticated
            USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN')
            WITH CHECK (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');
    END IF;
END $$;
