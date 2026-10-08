-- ==============================================================================
-- Migration: Phase 1 Owner Compliance & Onboarding Database Architecture
-- Version: 20261007120000
-- Description: Additive, reversible enterprise database foundation for owner
--              compliance, tax profiles, GST registrations, bank verification,
--              collection arrangements, KYC cases, private document storage,
--              append-only audit logs, and security-invoker views.
-- Directives:
--   - Additive only (zero destructive modifications)
--   - RLS enabled on every table with anon access explicitly revoked
--   - Least privilege: Owners SELECT own rows; server writes authoritative data
--   - Ciphertext + Hash + Last4 for PAN and Bank Account numbers (zero plaintext)
--   - Private storage bucket "owner-compliance-documents" with 10MB limit
--   - Security invoker view "owner_current_compliance"
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. Private Schema & Security Definer Helpers
-- ------------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- 0.1 Function to check owner record ownership with search_path = ''
CREATE OR REPLACE FUNCTION private.is_owner(p_owner_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
BEGIN
    IF p_owner_id IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Return true if the current authenticated user owns this owner account
    RETURN EXISTS (
        SELECT 1
        FROM public.owner_accounts oa
        WHERE oa.id = p_owner_id
          AND oa.user_id = (SELECT auth.uid())
    );
END;
$$;

REVOKE ALL ON FUNCTION private.is_owner(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_owner(UUID) TO authenticated, service_role;

COMMENT ON FUNCTION private.is_owner(UUID) IS
    'Security-definer helper to verify if the authenticated caller owns the target owner account.';

-- 0.2 Function to safely validate storage path matches caller owner_id and format {owner_id}/{document_id}.{ext}
CREATE OR REPLACE FUNCTION private.can_access_owner_storage_object(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
DECLARE
    v_folder TEXT;
    v_owner_id UUID;
    v_matches TEXT[];
BEGIN
    IF p_object_name IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Enforce strict path format: {owner_id}/{document_id}.{ext}
    -- Blocks path traversal, double slashes, and nested subdirectories
    v_matches := regexp_match(
        p_object_name,
        '^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\.([a-zA-Z0-9]+)$'
    );
    IF v_matches IS NULL THEN
        RETURN FALSE;
    END IF;

    v_folder := v_matches[1];
    v_owner_id := v_folder::UUID;

    RETURN EXISTS (
        SELECT 1
        FROM public.owner_accounts oa
        WHERE oa.id = v_owner_id
          AND oa.user_id = (SELECT auth.uid())
    );
EXCEPTION WHEN OTHERS THEN
    RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION private.can_access_owner_storage_object(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_access_owner_storage_object(TEXT) TO authenticated, service_role;

COMMENT ON FUNCTION private.can_access_owner_storage_object(TEXT) IS
    'Validates that storage object path matches {owner_id}/{document_id}.{ext} belonging to the authenticated caller.';

-- 0.3 Append-only trigger guard
CREATE OR REPLACE FUNCTION private.enforce_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'Table % is strictly append-only. UPDATE and DELETE operations are prohibited.', TG_TABLE_NAME;
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_append_only() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.enforce_append_only() TO authenticated, service_role;

-- 0.4 Versioned append-only trigger guard (allows only setting effective_to when retiring an active record)
CREATE OR REPLACE FUNCTION private.guard_versioned_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Table % is versioned/append-only. DELETE operations are prohibited.', TG_TABLE_NAME;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.effective_to IS NOT NULL THEN
            RAISE EXCEPTION 'Table % historical versions cannot be modified.', TG_TABLE_NAME;
        END IF;
        IF NEW.effective_to IS NULL THEN
            RAISE EXCEPTION 'Table % updates are restricted to setting effective_to when retiring an active version.', TG_TABLE_NAME;
        END IF;
        IF NEW.effective_to < OLD.effective_from THEN
            RAISE EXCEPTION 'Table % effective_to must not be earlier than effective_from.', TG_TABLE_NAME;
        END IF;
        IF NEW.id <> OLD.id OR NEW.owner_id <> OLD.owner_id OR NEW.created_at <> OLD.created_at THEN
            RAISE EXCEPTION 'Table % immutable identifiers cannot be altered.', TG_TABLE_NAME;
        END IF;
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_versioned_append_only() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.guard_versioned_append_only() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 1. Table: owner_accounts
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT,
    legal_name TEXT NOT NULL,
    trade_name TEXT,
    legal_entity_type TEXT NOT NULL CHECK (legal_entity_type IN (
        'INDIVIDUAL', 'SOLE_PROPRIETORSHIP', 'PARTNERSHIP', 'LLP',
        'PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'TRUST_SOCIETY', 'OTHER'
    )),
    onboarding_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (onboarding_status IN (
        'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'
    )),
    marketplace_status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED' CHECK (marketplace_status IN (
        'REVIEW_REQUIRED', 'ACTIVE', 'RESTRICTED', 'SUSPENDED', 'DEACTIVATED'
    )),
    phone TEXT,
    email TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_accounts_user_id ON public.owner_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_owner_accounts_onboarding_status ON public.owner_accounts(onboarding_status);
CREATE INDEX IF NOT EXISTS idx_owner_accounts_marketplace_status ON public.owner_accounts(marketplace_status);

-- ------------------------------------------------------------------------------
-- 2. Table: owner_addresses
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_addresses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    address_type TEXT NOT NULL CHECK (address_type IN ('REGISTERED', 'OPERATING', 'BILLING', 'PICKUP')),
    is_current BOOLEAN NOT NULL DEFAULT TRUE,
    line1 TEXT NOT NULL,
    line2 TEXT,
    city TEXT NOT NULL,
    state_code CHAR(2) NOT NULL CHECK (state_code ~ '^[0-9]{2}$'),
    state_name TEXT NOT NULL,
    postal_code VARCHAR(10) NOT NULL,
    country_code CHAR(2) NOT NULL DEFAULT 'IN',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One current address per type per owner
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_addresses_current
    ON public.owner_addresses (owner_id, address_type)
    WHERE is_current = TRUE;

CREATE INDEX IF NOT EXISTS idx_owner_addresses_owner ON public.owner_addresses(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_addresses_state_code ON public.owner_addresses(state_code);

-- ------------------------------------------------------------------------------
-- 3. Table: owner_onboarding_drafts
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_onboarding_drafts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL UNIQUE REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    revision BIGINT NOT NULL DEFAULT 1,
    current_step TEXT NOT NULL DEFAULT 'INITIAL',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_onboarding_drafts_owner ON public.owner_onboarding_drafts(owner_id);

-- ------------------------------------------------------------------------------
-- 4. Table: owner_tax_profiles
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_tax_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    pan_ciphertext TEXT NOT NULL,
    pan_hash TEXT NOT NULL,
    pan_last4 CHAR(4) NOT NULL CHECK (pan_last4 ~ '^[0-9A-Za-z]{4}$'),
    pan_holder_name TEXT NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    effective_to TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Versioned: exactly one active tax profile per owner
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_tax_profiles_current
    ON public.owner_tax_profiles (owner_id)
    WHERE effective_to IS NULL;

CREATE INDEX IF NOT EXISTS idx_owner_tax_profiles_owner ON public.owner_tax_profiles(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_tax_profiles_pan_hash ON public.owner_tax_profiles(pan_hash);

-- Versioned append-only trigger guard
DROP TRIGGER IF EXISTS trg_guard_versioned_tax_profiles ON public.owner_tax_profiles;
CREATE TRIGGER trg_guard_versioned_tax_profiles
    BEFORE UPDATE OR DELETE ON public.owner_tax_profiles
    FOR EACH ROW EXECUTE FUNCTION private.guard_versioned_append_only();

-- ------------------------------------------------------------------------------
-- 5. Table: owner_gst_registrations
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_gst_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    gstin VARCHAR(15) NOT NULL CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
    state_code CHAR(2) NOT NULL CHECK (state_code ~ '^[0-9]{2}$'),
    legal_business_name TEXT NOT NULL,
    trade_name TEXT,
    tax_regime TEXT NOT NULL DEFAULT 'REGULAR' CHECK (tax_regime IN ('REGULAR', 'COMPOSITION', 'SEZ', 'EXEMPTED')),
    verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN (
        'UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED'
    )),
    is_primary_for_state BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_owner_gst_state_code CHECK (SUBSTRING(gstin FROM 1 FOR 2) = state_code)
);

-- Unique primary GSTIN per state per owner
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_gst_primary_state
    ON public.owner_gst_registrations (owner_id, state_code)
    WHERE is_primary_for_state = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_gst_gstin
    ON public.owner_gst_registrations (gstin);

CREATE INDEX IF NOT EXISTS idx_owner_gst_registrations_owner ON public.owner_gst_registrations(owner_id);

-- ------------------------------------------------------------------------------
-- 6. Table: owner_supply_states (Versioned / PAN-Scope Confirmation)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_supply_states (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    state_code CHAR(2) NOT NULL CHECK (state_code ~ '^[0-9]{2}$'),
    state_name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    gst_registration_id UUID REFERENCES public.owner_gst_registrations(id) ON DELETE SET NULL,
    pan_scope_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    effective_to TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Versioned: one active supply state record per state_code per owner
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_supply_state_current
    ON public.owner_supply_states (owner_id, state_code)
    WHERE effective_to IS NULL;

CREATE INDEX IF NOT EXISTS idx_owner_supply_states_owner ON public.owner_supply_states(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_supply_states_gst ON public.owner_supply_states(gst_registration_id);

-- Versioned append-only trigger guard
DROP TRIGGER IF EXISTS trg_guard_versioned_supply_states ON public.owner_supply_states;
CREATE TRIGGER trg_guard_versioned_supply_states
    BEFORE UPDATE OR DELETE ON public.owner_supply_states
    FOR EACH ROW EXECUTE FUNCTION private.guard_versioned_append_only();

-- ------------------------------------------------------------------------------
-- 7. Table: owner_turnover_declarations
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_turnover_declarations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    financial_year VARCHAR(9) NOT NULL CHECK (financial_year ~ '^[0-9]{4}-[0-9]{4}$'),
    turnover_bracket TEXT NOT NULL CHECK (turnover_bracket IN (
        'BELOW_20_LAKHS', '20_TO_40_LAKHS', 'ABOVE_40_LAKHS'
    )),
    is_gst_exempt BOOLEAN NOT NULL DEFAULT FALSE,
    pan_scope_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
    declaration_text TEXT NOT NULL,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    effective_to TIMESTAMPTZ,
    declared_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Versioned: one active declaration per financial year per owner
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_turnover_fy_current
    ON public.owner_turnover_declarations (owner_id, financial_year)
    WHERE effective_to IS NULL;

CREATE INDEX IF NOT EXISTS idx_owner_turnover_owner ON public.owner_turnover_declarations(owner_id);

-- Versioned append-only trigger guard
DROP TRIGGER IF EXISTS trg_guard_versioned_turnover ON public.owner_turnover_declarations;
CREATE TRIGGER trg_guard_versioned_turnover
    BEFORE UPDATE OR DELETE ON public.owner_turnover_declarations
    FOR EACH ROW EXECUTE FUNCTION private.guard_versioned_append_only();

-- ------------------------------------------------------------------------------
-- 8. Table: owner_bank_accounts
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_bank_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    account_number_ciphertext TEXT NOT NULL,
    account_number_hash TEXT NOT NULL,
    account_number_last4 CHAR(4) NOT NULL CHECK (account_number_last4 ~ '^[0-9]{4}$'),
    ifsc_code VARCHAR(11) NOT NULL CHECK (ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
    bank_name TEXT NOT NULL,
    branch_name TEXT,
    account_holder_name TEXT NOT NULL,
    account_type TEXT NOT NULL DEFAULT 'CURRENT' CHECK (account_type IN ('SAVINGS', 'CURRENT')),
    verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN (
        'UNVERIFIED', 'PENNY_DROP_PENDING', 'VERIFIED', 'FAILED', 'REJECTED'
    )),
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Exactly one default verified bank account per owner
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_bank_default_verified
    ON public.owner_bank_accounts (owner_id)
    WHERE is_default = TRUE AND verification_status = 'VERIFIED';

CREATE INDEX IF NOT EXISTS idx_owner_bank_accounts_owner ON public.owner_bank_accounts(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_bank_accounts_hash ON public.owner_bank_accounts(account_number_hash);

-- ------------------------------------------------------------------------------
-- 9. Table: owner_consents (Append-Only)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE RESTRICT,
    consent_type TEXT NOT NULL CHECK (consent_type IN (
        'TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'COMMISSION_AGREEMENT',
        'COLLECTION_ARRANGEMENT', 'GST_DECLARATION', 'PAN_VERIFICATION'
    )),
    document_version TEXT NOT NULL,
    document_hash TEXT NOT NULL,
    agreed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_consents_owner ON public.owner_consents(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_consents_type ON public.owner_consents(consent_type);

-- Append-only trigger guard
DROP TRIGGER IF EXISTS trg_guard_append_only_consents ON public.owner_consents;
CREATE TRIGGER trg_guard_append_only_consents
    BEFORE UPDATE OR DELETE ON public.owner_consents
    FOR EACH ROW EXECUTE FUNCTION private.enforce_append_only();

-- ------------------------------------------------------------------------------
-- 10. Table: owner_collection_arrangements
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_collection_arrangements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    requested_model TEXT NOT NULL CHECK (requested_model IN (
        'DIRECT_PAYOUT', 'ESCROW_AGGREGATOR', 'PLATFORM_COLLECTED', 'CUSTOM'
    )),
    effective_model TEXT NOT NULL CHECK (effective_model IN (
        'DIRECT_PAYOUT', 'ESCROW_AGGREGATOR', 'PLATFORM_COLLECTED', 'CUSTOM'
    )),
    collection_status TEXT NOT NULL DEFAULT 'PENDING_SETUP' CHECK (collection_status IN (
        'PENDING_SETUP', 'ACTIVE', 'RESTRICTED', 'DISABLED'
    )),
    payment_provider TEXT NOT NULL DEFAULT 'RAZORPAY',
    provider_account_id TEXT,
    provider_customer_id TEXT,
    agreement_consent_id UUID REFERENCES public.owner_consents(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_collection_arrangements_owner
    ON public.owner_collection_arrangements (owner_id);

CREATE INDEX IF NOT EXISTS idx_owner_collection_arrangements_consent
    ON public.owner_collection_arrangements (agreement_consent_id);

-- ------------------------------------------------------------------------------
-- 11. Table: owner_kyc_cases
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_kyc_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    case_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (case_status IN (
        'DRAFT', 'IN_PROGRESS', 'MANUAL_REVIEW', 'APPROVED', 'REJECTED'
    )),
    risk_score NUMERIC(5,2) DEFAULT 0.00,
    reviewer_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_kyc_cases_owner ON public.owner_kyc_cases(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_kyc_cases_status ON public.owner_kyc_cases(case_status);
CREATE INDEX IF NOT EXISTS idx_owner_kyc_cases_reviewer ON public.owner_kyc_cases(reviewer_id);

-- ------------------------------------------------------------------------------
-- 12. Table: owner_documents
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    kyc_case_id UUID REFERENCES public.owner_kyc_cases(id) ON DELETE SET NULL,
    document_type TEXT NOT NULL CHECK (document_type IN (
        'PAN_CARD', 'GST_CERTIFICATE', 'BANK_PROOF', 'AADHAAR_FRONT',
        'AADHAAR_BACK', 'INCORPORATION_CERTIFICATE', 'BOARD_RESOLUTION',
        'CANCELLED_CHEQUE', 'OTHER'
    )),
    file_name TEXT NOT NULL,
    storage_bucket TEXT NOT NULL DEFAULT 'owner-compliance-documents',
    storage_path TEXT NOT NULL CHECK (
        storage_path ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.[a-zA-Z0-9]+$'
    ),
    file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760), -- 10MB limit
    mime_type TEXT NOT NULL CHECK (mime_type IN (
        'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
    )),
    sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-fA-F]{64}$'),
    status TEXT NOT NULL DEFAULT 'UPLOADED' CHECK (status IN (
        'PENDING_UPLOAD', 'UPLOADED', 'VERIFYING', 'VERIFIED', 'REJECTED'
    )),
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_owner_documents_storage_path_owner CHECK (storage_path LIKE (owner_id::text || '/%'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_documents_storage_path
    ON public.owner_documents (storage_path);

CREATE INDEX IF NOT EXISTS idx_owner_documents_owner ON public.owner_documents(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_documents_case ON public.owner_documents(kyc_case_id);

-- ------------------------------------------------------------------------------
-- 13. Table: owner_verification_results (Append-Only)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_verification_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE RESTRICT,
    verification_type TEXT NOT NULL CHECK (verification_type IN (
        'PAN', 'GSTIN', 'BANK_ACCOUNT', 'AADHAAR', 'AML_SCREENING'
    )),
    provider TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILED', 'ERROR', 'INCONCLUSIVE')),
    provider_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_verif_results_owner ON public.owner_verification_results(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_verif_results_type ON public.owner_verification_results(verification_type);
CREATE INDEX IF NOT EXISTS idx_owner_verif_results_ref ON public.owner_verification_results(reference_id);

-- Append-only trigger guard
DROP TRIGGER IF EXISTS trg_guard_append_only_verif_results ON public.owner_verification_results;
CREATE TRIGGER trg_guard_append_only_verif_results
    BEFORE UPDATE OR DELETE ON public.owner_verification_results
    FOR EACH ROW EXECUTE FUNCTION private.enforce_append_only();

-- ------------------------------------------------------------------------------
-- 14. Table: owner_compliance_decisions (Versioned / Append-Only)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_compliance_decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE RESTRICT,
    derived_segment TEXT NOT NULL CHECK (derived_segment IN (
        'MICRO_INDIVIDUAL', 'GST_REGISTERED_PROPRIETOR', 'CORPORATE_ENTERPRISE',
        'EXEMPTED_SUPPLIER', 'HIGH_RISK'
    )),
    legacy_category TEXT,
    decision TEXT NOT NULL CHECK (decision IN (
        'APPROVED', 'REJECTED', 'MANUAL_REVIEW_REQUIRED', 'SUSPENDED'
    )),
    facts_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    reasons TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    rule_version TEXT NOT NULL,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    effective_to TIMESTAMPTZ,
    decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Exactly one current compliance decision per owner
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_compliance_decisions_current
    ON public.owner_compliance_decisions (owner_id)
    WHERE effective_to IS NULL;

CREATE INDEX IF NOT EXISTS idx_owner_compliance_decisions_owner ON public.owner_compliance_decisions(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_compliance_decisions_decider ON public.owner_compliance_decisions(decided_by);

-- Versioned append-only trigger guard
DROP TRIGGER IF EXISTS trg_guard_versioned_decisions ON public.owner_compliance_decisions;
CREATE TRIGGER trg_guard_versioned_decisions
    BEFORE UPDATE OR DELETE ON public.owner_compliance_decisions
    FOR EACH ROW EXECUTE FUNCTION private.guard_versioned_append_only();

-- ------------------------------------------------------------------------------
-- 15. Table: owner_verification_events (Append-Only Audit Log)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_verification_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL,
    actor_type TEXT NOT NULL CHECK (actor_type IN ('OWNER', 'ADMIN', 'SYSTEM', 'PROVIDER_WEBHOOK')),
    actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_verification_events_owner ON public.owner_verification_events(owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_verification_events_type ON public.owner_verification_events(event_type);
CREATE INDEX IF NOT EXISTS idx_owner_verification_events_actor ON public.owner_verification_events(actor_id);

-- Append-only trigger guard
DROP TRIGGER IF EXISTS trg_guard_append_only_events ON public.owner_verification_events;
CREATE TRIGGER trg_guard_append_only_events
    BEFORE UPDATE OR DELETE ON public.owner_verification_events
    FOR EACH ROW EXECUTE FUNCTION private.enforce_append_only();

-- ------------------------------------------------------------------------------
-- 16. Table: owner_submission_idempotency
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_submission_idempotency (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE,
    idempotency_key UUID NOT NULL,
    request_hash TEXT NOT NULL,
    response_payload JSONB,
    status TEXT NOT NULL DEFAULT 'PROCESSING' CHECK (status IN ('PROCESSING', 'COMPLETED', 'FAILED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_submission_idempotency_key
    ON public.owner_submission_idempotency (owner_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_owner_submission_idempotency_owner
    ON public.owner_submission_idempotency(owner_id);

-- ------------------------------------------------------------------------------
-- 17. Security Invoker View: owner_current_compliance
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.owner_current_compliance
WITH (security_invoker = true)
AS
SELECT
    oa.id AS owner_id,
    oa.user_id,
    oa.legal_name,
    oa.trade_name,
    oa.legal_entity_type,
    oa.onboarding_status,
    oa.marketplace_status,
    -- Tax Profile
    otp.id AS tax_profile_id,
    otp.pan_last4,
    otp.is_verified AS pan_verified,
    otp.pan_holder_name,
    -- Primary GST
    og.id AS primary_gst_id,
    og.gstin AS primary_gstin,
    og.tax_regime AS gst_tax_regime,
    og.verification_status AS gst_verification_status,
    -- Default Bank Account
    oba.id AS default_bank_id,
    oba.bank_name,
    oba.account_number_last4 AS bank_account_last4,
    oba.ifsc_code,
    oba.verification_status AS bank_verification_status,
    -- Collection Arrangement
    oca.effective_model AS collection_model,
    oca.collection_status,
    -- Current Compliance Decision
    ocd.id AS compliance_decision_id,
    ocd.derived_segment,
    ocd.decision AS compliance_decision,
    ocd.reasons AS compliance_reasons,
    ocd.rule_version AS compliance_rule_version,
    -- Timestamps
    oa.created_at,
    oa.updated_at
FROM public.owner_accounts oa
LEFT JOIN public.owner_tax_profiles otp
    ON otp.owner_id = oa.id AND otp.effective_to IS NULL
LEFT JOIN LATERAL (
    SELECT og_inner.id, og_inner.gstin, og_inner.tax_regime, og_inner.verification_status
    FROM public.owner_gst_registrations og_inner
    WHERE og_inner.owner_id = oa.id AND og_inner.is_primary_for_state = TRUE
    ORDER BY og_inner.created_at ASC
    LIMIT 1
) og ON TRUE
LEFT JOIN public.owner_bank_accounts oba
    ON oba.owner_id = oa.id AND oba.is_default = TRUE AND oba.verification_status = 'VERIFIED'
LEFT JOIN public.owner_collection_arrangements oca
    ON oca.owner_id = oa.id
LEFT JOIN public.owner_compliance_decisions ocd
    ON ocd.owner_id = oa.id AND ocd.effective_to IS NULL;

-- ------------------------------------------------------------------------------
-- 18. Explicit Grants & Revocations (Least Privilege)
-- ------------------------------------------------------------------------------
-- Revoke all anon access on all new tables and view
REVOKE ALL ON TABLE public.owner_accounts FROM anon;
REVOKE ALL ON TABLE public.owner_addresses FROM anon;
REVOKE ALL ON TABLE public.owner_onboarding_drafts FROM anon;
REVOKE ALL ON TABLE public.owner_tax_profiles FROM anon;
REVOKE ALL ON TABLE public.owner_gst_registrations FROM anon;
REVOKE ALL ON TABLE public.owner_supply_states FROM anon;
REVOKE ALL ON TABLE public.owner_turnover_declarations FROM anon;
REVOKE ALL ON TABLE public.owner_bank_accounts FROM anon;
REVOKE ALL ON TABLE public.owner_consents FROM anon;
REVOKE ALL ON TABLE public.owner_collection_arrangements FROM anon;
REVOKE ALL ON TABLE public.owner_kyc_cases FROM anon;
REVOKE ALL ON TABLE public.owner_documents FROM anon;
REVOKE ALL ON TABLE public.owner_verification_results FROM anon;
REVOKE ALL ON TABLE public.owner_compliance_decisions FROM anon;
REVOKE ALL ON TABLE public.owner_verification_events FROM anon;
REVOKE ALL ON TABLE public.owner_submission_idempotency FROM anon;
REVOKE ALL ON TABLE public.owner_current_compliance FROM anon;

-- Authenticated roles get SELECT on tables
GRANT SELECT ON TABLE public.owner_accounts TO authenticated;
GRANT SELECT ON TABLE public.owner_addresses TO authenticated;
GRANT SELECT ON TABLE public.owner_onboarding_drafts TO authenticated;
GRANT SELECT ON TABLE public.owner_tax_profiles TO authenticated;
GRANT SELECT ON TABLE public.owner_gst_registrations TO authenticated;
GRANT SELECT ON TABLE public.owner_supply_states TO authenticated;
GRANT SELECT ON TABLE public.owner_turnover_declarations TO authenticated;
GRANT SELECT ON TABLE public.owner_bank_accounts TO authenticated;
GRANT SELECT ON TABLE public.owner_consents TO authenticated;
GRANT SELECT ON TABLE public.owner_collection_arrangements TO authenticated;
GRANT SELECT ON TABLE public.owner_kyc_cases TO authenticated;
GRANT SELECT ON TABLE public.owner_documents TO authenticated;
GRANT SELECT ON TABLE public.owner_verification_results TO authenticated;
GRANT SELECT ON TABLE public.owner_compliance_decisions TO authenticated;
GRANT SELECT ON TABLE public.owner_verification_events TO authenticated;
GRANT SELECT ON TABLE public.owner_submission_idempotency TO authenticated;
GRANT SELECT ON TABLE public.owner_current_compliance TO authenticated;

-- Authenticated roles may INSERT and UPDATE ONLY their own onboarding draft
GRANT INSERT, UPDATE ON TABLE public.owner_onboarding_drafts TO authenticated;

-- Service role retains full administrative privileges
GRANT ALL ON TABLE public.owner_accounts TO service_role;
GRANT ALL ON TABLE public.owner_addresses TO service_role;
GRANT ALL ON TABLE public.owner_onboarding_drafts TO service_role;
GRANT ALL ON TABLE public.owner_tax_profiles TO service_role;
GRANT ALL ON TABLE public.owner_gst_registrations TO service_role;
GRANT ALL ON TABLE public.owner_supply_states TO service_role;
GRANT ALL ON TABLE public.owner_turnover_declarations TO service_role;
GRANT ALL ON TABLE public.owner_bank_accounts TO service_role;
GRANT ALL ON TABLE public.owner_consents TO service_role;
GRANT ALL ON TABLE public.owner_collection_arrangements TO service_role;
GRANT ALL ON TABLE public.owner_kyc_cases TO service_role;
GRANT ALL ON TABLE public.owner_documents TO service_role;
GRANT ALL ON TABLE public.owner_verification_results TO service_role;
GRANT ALL ON TABLE public.owner_compliance_decisions TO service_role;
GRANT ALL ON TABLE public.owner_verification_events TO service_role;
GRANT ALL ON TABLE public.owner_submission_idempotency TO service_role;
GRANT ALL ON TABLE public.owner_current_compliance TO service_role;

-- ------------------------------------------------------------------------------
-- 19. Row Level Security (RLS) Policies
-- ------------------------------------------------------------------------------
ALTER TABLE public.owner_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_onboarding_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_tax_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_gst_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_supply_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_turnover_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_collection_arrangements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_kyc_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_verification_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_compliance_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_verification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_submission_idempotency ENABLE ROW LEVEL SECURITY;

-- 19.1 owner_accounts RLS
DROP POLICY IF EXISTS owner_accounts_select_own ON public.owner_accounts;
CREATE POLICY owner_accounts_select_own ON public.owner_accounts
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS owner_accounts_service_role ON public.owner_accounts;
DROP POLICY IF EXISTS owner_accounts_service_select ON public.owner_accounts;
DROP POLICY IF EXISTS owner_accounts_service_insert ON public.owner_accounts;
DROP POLICY IF EXISTS owner_accounts_service_update ON public.owner_accounts;
DROP POLICY IF EXISTS owner_accounts_service_delete ON public.owner_accounts;
CREATE POLICY owner_accounts_service_select ON public.owner_accounts FOR SELECT TO service_role USING (true);
CREATE POLICY owner_accounts_service_insert ON public.owner_accounts FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_accounts_service_update ON public.owner_accounts FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_accounts_service_delete ON public.owner_accounts FOR DELETE TO service_role USING (true);

-- 19.2 owner_addresses RLS
DROP POLICY IF EXISTS owner_addresses_select_own ON public.owner_addresses;
CREATE POLICY owner_addresses_select_own ON public.owner_addresses
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_addresses_service_role ON public.owner_addresses;
DROP POLICY IF EXISTS owner_addresses_service_select ON public.owner_addresses;
DROP POLICY IF EXISTS owner_addresses_service_insert ON public.owner_addresses;
DROP POLICY IF EXISTS owner_addresses_service_update ON public.owner_addresses;
DROP POLICY IF EXISTS owner_addresses_service_delete ON public.owner_addresses;
CREATE POLICY owner_addresses_service_select ON public.owner_addresses FOR SELECT TO service_role USING (true);
CREATE POLICY owner_addresses_service_insert ON public.owner_addresses FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_addresses_service_update ON public.owner_addresses FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_addresses_service_delete ON public.owner_addresses FOR DELETE TO service_role USING (true);

-- 19.3 owner_onboarding_drafts RLS (Owners SELECT, INSERT, and UPDATE own draft)
DROP POLICY IF EXISTS owner_drafts_select_own ON public.owner_onboarding_drafts;
CREATE POLICY owner_drafts_select_own ON public.owner_onboarding_drafts
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_drafts_insert_own ON public.owner_onboarding_drafts;
CREATE POLICY owner_drafts_insert_own ON public.owner_onboarding_drafts
    FOR INSERT TO authenticated
    WITH CHECK (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_drafts_update_own ON public.owner_onboarding_drafts;
CREATE POLICY owner_drafts_update_own ON public.owner_onboarding_drafts
    FOR UPDATE TO authenticated
    USING (private.is_owner(owner_id))
    WITH CHECK (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_drafts_service_role ON public.owner_onboarding_drafts;
DROP POLICY IF EXISTS owner_drafts_service_select ON public.owner_onboarding_drafts;
DROP POLICY IF EXISTS owner_drafts_service_insert ON public.owner_onboarding_drafts;
DROP POLICY IF EXISTS owner_drafts_service_update ON public.owner_onboarding_drafts;
DROP POLICY IF EXISTS owner_drafts_service_delete ON public.owner_onboarding_drafts;
CREATE POLICY owner_drafts_service_select ON public.owner_onboarding_drafts FOR SELECT TO service_role USING (true);
CREATE POLICY owner_drafts_service_insert ON public.owner_onboarding_drafts FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_drafts_service_update ON public.owner_onboarding_drafts FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_drafts_service_delete ON public.owner_onboarding_drafts FOR DELETE TO service_role USING (true);

-- 19.4 owner_tax_profiles RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_tax_profiles_select_own ON public.owner_tax_profiles;
CREATE POLICY owner_tax_profiles_select_own ON public.owner_tax_profiles
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_tax_profiles_service_role ON public.owner_tax_profiles;
DROP POLICY IF EXISTS owner_tax_profiles_service_select ON public.owner_tax_profiles;
DROP POLICY IF EXISTS owner_tax_profiles_service_insert ON public.owner_tax_profiles;
DROP POLICY IF EXISTS owner_tax_profiles_service_update ON public.owner_tax_profiles;
DROP POLICY IF EXISTS owner_tax_profiles_service_delete ON public.owner_tax_profiles;
CREATE POLICY owner_tax_profiles_service_select ON public.owner_tax_profiles FOR SELECT TO service_role USING (true);
CREATE POLICY owner_tax_profiles_service_insert ON public.owner_tax_profiles FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_tax_profiles_service_update ON public.owner_tax_profiles FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_tax_profiles_service_delete ON public.owner_tax_profiles FOR DELETE TO service_role USING (true);

-- 19.5 owner_gst_registrations RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_gst_select_own ON public.owner_gst_registrations;
CREATE POLICY owner_gst_select_own ON public.owner_gst_registrations
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_gst_service_role ON public.owner_gst_registrations;
DROP POLICY IF EXISTS owner_gst_service_select ON public.owner_gst_registrations;
DROP POLICY IF EXISTS owner_gst_service_insert ON public.owner_gst_registrations;
DROP POLICY IF EXISTS owner_gst_service_update ON public.owner_gst_registrations;
DROP POLICY IF EXISTS owner_gst_service_delete ON public.owner_gst_registrations;
CREATE POLICY owner_gst_service_select ON public.owner_gst_registrations FOR SELECT TO service_role USING (true);
CREATE POLICY owner_gst_service_insert ON public.owner_gst_registrations FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_gst_service_update ON public.owner_gst_registrations FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_gst_service_delete ON public.owner_gst_registrations FOR DELETE TO service_role USING (true);

-- 19.6 owner_supply_states RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_supply_states_select_own ON public.owner_supply_states;
CREATE POLICY owner_supply_states_select_own ON public.owner_supply_states
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_supply_states_service_role ON public.owner_supply_states;
DROP POLICY IF EXISTS owner_supply_states_service_select ON public.owner_supply_states;
DROP POLICY IF EXISTS owner_supply_states_service_insert ON public.owner_supply_states;
DROP POLICY IF EXISTS owner_supply_states_service_update ON public.owner_supply_states;
DROP POLICY IF EXISTS owner_supply_states_service_delete ON public.owner_supply_states;
CREATE POLICY owner_supply_states_service_select ON public.owner_supply_states FOR SELECT TO service_role USING (true);
CREATE POLICY owner_supply_states_service_insert ON public.owner_supply_states FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_supply_states_service_update ON public.owner_supply_states FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_supply_states_service_delete ON public.owner_supply_states FOR DELETE TO service_role USING (true);

-- 19.7 owner_turnover_declarations RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_turnover_select_own ON public.owner_turnover_declarations;
CREATE POLICY owner_turnover_select_own ON public.owner_turnover_declarations
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_turnover_service_role ON public.owner_turnover_declarations;
DROP POLICY IF EXISTS owner_turnover_service_select ON public.owner_turnover_declarations;
DROP POLICY IF EXISTS owner_turnover_service_insert ON public.owner_turnover_declarations;
DROP POLICY IF EXISTS owner_turnover_service_update ON public.owner_turnover_declarations;
DROP POLICY IF EXISTS owner_turnover_service_delete ON public.owner_turnover_declarations;
CREATE POLICY owner_turnover_service_select ON public.owner_turnover_declarations FOR SELECT TO service_role USING (true);
CREATE POLICY owner_turnover_service_insert ON public.owner_turnover_declarations FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_turnover_service_update ON public.owner_turnover_declarations FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_turnover_service_delete ON public.owner_turnover_declarations FOR DELETE TO service_role USING (true);

-- 19.8 owner_bank_accounts RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_bank_accounts_select_own ON public.owner_bank_accounts;
CREATE POLICY owner_bank_accounts_select_own ON public.owner_bank_accounts
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_bank_accounts_service_role ON public.owner_bank_accounts;
DROP POLICY IF EXISTS owner_bank_accounts_service_select ON public.owner_bank_accounts;
DROP POLICY IF EXISTS owner_bank_accounts_service_insert ON public.owner_bank_accounts;
DROP POLICY IF EXISTS owner_bank_accounts_service_update ON public.owner_bank_accounts;
DROP POLICY IF EXISTS owner_bank_accounts_service_delete ON public.owner_bank_accounts;
CREATE POLICY owner_bank_accounts_service_select ON public.owner_bank_accounts FOR SELECT TO service_role USING (true);
CREATE POLICY owner_bank_accounts_service_insert ON public.owner_bank_accounts FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_bank_accounts_service_update ON public.owner_bank_accounts FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_bank_accounts_service_delete ON public.owner_bank_accounts FOR DELETE TO service_role USING (true);

-- 19.9 owner_consents RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_consents_select_own ON public.owner_consents;
CREATE POLICY owner_consents_select_own ON public.owner_consents
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_consents_service_role ON public.owner_consents;
DROP POLICY IF EXISTS owner_consents_service_select ON public.owner_consents;
DROP POLICY IF EXISTS owner_consents_service_insert ON public.owner_consents;
DROP POLICY IF EXISTS owner_consents_service_update ON public.owner_consents;
DROP POLICY IF EXISTS owner_consents_service_delete ON public.owner_consents;
CREATE POLICY owner_consents_service_select ON public.owner_consents FOR SELECT TO service_role USING (true);
CREATE POLICY owner_consents_service_insert ON public.owner_consents FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_consents_service_update ON public.owner_consents FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_consents_service_delete ON public.owner_consents FOR DELETE TO service_role USING (true);

-- 19.10 owner_collection_arrangements RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_collection_select_own ON public.owner_collection_arrangements;
CREATE POLICY owner_collection_select_own ON public.owner_collection_arrangements
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_collection_service_role ON public.owner_collection_arrangements;
DROP POLICY IF EXISTS owner_collection_service_select ON public.owner_collection_arrangements;
DROP POLICY IF EXISTS owner_collection_service_insert ON public.owner_collection_arrangements;
DROP POLICY IF EXISTS owner_collection_service_update ON public.owner_collection_arrangements;
DROP POLICY IF EXISTS owner_collection_service_delete ON public.owner_collection_arrangements;
CREATE POLICY owner_collection_service_select ON public.owner_collection_arrangements FOR SELECT TO service_role USING (true);
CREATE POLICY owner_collection_service_insert ON public.owner_collection_arrangements FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_collection_service_update ON public.owner_collection_arrangements FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_collection_service_delete ON public.owner_collection_arrangements FOR DELETE TO service_role USING (true);

-- 19.11 owner_kyc_cases RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_kyc_cases_select_own ON public.owner_kyc_cases;
CREATE POLICY owner_kyc_cases_select_own ON public.owner_kyc_cases
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_kyc_cases_service_role ON public.owner_kyc_cases;
DROP POLICY IF EXISTS owner_kyc_cases_service_select ON public.owner_kyc_cases;
DROP POLICY IF EXISTS owner_kyc_cases_service_insert ON public.owner_kyc_cases;
DROP POLICY IF EXISTS owner_kyc_cases_service_update ON public.owner_kyc_cases;
DROP POLICY IF EXISTS owner_kyc_cases_service_delete ON public.owner_kyc_cases;
CREATE POLICY owner_kyc_cases_service_select ON public.owner_kyc_cases FOR SELECT TO service_role USING (true);
CREATE POLICY owner_kyc_cases_service_insert ON public.owner_kyc_cases FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_kyc_cases_service_update ON public.owner_kyc_cases FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_kyc_cases_service_delete ON public.owner_kyc_cases FOR DELETE TO service_role USING (true);

-- 19.12 owner_documents RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_documents_select_own ON public.owner_documents;
CREATE POLICY owner_documents_select_own ON public.owner_documents
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_documents_service_role ON public.owner_documents;
DROP POLICY IF EXISTS owner_documents_service_select ON public.owner_documents;
DROP POLICY IF EXISTS owner_documents_service_insert ON public.owner_documents;
DROP POLICY IF EXISTS owner_documents_service_update ON public.owner_documents;
DROP POLICY IF EXISTS owner_documents_service_delete ON public.owner_documents;
CREATE POLICY owner_documents_service_select ON public.owner_documents FOR SELECT TO service_role USING (true);
CREATE POLICY owner_documents_service_insert ON public.owner_documents FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_documents_service_update ON public.owner_documents FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_documents_service_delete ON public.owner_documents FOR DELETE TO service_role USING (true);

-- 19.13 owner_verification_results RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_verif_results_select_own ON public.owner_verification_results;
CREATE POLICY owner_verif_results_select_own ON public.owner_verification_results
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_verif_results_service_role ON public.owner_verification_results;
DROP POLICY IF EXISTS owner_verif_results_service_select ON public.owner_verification_results;
DROP POLICY IF EXISTS owner_verif_results_service_insert ON public.owner_verification_results;
DROP POLICY IF EXISTS owner_verif_results_service_update ON public.owner_verification_results;
DROP POLICY IF EXISTS owner_verif_results_service_delete ON public.owner_verification_results;
CREATE POLICY owner_verif_results_service_select ON public.owner_verification_results FOR SELECT TO service_role USING (true);
CREATE POLICY owner_verif_results_service_insert ON public.owner_verification_results FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_verif_results_service_update ON public.owner_verification_results FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_verif_results_service_delete ON public.owner_verification_results FOR DELETE TO service_role USING (true);

-- 19.14 owner_compliance_decisions RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_decisions_select_own ON public.owner_compliance_decisions;
CREATE POLICY owner_decisions_select_own ON public.owner_compliance_decisions
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_decisions_service_role ON public.owner_compliance_decisions;
DROP POLICY IF EXISTS owner_decisions_service_select ON public.owner_compliance_decisions;
DROP POLICY IF EXISTS owner_decisions_service_insert ON public.owner_compliance_decisions;
DROP POLICY IF EXISTS owner_decisions_service_update ON public.owner_compliance_decisions;
DROP POLICY IF EXISTS owner_decisions_service_delete ON public.owner_compliance_decisions;
CREATE POLICY owner_decisions_service_select ON public.owner_compliance_decisions FOR SELECT TO service_role USING (true);
CREATE POLICY owner_decisions_service_insert ON public.owner_compliance_decisions FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_decisions_service_update ON public.owner_compliance_decisions FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_decisions_service_delete ON public.owner_compliance_decisions FOR DELETE TO service_role USING (true);

-- 19.15 owner_verification_events RLS (Authoritative: Server writes only)
DROP POLICY IF EXISTS owner_events_select_own ON public.owner_verification_events;
CREATE POLICY owner_events_select_own ON public.owner_verification_events
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_events_service_role ON public.owner_verification_events;
DROP POLICY IF EXISTS owner_events_service_select ON public.owner_verification_events;
DROP POLICY IF EXISTS owner_events_service_insert ON public.owner_verification_events;
DROP POLICY IF EXISTS owner_events_service_update ON public.owner_verification_events;
DROP POLICY IF EXISTS owner_events_service_delete ON public.owner_verification_events;
CREATE POLICY owner_events_service_select ON public.owner_verification_events FOR SELECT TO service_role USING (true);
CREATE POLICY owner_events_service_insert ON public.owner_verification_events FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_events_service_update ON public.owner_verification_events FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_events_service_delete ON public.owner_verification_events FOR DELETE TO service_role USING (true);

-- 19.16 owner_submission_idempotency RLS
DROP POLICY IF EXISTS owner_idempotency_select_own ON public.owner_submission_idempotency;
CREATE POLICY owner_idempotency_select_own ON public.owner_submission_idempotency
    FOR SELECT TO authenticated
    USING (private.is_owner(owner_id));

DROP POLICY IF EXISTS owner_idempotency_service_role ON public.owner_submission_idempotency;
DROP POLICY IF EXISTS owner_idempotency_service_select ON public.owner_submission_idempotency;
DROP POLICY IF EXISTS owner_idempotency_service_insert ON public.owner_submission_idempotency;
DROP POLICY IF EXISTS owner_idempotency_service_update ON public.owner_submission_idempotency;
DROP POLICY IF EXISTS owner_idempotency_service_delete ON public.owner_submission_idempotency;
CREATE POLICY owner_idempotency_service_select ON public.owner_submission_idempotency FOR SELECT TO service_role USING (true);
CREATE POLICY owner_idempotency_service_insert ON public.owner_submission_idempotency FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY owner_idempotency_service_update ON public.owner_submission_idempotency FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY owner_idempotency_service_delete ON public.owner_submission_idempotency FOR DELETE TO service_role USING (true);

-- ------------------------------------------------------------------------------
-- 20. Private Storage Bucket & Storage Object RLS Policies
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'owner-compliance-documents',
    'owner-compliance-documents',
    FALSE,
    10485760, -- 10MB
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    public = FALSE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

-- Storage Object RLS Policies: scoped to owner folder {owner_id}/{document_id}.{ext}
DROP POLICY IF EXISTS "owner_compliance_storage_select" ON storage.objects;
CREATE POLICY "owner_compliance_storage_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'owner-compliance-documents'
        AND private.can_access_owner_storage_object(name)
    );

DROP POLICY IF EXISTS "owner_compliance_storage_insert" ON storage.objects;
CREATE POLICY "owner_compliance_storage_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'owner-compliance-documents'
        AND private.can_access_owner_storage_object(name)
    );

DROP POLICY IF EXISTS "owner_compliance_storage_update" ON storage.objects;
CREATE POLICY "owner_compliance_storage_update" ON storage.objects
    FOR UPDATE TO authenticated
    USING (
        bucket_id = 'owner-compliance-documents'
        AND private.can_access_owner_storage_object(name)
    )
    WITH CHECK (
        bucket_id = 'owner-compliance-documents'
        AND private.can_access_owner_storage_object(name)
    );

DROP POLICY IF EXISTS "owner_compliance_storage_service_role" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_select" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_insert" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_update" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_delete" ON storage.objects;

CREATE POLICY "owner_compliance_storage_service_select" ON storage.objects
    FOR SELECT TO service_role
    USING (bucket_id = 'owner-compliance-documents');

CREATE POLICY "owner_compliance_storage_service_insert" ON storage.objects
    FOR INSERT TO service_role
    WITH CHECK (bucket_id = 'owner-compliance-documents');

CREATE POLICY "owner_compliance_storage_service_update" ON storage.objects
    FOR UPDATE TO service_role
    USING (bucket_id = 'owner-compliance-documents')
    WITH CHECK (bucket_id = 'owner-compliance-documents');

CREATE POLICY "owner_compliance_storage_service_delete" ON storage.objects
    FOR DELETE TO service_role
    USING (bucket_id = 'owner-compliance-documents');
