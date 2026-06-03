-- =============================================================================
-- UP PATH: CREATE PAYMENT OPERATIONS SHELL TABLES
-- =============================================================================

-- 1. Compliance Layer
CREATE TABLE IF NOT EXISTS public.compliance_gates (
    id TEXT PRIMARY KEY DEFAULT 'GLOBAL_CONFIG',
    company_registered BOOLEAN NOT NULL DEFAULT FALSE,
    marketplace_settlement_provider_approved BOOLEAN NOT NULL DEFAULT FALSE,
    kyc_provider_connected BOOLEAN NOT NULL DEFAULT FALSE,
    legal_tripartite_agreement_signed BOOLEAN NOT NULL DEFAULT FALSE,
    gst_tds_pipeline_ready BOOLEAN NOT NULL DEFAULT FALSE,
    insurance_or_liability_policy_ready BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT check_single_row CHECK (id = 'GLOBAL_CONFIG')
);

CREATE TABLE IF NOT EXISTS public.gateway_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_name VARCHAR(100) NOT NULL,
    environment VARCHAR(50) NOT NULL, -- 'sandbox', 'production'
    is_approved BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    UNIQUE(provider_name, environment)
);

CREATE TABLE IF NOT EXISTS public.verification_levels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    level_name VARCHAR(50) UNIQUE NOT NULL, -- 'level_1', 'level_2', 'level_3'
    min_score INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.kyc_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    verification_status VARCHAR(50) NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'VERIFIED', 'FAILED'
    verification_reference VARCHAR(255), -- Reference to Setu/Hyperverge/Digilocker (NO Aadhaar numbers)
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.liability_acceptances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    booking_intent_id UUID NOT NULL,
    accepted_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    terms_version VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type VARCHAR(100) NOT NULL,
    actor_id UUID,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Feature Flags Layer
CREATE TABLE IF NOT EXISTS public.feature_flags (
    id TEXT PRIMARY KEY DEFAULT 'GLOBAL_FLAGS',
    payments_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    sandbox_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    settlements_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    deposits_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    kyc_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    disputes_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT check_single_row_flags CHECK (id = 'GLOBAL_FLAGS')
);

-- 3. Booking Intent Layer
CREATE TABLE IF NOT EXISTS public.booking_intents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    renter_id UUID NOT NULL,
    listing_id UUID NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    total_days INTEGER NOT NULL,
    rental_amount NUMERIC(12,2) NOT NULL,
    security_deposit NUMERIC(12,2) NOT NULL,
    total_amount NUMERIC(12,2) NOT NULL,
    advance_pct NUMERIC(4,2) NOT NULL DEFAULT 0.20, -- Configurable (0.20, 0.30, 0.50, 1.00)
    status VARCHAR(50) NOT NULL DEFAULT 'draft', 
    -- Status states: draft, intent_created, kyc_pending, payment_pending, sandbox_paid, sandbox_refund_pending, awaiting_release, payout_locked, production_enabled
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.booking_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_intent_id UUID NOT NULL REFERENCES public.booking_intents(id) ON DELETE CASCADE,
    from_state VARCHAR(50) NOT NULL,
    to_state VARCHAR(50) NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    actor_id UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.booking_audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_intent_id UUID NOT NULL,
    action VARCHAR(100) NOT NULL,
    details TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Financial Layer
CREATE TABLE IF NOT EXISTS public.payment_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_name VARCHAR(100) NOT NULL,
    external_transaction_id VARCHAR(255) NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.financial_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_intent_id UUID NOT NULL REFERENCES public.booking_intents(id) ON DELETE CASCADE,
    from_account VARCHAR(50) NOT NULL, 
    -- Generic accounts: CUSTOMER_HOLD, PLATFORM_HOLD, OWNER_SETTLEMENT, PLATFORM_REVENUE, TAX_RESERVE, DEPOSIT_HOLD
    to_account VARCHAR(50) NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    reference_id VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT check_amount_positive CHECK (amount > 0)
);

CREATE TABLE IF NOT EXISTS public.refund_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_intent_id UUID NOT NULL REFERENCES public.booking_intents(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING', -- PENDING, APPROVED, REJECTED
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.settlement_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_intent_id UUID NOT NULL REFERENCES public.booking_intents(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING', -- PENDING, INITIATED, SUCCESS, FAILED
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Seed Default Config Row
INSERT INTO public.compliance_gates (id, company_registered, marketplace_settlement_provider_approved, kyc_provider_connected, legal_tripartite_agreement_signed, gst_tds_pipeline_ready, insurance_or_liability_policy_ready)
VALUES ('GLOBAL_CONFIG', FALSE, FALSE, FALSE, FALSE, FALSE, FALSE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.feature_flags (id, payments_enabled, sandbox_enabled, settlements_enabled, deposits_enabled, kyc_enabled, disputes_enabled)
VALUES ('GLOBAL_FLAGS', FALSE, TRUE, FALSE, FALSE, FALSE, FALSE)
ON CONFLICT (id) DO NOTHING;

-- Enable RLS Policies
ALTER TABLE public.compliance_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gateway_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liability_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refund_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlement_requests ENABLE ROW LEVEL SECURITY;

-- Select policies for authenticated users
CREATE POLICY select_compliance_gates ON public.compliance_gates FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY select_feature_flags ON public.feature_flags FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY select_verification_levels ON public.verification_levels FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY select_kyc_verifications ON public.kyc_verifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY insert_kyc_verifications ON public.kyc_verifications FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

CREATE POLICY select_booking_intents ON public.booking_intents FOR SELECT TO authenticated USING (renter_id = auth.uid());
CREATE POLICY insert_booking_intents ON public.booking_intents FOR INSERT TO authenticated WITH CHECK (renter_id = auth.uid());
CREATE POLICY update_booking_intents ON public.booking_intents FOR UPDATE TO authenticated USING (renter_id = auth.uid());

-- Admin full access policies (Assume role based or service role client acts on behalf of other tables)
-- For simplicity, let public select on ledgers/events be gated or restrict to user involvement
CREATE POLICY select_ledger ON public.financial_ledger FOR SELECT TO authenticated 
USING (EXISTS (SELECT 1 FROM public.booking_intents WHERE public.booking_intents.id = booking_intent_id AND public.booking_intents.renter_id = auth.uid()));

-- =============================================================================
-- DOWN PATH: ROLLBACK MIGRATION
-- =============================================================================
/*
DROP TABLE IF EXISTS public.settlement_requests CASCADE;
DROP TABLE IF EXISTS public.refund_requests CASCADE;
DROP TABLE IF EXISTS public.financial_ledger CASCADE;
DROP TABLE IF EXISTS public.payment_events CASCADE;
DROP TABLE IF EXISTS public.booking_audit_log CASCADE;
DROP TABLE IF EXISTS public.booking_events CASCADE;
DROP TABLE IF EXISTS public.booking_intents CASCADE;
DROP TABLE IF EXISTS public.feature_flags CASCADE;
DROP TABLE IF EXISTS public.audit_events CASCADE;
DROP TABLE IF EXISTS public.liability_acceptances CASCADE;
DROP TABLE IF EXISTS public.kyc_verifications CASCADE;
DROP TABLE IF EXISTS public.verification_levels CASCADE;
DROP TABLE IF EXISTS public.gateway_approvals CASCADE;
DROP TABLE IF EXISTS public.compliance_gates CASCADE;
*/

-- =============================================================================
-- VERIFICATION PATH
-- =============================================================================
-- SELECT COUNT(*) FROM public.compliance_gates; -- Expected: 1
-- SELECT COUNT(*) FROM public.feature_flags; -- Expected: 1
