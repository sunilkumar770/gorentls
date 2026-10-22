-- ==============================================================================
-- Migration: Vehicle Payments Engine Core (Phases 1-3)
-- Version: 20261021000000
-- Description:
--   1. Enables btree_gist extension for PostgreSQL GiST kernel exclusion locking.
--   2. Creates tax_rule_configs for effective-dated statutory tax rules.
--   3. Creates store_fy_tax_accumulators for cumulative turnover & TDS tracking.
--   4. Creates vehicle_bookings with GiST exclusion constraint no_overlapping_vehicle_bookings.
--   5. Creates double-entry ledger tables (ledger_accounts, ledger_journals, ledger_postings).
--   6. Implements deferred balance constraint trigger trg_enforce_balanced_ledger_journal.
--   7. Creates transactional_outbox for idempotent, resilient webhook processing.
--   8. Enables Row-Level Security (RLS) on all tables with scalar auth.uid() optimization.
-- ==============================================================================

BEGIN;

-- 1. Enable btree_gist for timestamp range exclusion constraints
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. Tax Rule Configurations (Effective-Dated)
CREATE TABLE IF NOT EXISTS public.tax_rule_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_version_id VARCHAR(50) NOT NULL UNIQUE,
    tds_base_mode VARCHAR(50) NOT NULL DEFAULT 'TAXABLE_EXCL_GST' 
        CHECK (tds_base_mode IN ('TAXABLE_EXCL_GST', 'GROSS_INCL_GST', 'TODO_CA')),
    tds_standard_rate_bps INTEGER NOT NULL DEFAULT 10,     -- 0.1% = 10 bps
    tds_no_pan_rate_bps INTEGER NOT NULL DEFAULT 500,      -- 5.0% = 500 bps
    individual_huf_threshold_paise BIGINT NOT NULL DEFAULT 50000000, -- ₹5,00,000 = 50,000,000 paise
    tcs_total_rate_bps INTEGER NOT NULL DEFAULT 50,        -- 0.5% = 50 bps (25 CGST + 25 SGST or 50 IGST)
    tcs_applies_to_unregistered BOOLEAN NOT NULL DEFAULT FALSE,
    allow_composition_service_stores BOOLEAN NOT NULL DEFAULT FALSE,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    effective_to TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default statutory config (Version 1.2)
INSERT INTO public.tax_rule_configs (
    rule_version_id,
    tds_base_mode,
    tds_standard_rate_bps,
    tds_no_pan_rate_bps,
    individual_huf_threshold_paise,
    tcs_total_rate_bps,
    tcs_applies_to_unregistered,
    allow_composition_service_stores,
    effective_from
) VALUES (
    'v1.2-statutory-2026',
    'TAXABLE_EXCL_GST',
    10,
    500,
    50000000,
    50,
    FALSE,
    FALSE,
    NOW()
) ON CONFLICT (rule_version_id) DO NOTHING;

-- 3. Fiscal Year Tax Accumulators per Store
CREATE TABLE IF NOT EXISTS public.store_fy_tax_accumulators (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL,
    financial_year VARCHAR(10) NOT NULL, -- e.g. '2026-27'
    cumulative_gross_paise_fy BIGINT NOT NULL DEFAULT 0 CHECK (cumulative_gross_paise_fy >= 0),
    net_tds_deducted_paise_fy BIGINT NOT NULL DEFAULT 0 CHECK (net_tds_deducted_paise_fy >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_store_fy UNIQUE (store_id, financial_year)
);

CREATE INDEX IF NOT EXISTS idx_store_fy_accumulators_lookup 
    ON public.store_fy_tax_accumulators(store_id, financial_year);

-- 4. Vehicle Bookings (Dedicated Table with GiST Exclusion Locking)
CREATE TABLE IF NOT EXISTS public.vehicle_bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT,
    renter_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
    store_id UUID NOT NULL,
    rental_period TSTZRANGE NOT NULL,
    booking_status VARCHAR(50) NOT NULL DEFAULT 'AWAITING_PAYMENT'
        CHECK (booking_status IN ('AWAITING_PAYMENT', 'CONFIRMED', 'HANDED_OVER', 'COMPLETED', 'CANCELLED', 'DISPUTED')),
    payment_order_id VARCHAR(100),
    route_transfer_id VARCHAR(100),
    route_on_hold BOOLEAN NOT NULL DEFAULT TRUE,
    gross_payment_paise BIGINT NOT NULL CHECK (gross_payment_paise > 0),
    base_rental_paise BIGINT NOT NULL CHECK (base_rental_paise > 0),
    total_rental_gst_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_rental_gst_paise >= 0),
    security_deposit_paise BIGINT NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
    income_tax_tds_paise BIGINT NOT NULL DEFAULT 0 CHECK (income_tax_tds_paise >= 0),
    total_gst_tcs_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_gst_tcs_paise >= 0),
    platform_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_paise >= 0),
    platform_fee_gst_paise BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_gst_paise >= 0),
    net_store_settlement_paise BIGINT NOT NULL CHECK (net_store_settlement_paise >= 0),
    tax_computation_snapshot JSONB NOT NULL,
    customer_document_type VARCHAR(50) NOT NULL 
        CHECK (customer_document_type IN ('GST_TAX_INVOICE_RULE_46', 'RENTAL_RECEIPT_NOT_A_GST_INVOICE')),
    customer_document_hash VARCHAR(64),
    handover_otp VARCHAR(10),
    handover_completed_at TIMESTAMPTZ,
    return_completed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    -- GiST Kernel Exclusion Constraint for Overlapping Vehicle Bookings
    CONSTRAINT no_overlapping_vehicle_bookings
    EXCLUDE USING gist (
        vehicle_id WITH =,
        rental_period WITH &&
    ) WHERE (booking_status IN ('AWAITING_PAYMENT', 'CONFIRMED', 'HANDED_OVER'))
);

CREATE INDEX IF NOT EXISTS idx_vehicle_bookings_vehicle_id ON public.vehicle_bookings(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_bookings_renter_id ON public.vehicle_bookings(renter_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_bookings_store_id ON public.vehicle_bookings(store_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_bookings_status ON public.vehicle_bookings(booking_status);
CREATE INDEX IF NOT EXISTS idx_vehicle_bookings_order_id ON public.vehicle_bookings(payment_order_id);

-- 5. Double-Entry Ledger System
CREATE TABLE IF NOT EXISTS public.ledger_accounts (
    code VARCHAR(50) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed Standard Chart of Accounts
INSERT INTO public.ledger_accounts (code, name, account_type, description) VALUES
    ('PA_ESCROW_CLEARING', 'Payment Aggregator Escrow Clearing', 'ASSET', 'Funds held in RBI-regulated PA escrow account'),
    ('UNEARNED_RENTAL_ESCROW', 'Unearned Rental Escrow Liability', 'LIABILITY', 'Customer advance rental held prior to delivery Ts'),
    ('REFUNDABLE_DEPOSIT_ESCROW_LIABILITY', 'Refundable Security Deposit Escrow', 'LIABILITY', 'Customer security deposit held in trust'),
    ('STORE_PAYABLE_NET', 'Store Net Settlement Payable', 'LIABILITY', 'Net payout released to store sub-merchant'),
    ('TDS_194O_PAYABLE_GOVT', 'Section 194-O Income-tax TDS Payable', 'LIABILITY', 'TDS withheld for deposit via Challan ITNS 281'),
    ('TCS_CGST_PAYABLE_GOVT', 'Section 52 CGST TCS Payable', 'LIABILITY', 'CGST TCS withheld for GSTR-8 deposit'),
    ('TCS_SGST_PAYABLE_GOVT', 'Section 52 SGST TCS Payable', 'LIABILITY', 'SGST TCS withheld for GSTR-8 deposit'),
    ('TCS_IGST_PAYABLE_GOVT', 'Section 52 IGST TCS Payable', 'LIABILITY', 'IGST TCS withheld for GSTR-8 deposit'),
    ('PLATFORM_FEE_REVENUE', 'Platform Service Fee Revenue', 'REVENUE', 'GoRentls platform fee (0 in Beta)'),
    ('PLATFORM_FEE_GST_PAYABLE', 'Platform Fee GST Output Tax', 'LIABILITY', 'GST on platform service fee (0 in Beta)'),
    ('DISPUTED_ESCROW_HOLD', 'Disputed Security Deposit Hold', 'LIABILITY', 'Security deposit held pending damage dispute review')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ledger_journals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.vehicle_bookings(id) ON DELETE CASCADE,
    journal_type VARCHAR(50) NOT NULL, -- e.g. 'BOOKING_CONFIRMATION', 'VEHICLE_HANDOVER', 'DEPOSIT_REFUND', 'CANCELLATION_REFUND'
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_journals_booking_id ON public.ledger_journals(booking_id);

CREATE TABLE IF NOT EXISTS public.ledger_postings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_id UUID NOT NULL REFERENCES public.ledger_journals(id) ON DELETE CASCADE,
    account_code VARCHAR(50) NOT NULL REFERENCES public.ledger_accounts(code),
    direction VARCHAR(10) NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_postings_journal_id ON public.ledger_postings(journal_id);
CREATE INDEX IF NOT EXISTS idx_ledger_postings_account_code ON public.ledger_postings(account_code);

-- 6. Deferred Balance Constraint Trigger Function
CREATE OR REPLACE FUNCTION public.enforce_balanced_ledger_journal()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SET search_path = ''
AS $$
DECLARE
    v_target_journal_id UUID;
    v_debits BIGINT;
    v_credits BIGINT;
BEGIN
    v_target_journal_id := COALESCE(NEW.journal_id, OLD.journal_id);

    SELECT
        COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_paise ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_paise ELSE 0 END), 0)
    INTO v_debits, v_credits
    FROM public.ledger_postings
    WHERE journal_id = v_target_journal_id;

    IF v_debits = 0 OR v_debits <> v_credits THEN
        RAISE EXCEPTION 'LEDGER_IMBALANCE: journal_id=% has debits=% paise vs credits=% paise',
            v_target_journal_id, v_debits, v_credits;
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_balanced_ledger_journal ON public.ledger_postings;
CREATE CONSTRAINT TRIGGER trg_enforce_balanced_ledger_journal
AFTER INSERT OR UPDATE OR DELETE ON public.ledger_postings
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.enforce_balanced_ledger_journal();

-- 7. Transactional Outbox for Resilient Asynchronous Processing
CREATE TABLE IF NOT EXISTS public.transactional_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type VARCHAR(100) NOT NULL,
    idempotency_key VARCHAR(100) NOT NULL UNIQUE,
    payload JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSED', 'FAILED', 'DEAD_LETTER')),
    retry_count INTEGER NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_transactional_outbox_processing 
    ON public.transactional_outbox(status, next_retry_at);

-- 8. Row-Level Security (RLS) Configuration
ALTER TABLE public.tax_rule_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_fy_tax_accumulators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactional_outbox ENABLE ROW LEVEL SECURITY;

-- Revoke anon access from all new tables
REVOKE ALL ON public.tax_rule_configs FROM anon;
REVOKE ALL ON public.store_fy_tax_accumulators FROM anon;
REVOKE ALL ON public.vehicle_bookings FROM anon;
REVOKE ALL ON public.ledger_accounts FROM anon;
REVOKE ALL ON public.ledger_journals FROM anon;
REVOKE ALL ON public.ledger_postings FROM anon;
REVOKE ALL ON public.transactional_outbox FROM anon;

-- Tax rule configs: read-only to authenticated users
DROP POLICY IF EXISTS "auth_read_tax_rule_configs" ON public.tax_rule_configs;
CREATE POLICY "auth_read_tax_rule_configs" ON public.tax_rule_configs
    FOR SELECT TO authenticated
    USING (TRUE);

-- Ledger accounts: read-only to authenticated users
DROP POLICY IF EXISTS "auth_read_ledger_accounts" ON public.ledger_accounts;
CREATE POLICY "auth_read_ledger_accounts" ON public.ledger_accounts
    FOR SELECT TO authenticated
    USING (TRUE);

-- Vehicle bookings: renters can view own bookings; stores can view their vehicle bookings
DROP POLICY IF EXISTS "renter_read_own_vehicle_bookings" ON public.vehicle_bookings;
CREATE POLICY "renter_read_own_vehicle_bookings" ON public.vehicle_bookings
    FOR SELECT TO authenticated
    USING (
        renter_id = (SELECT auth.uid()) OR
        store_id = (SELECT auth.uid())
    );

-- Store FY accumulators: stores can view own accumulator records
DROP POLICY IF EXISTS "store_read_own_fy_accumulators" ON public.store_fy_tax_accumulators;
CREATE POLICY "store_read_own_fy_accumulators" ON public.store_fy_tax_accumulators
    FOR SELECT TO authenticated
    USING (
        store_id = (SELECT auth.uid())
    );

-- Ledger journals and postings: readable only by associated booking renter or store
DROP POLICY IF EXISTS "auth_read_booking_ledger_journals" ON public.ledger_journals;
CREATE POLICY "auth_read_booking_ledger_journals" ON public.ledger_journals
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.vehicle_bookings vb
            WHERE vb.id = ledger_journals.booking_id
              AND (vb.renter_id = (SELECT auth.uid()) OR vb.store_id = (SELECT auth.uid()))
        )
    );

DROP POLICY IF EXISTS "auth_read_booking_ledger_postings" ON public.ledger_postings;
CREATE POLICY "auth_read_booking_ledger_postings" ON public.ledger_postings
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.ledger_journals lj
            JOIN public.vehicle_bookings vb ON vb.id = lj.booking_id
            WHERE lj.id = ledger_postings.journal_id
              AND (vb.renter_id = (SELECT auth.uid()) OR vb.store_id = (SELECT auth.uid()))
        )
    );

-- Transactional outbox: service_role only (no client access)
-- No authenticated policies granted -> fails closed to authenticated and anon.

COMMIT;
