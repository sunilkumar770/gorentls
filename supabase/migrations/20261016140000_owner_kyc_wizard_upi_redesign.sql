-- ==============================================================================
-- Migration: Owner KYC Wizard Redesign & UPI Settlement Architecture
-- Version: 20261016140000
-- Description: Supports guided 4-step KYC wizard, GST registration declarations,
--              pure UPI settlement (zero bank documents), append-only signed
--              declarations, and draft state persistence.
-- ==============================================================================

-- 0. Ensure private schema and enforce_append_only function exist
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.enforce_append_only()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Table % is strictly append-only. UPDATE and DELETE operations are forbidden.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

REVOKE ALL ON FUNCTION private.enforce_append_only() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.enforce_append_only() TO authenticated, service_role;

-- 1. Table: owner_tax_profile
CREATE TABLE IF NOT EXISTS public.owner_tax_profile (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    gst_status TEXT NOT NULL CHECK (gst_status IN ('registered', 'unregistered')),
    gstin TEXT CHECK (
        (gst_status = 'unregistered' AND gstin IS NULL) OR 
        (gst_status = 'registered' AND gstin IS NOT NULL AND gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')
    ),
    tax_collection TEXT NOT NULL CHECK (
        (gst_status = 'unregistered' AND tax_collection = 'none') OR
        (gst_status = 'registered' AND tax_collection IN ('collecting', 'not_collecting'))
    ),
    non_collection_reason TEXT,
    non_collection_note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_owner_tax_profile_user UNIQUE (user_id)
);

-- Index on gst_status and tax_collection for fast filtering
CREATE INDEX IF NOT EXISTS idx_owner_tax_profile_gst_status ON public.owner_tax_profile(gst_status);
CREATE INDEX IF NOT EXISTS idx_owner_tax_profile_tax_collection ON public.owner_tax_profile(tax_collection);

-- 2. Table: kyc_declarations (Strictly Append-Only)
CREATE TABLE IF NOT EXISTS public.kyc_declarations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    declaration_key TEXT NOT NULL CHECK (declaration_key IN ('U1', 'R1', 'R2', 'P1', 'FINAL_CONSENT')),
    version TEXT NOT NULL,
    text_hash TEXT NOT NULL,
    exact_text TEXT NOT NULL,
    accepted BOOLEAN NOT NULL DEFAULT FALSE,
    signed_name TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kyc_declarations_user ON public.kyc_declarations(user_id);
CREATE INDEX IF NOT EXISTS idx_kyc_declarations_key ON public.kyc_declarations(declaration_key);

-- Enforce strict append-only trigger on kyc_declarations
DROP TRIGGER IF EXISTS trg_kyc_declarations_append_only ON public.kyc_declarations;
CREATE TRIGGER trg_kyc_declarations_append_only
    BEFORE UPDATE OR DELETE ON public.kyc_declarations
    FOR EACH ROW EXECUTE FUNCTION private.enforce_append_only();

-- 3. Table: payout_methods (UPI First)
CREATE TABLE IF NOT EXISTS public.payout_methods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'upi' CHECK (type IN ('upi')),
    upi_id TEXT NOT NULL CHECK (upi_id ~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$'),
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    holder_name TEXT,
    verified_at TIMESTAMPTZ,
    razorpay_fund_account_id TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_payout_methods_user UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_payout_methods_user ON public.payout_methods(user_id);
CREATE INDEX IF NOT EXISTS idx_payout_methods_upi ON public.payout_methods(upi_id);

-- 4. Table: kyc_drafts (Step Progress & Resume)
CREATE TABLE IF NOT EXISTS public.kyc_drafts (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    current_step INT NOT NULL DEFAULT 0 CHECK (current_step BETWEEN 0 AND 3),
    step_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_kyc_drafts_user UNIQUE (user_id)
);

-- Ensure unique constraints exist even if tables were pre-created without named constraints
DO $$
BEGIN
    IF to_regclass('public.payout_methods') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_payout_methods_user'
    ) THEN
        ALTER TABLE public.payout_methods ADD CONSTRAINT uq_payout_methods_user UNIQUE (user_id);
    END IF;

    IF to_regclass('public.owner_tax_profile') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_owner_tax_profile_user'
    ) THEN
        ALTER TABLE public.owner_tax_profile ADD CONSTRAINT uq_owner_tax_profile_user UNIQUE (user_id);
    END IF;

    IF to_regclass('public.kyc_drafts') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_kyc_drafts_user'
    ) THEN
        ALTER TABLE public.kyc_drafts ADD CONSTRAINT uq_kyc_drafts_user UNIQUE (user_id);
    END IF;
END $$;

-- 5. Enable Row Level Security (RLS)
ALTER TABLE public.owner_tax_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_drafts ENABLE ROW LEVEL SECURITY;

-- 6. RLS Policies
-- kyc_drafts: Owners can read and update their own draft; service role has full access
DROP POLICY IF EXISTS "Users can manage own kyc_drafts" ON public.kyc_drafts;
CREATE POLICY "Users can manage own kyc_drafts" 
    ON public.kyc_drafts FOR ALL TO authenticated 
    USING (auth.uid() = user_id) 
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role manages kyc_drafts" ON public.kyc_drafts;
CREATE POLICY "Service role manages kyc_drafts" 
    ON public.kyc_drafts FOR ALL TO service_role 
    USING (true) WITH CHECK (true);

-- owner_tax_profile: Owners can read own profile; service_role can manage
DROP POLICY IF EXISTS "Users can view own tax profile" ON public.owner_tax_profile;
CREATE POLICY "Users can view own tax profile" 
    ON public.owner_tax_profile FOR SELECT TO authenticated 
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role manages owner_tax_profile" ON public.owner_tax_profile;
CREATE POLICY "Service role manages owner_tax_profile" 
    ON public.owner_tax_profile FOR ALL TO service_role 
    USING (true) WITH CHECK (true);

-- kyc_declarations: Owners can read own declarations; insert allowed for authenticated matching user_id
DROP POLICY IF EXISTS "Users can view own declarations" ON public.kyc_declarations;
CREATE POLICY "Users can view own declarations" 
    ON public.kyc_declarations FOR SELECT TO authenticated 
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own declarations" ON public.kyc_declarations;
CREATE POLICY "Users can insert own declarations" 
    ON public.kyc_declarations FOR INSERT TO authenticated 
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role manages kyc_declarations" ON public.kyc_declarations;
CREATE POLICY "Service role manages kyc_declarations" 
    ON public.kyc_declarations FOR ALL TO service_role 
    USING (true) WITH CHECK (true);

-- payout_methods: Owners can manage own payout methods; service role has full access
DROP POLICY IF EXISTS "Users can manage own payout methods" ON public.payout_methods;
CREATE POLICY "Users can manage own payout methods" 
    ON public.payout_methods FOR ALL TO authenticated 
    USING (auth.uid() = user_id) 
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role manages payout_methods" ON public.payout_methods;
CREATE POLICY "Service role manages payout_methods" 
    ON public.payout_methods FOR ALL TO service_role 
    USING (true) WITH CHECK (true);

-- 7. Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.kyc_drafts TO authenticated, service_role;
GRANT SELECT ON public.owner_tax_profile TO authenticated;
GRANT ALL ON public.owner_tax_profile TO service_role;
GRANT SELECT, INSERT ON public.kyc_declarations TO authenticated;
GRANT ALL ON public.kyc_declarations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payout_methods TO authenticated, service_role;

-- 8. PostgREST Schema Cache Invalidation
NOTIFY pgrst, 'reload schema';
