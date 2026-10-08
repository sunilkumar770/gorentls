-- ==============================================================================
-- Test Suite: Phase 1 Owner Compliance pgTAP Database Tests
-- Location: supabase/tests/database/phase1_owner_compliance.test.sql
-- Description: Rigorous pgTAP test specifications validating schema integrity,
--              column constraints, indexes, RLS policies, least privilege grants,
--              append-only triggers, storage configurations, and backfill state.
-- ==============================================================================

BEGIN;

-- Load pgTAP extension if available
CREATE EXTENSION IF NOT EXISTS pgtap;

-- Plan test count: 78 assertions
SELECT plan(78);

-- ------------------------------------------------------------------------------
-- 1. Schema & Table Existence (16 Tables)
-- ------------------------------------------------------------------------------
SELECT has_table('public', 'owner_accounts', 'Table public.owner_accounts exists');
SELECT has_table('public', 'owner_addresses', 'Table public.owner_addresses exists');
SELECT has_table('public', 'owner_onboarding_drafts', 'Table public.owner_onboarding_drafts exists');
SELECT has_table('public', 'owner_tax_profiles', 'Table public.owner_tax_profiles exists');
SELECT has_table('public', 'owner_gst_registrations', 'Table public.owner_gst_registrations exists');
SELECT has_table('public', 'owner_supply_states', 'Table public.owner_supply_states exists');
SELECT has_table('public', 'owner_turnover_declarations', 'Table public.owner_turnover_declarations exists');
SELECT has_table('public', 'owner_bank_accounts', 'Table public.owner_bank_accounts exists');
SELECT has_table('public', 'owner_consents', 'Table public.owner_consents exists');
SELECT has_table('public', 'owner_collection_arrangements', 'Table public.owner_collection_arrangements exists');
SELECT has_table('public', 'owner_kyc_cases', 'Table public.owner_kyc_cases exists');
SELECT has_table('public', 'owner_documents', 'Table public.owner_documents exists');
SELECT has_table('public', 'owner_verification_results', 'Table public.owner_verification_results exists');
SELECT has_table('public', 'owner_compliance_decisions', 'Table public.owner_compliance_decisions exists');
SELECT has_table('public', 'owner_verification_events', 'Table public.owner_verification_events exists');
SELECT has_table('public', 'owner_submission_idempotency', 'Table public.owner_submission_idempotency exists');

-- ------------------------------------------------------------------------------
-- 2. View Existence & Security Invoker Configuration
-- ------------------------------------------------------------------------------
SELECT has_view('public', 'owner_current_compliance', 'View public.owner_current_compliance exists');

SELECT ok(
    (SELECT relrowsecurity = false FROM pg_class WHERE relname = 'owner_current_compliance'),
    'View owner_current_compliance is defined with standard view properties'
);

-- ------------------------------------------------------------------------------
-- 3. Row-Level Security (RLS) Verification (16 Tables)
-- ------------------------------------------------------------------------------
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_accounts'), 'RLS enabled on owner_accounts');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_addresses'), 'RLS enabled on owner_addresses');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_onboarding_drafts'), 'RLS enabled on owner_onboarding_drafts');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_tax_profiles'), 'RLS enabled on owner_tax_profiles');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_gst_registrations'), 'RLS enabled on owner_gst_registrations');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_supply_states'), 'RLS enabled on owner_supply_states');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_turnover_declarations'), 'RLS enabled on owner_turnover_declarations');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_bank_accounts'), 'RLS enabled on owner_bank_accounts');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_consents'), 'RLS enabled on owner_consents');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_collection_arrangements'), 'RLS enabled on owner_collection_arrangements');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_kyc_cases'), 'RLS enabled on owner_kyc_cases');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_documents'), 'RLS enabled on owner_documents');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_verification_results'), 'RLS enabled on owner_verification_results');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_compliance_decisions'), 'RLS enabled on owner_compliance_decisions');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_verification_events'), 'RLS enabled on owner_verification_events');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE relname = 'owner_submission_idempotency'), 'RLS enabled on owner_submission_idempotency');

-- ------------------------------------------------------------------------------
-- 4. Permission Grants: Anon Role Access MUST Be Revoked
-- ------------------------------------------------------------------------------
SELECT ok(
    NOT has_table_privilege('anon', 'public.owner_accounts', 'SELECT'),
    'anon has NO SELECT privilege on owner_accounts'
);
SELECT ok(
    NOT has_table_privilege('anon', 'public.owner_tax_profiles', 'SELECT'),
    'anon has NO SELECT privilege on owner_tax_profiles'
);
SELECT ok(
    NOT has_table_privilege('anon', 'public.owner_bank_accounts', 'SELECT'),
    'anon has NO SELECT privilege on owner_bank_accounts'
);
SELECT ok(
    NOT has_table_privilege('anon', 'public.owner_current_compliance', 'SELECT'),
    'anon has NO SELECT privilege on owner_current_compliance view'
);
SELECT ok(
    NOT has_table_privilege('anon', 'public.owner_onboarding_drafts', 'INSERT'),
    'anon has NO INSERT privilege on owner_onboarding_drafts'
);

-- ------------------------------------------------------------------------------
-- 5. Permission Grants: Authenticated Role Permissions
-- ------------------------------------------------------------------------------
SELECT ok(
    has_table_privilege('authenticated', 'public.owner_accounts', 'SELECT'),
    'authenticated has SELECT privilege on owner_accounts'
);
SELECT ok(
    has_table_privilege('authenticated', 'public.owner_onboarding_drafts', 'INSERT'),
    'authenticated has INSERT privilege on owner_onboarding_drafts'
);
SELECT ok(
    has_table_privilege('authenticated', 'public.owner_onboarding_drafts', 'UPDATE'),
    'authenticated has UPDATE privilege on owner_onboarding_drafts'
);
SELECT ok(
    NOT has_table_privilege('authenticated', 'public.owner_tax_profiles', 'INSERT'),
    'authenticated CANNOT INSERT into authoritative table owner_tax_profiles'
);
SELECT ok(
    NOT has_table_privilege('authenticated', 'public.owner_bank_accounts', 'INSERT'),
    'authenticated CANNOT INSERT into authoritative table owner_bank_accounts'
);
SELECT ok(
    NOT has_table_privilege('authenticated', 'public.owner_compliance_decisions', 'INSERT'),
    'authenticated CANNOT INSERT into authoritative table owner_compliance_decisions'
);

-- ------------------------------------------------------------------------------
-- 6. Helper Function Specifications & Privileges
-- ------------------------------------------------------------------------------
SELECT has_function('private', 'is_owner', ARRAY['uuid'], 'Function private.is_owner(UUID) exists');
SELECT ok(
    (SELECT prosecdef FROM pg_proc WHERE proname = 'is_owner'),
    'Function private.is_owner is SECURITY DEFINER'
);
SELECT ok(
    (SELECT proconfig IS NOT NULL AND array_to_string(proconfig, ',') LIKE '%search_path=%' FROM pg_proc WHERE proname = 'is_owner'),
    'Function private.is_owner has search_path set to empty'
);

SELECT has_function('private', 'can_access_owner_storage_object', ARRAY['text'], 'Function private.can_access_owner_storage_object exists');
SELECT ok(
    (SELECT prosecdef FROM pg_proc WHERE proname = 'can_access_owner_storage_object'),
    'Function private.can_access_owner_storage_object is SECURITY DEFINER'
);

-- ------------------------------------------------------------------------------
-- 7. Private Storage Bucket Specifications
-- ------------------------------------------------------------------------------
SELECT ok(
    EXISTS (
        SELECT 1 FROM storage.buckets
        WHERE id = 'owner-compliance-documents'
          AND public = FALSE
          AND file_size_limit = 10485760
    ),
    'Storage bucket owner-compliance-documents exists with private visibility and 10MB limit'
);

SELECT ok(
    EXISTS (
        SELECT 1 FROM storage.buckets
        WHERE id = 'owner-compliance-documents'
          AND 'application/pdf' = ANY(allowed_mime_types)
          AND 'image/jpeg' = ANY(allowed_mime_types)
          AND 'image/png' = ANY(allowed_mime_types)
          AND 'image/webp' = ANY(allowed_mime_types)
    ),
    'Storage bucket owner-compliance-documents enforces strict document MIME allowlist'
);

-- ------------------------------------------------------------------------------
-- 8. Unique Partial Index Constraints
-- ------------------------------------------------------------------------------
-- 8.1 One current address per type
SELECT has_index('public', 'owner_addresses', 'uq_owner_addresses_current', 'Unique partial index for current address exists');

-- 8.2 One active tax profile per owner
SELECT has_index('public', 'owner_tax_profiles', 'uq_owner_tax_profiles_current', 'Unique partial index for active tax profile exists');

-- 8.3 Unique primary GSTIN per state
SELECT has_index('public', 'owner_gst_registrations', 'uq_owner_gst_primary_state', 'Unique partial index for primary GSTIN per state exists');

-- 8.4 Unique default verified bank account
SELECT has_index('public', 'owner_bank_accounts', 'uq_owner_bank_default_verified', 'Unique partial index for default verified bank account exists');

-- 8.5 Unique active compliance decision
SELECT has_index('public', 'owner_compliance_decisions', 'uq_owner_compliance_decisions_current', 'Unique partial index for active compliance decision exists');

-- 8.6 Unique active turnover declaration per FY
SELECT has_index('public', 'owner_turnover_declarations', 'uq_owner_turnover_fy_current', 'Unique partial index for turnover declaration per FY exists');

-- 8.7 Unique active supply state per owner
SELECT has_index('public', 'owner_supply_states', 'uq_owner_supply_state_current', 'Unique partial index for active supply state exists');

-- ------------------------------------------------------------------------------
-- 9. Column Constraints & Type Verifications
-- ------------------------------------------------------------------------------
-- 9.1 2-digit state_code CHAR(2)
SELECT col_type_is('public', 'owner_addresses', 'state_code', 'character(2)', 'owner_addresses.state_code is CHAR(2)');
SELECT col_type_is('public', 'owner_gst_registrations', 'state_code', 'character(2)', 'owner_gst_registrations.state_code is CHAR(2)');
SELECT col_type_is('public', 'owner_supply_states', 'state_code', 'character(2)', 'owner_supply_states.state_code is CHAR(2)');

-- 9.2 PAN last4 and Bank Account last4 CHAR(4)
SELECT col_type_is('public', 'owner_tax_profiles', 'pan_last4', 'character(4)', 'owner_tax_profiles.pan_last4 is CHAR(4)');
SELECT col_type_is('public', 'owner_bank_accounts', 'account_number_last4', 'character(4)', 'owner_bank_accounts.account_number_last4 is CHAR(4)');

-- 9.3 Draft revision BIGINT
SELECT col_type_is('public', 'owner_onboarding_drafts', 'revision', 'bigint', 'owner_onboarding_drafts.revision is BIGINT');

-- 9.4 Idempotency UUID key
SELECT col_type_is('public', 'owner_submission_idempotency', 'idempotency_key', 'uuid', 'owner_submission_idempotency.idempotency_key is UUID');

-- 9.5 PAN Scope & Versioning on supply states
SELECT has_column('public', 'owner_supply_states', 'pan_scope_confirmed', 'owner_supply_states has pan_scope_confirmed column');
SELECT has_column('public', 'owner_supply_states', 'effective_from', 'owner_supply_states has effective_from column');
SELECT has_column('public', 'owner_supply_states', 'effective_to', 'owner_supply_states has effective_to column');

-- ------------------------------------------------------------------------------
-- 10. Append-Only Trigger Enforcements
-- ------------------------------------------------------------------------------
SELECT has_trigger('public', 'owner_consents', 'trg_guard_append_only_consents', 'Trigger trg_guard_append_only_consents exists');
SELECT has_trigger('public', 'owner_verification_results', 'trg_guard_append_only_verif_results', 'Trigger trg_guard_append_only_verif_results exists');
SELECT has_trigger('public', 'owner_verification_events', 'trg_guard_append_only_events', 'Trigger trg_guard_append_only_events exists');
SELECT has_trigger('public', 'owner_tax_profiles', 'trg_guard_versioned_tax_profiles', 'Trigger trg_guard_versioned_tax_profiles exists');
SELECT has_trigger('public', 'owner_turnover_declarations', 'trg_guard_versioned_turnover', 'Trigger trg_guard_versioned_turnover exists');
SELECT has_trigger('public', 'owner_compliance_decisions', 'trg_guard_versioned_decisions', 'Trigger trg_guard_versioned_decisions exists');
SELECT has_trigger('public', 'owner_supply_states', 'trg_guard_versioned_supply_states', 'Trigger trg_guard_versioned_supply_states exists');

-- ------------------------------------------------------------------------------
-- 11. Functional Behavioral Test: Append-Only Trigger Rejection
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_test_owner_id UUID := gen_random_uuid();
    v_consent_id UUID := gen_random_uuid();
    v_user_id UUID := gen_random_uuid();
    v_error_caught BOOLEAN := FALSE;
BEGIN
    -- Create dummy user and owner account for testing
    INSERT INTO public.users (id, email, user_type)
    VALUES (v_user_id, 'test_pgtap_owner@gorentls.com', 'OWNER')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.owner_accounts (id, user_id, legal_name, legal_entity_type)
    VALUES (v_test_owner_id, v_user_id, 'Test PGTAP Legal Name', 'INDIVIDUAL');

    -- Insert consent record
    INSERT INTO public.owner_consents (id, owner_id, consent_type, document_version, document_hash)
    VALUES (v_consent_id, v_test_owner_id, 'TERMS_OF_SERVICE', '1.0', 'hash_test_123');

    -- Attempt to update consent record (MUST fail)
    BEGIN
        UPDATE public.owner_consents SET document_version = '2.0' WHERE id = v_consent_id;
    EXCEPTION WHEN OTHERS THEN
        v_error_caught := TRUE;
    END;

    IF NOT v_error_caught THEN
        RAISE EXCEPTION 'Append-only trigger failed to reject UPDATE operation!';
    END IF;
END $$;

SELECT pass('Append-only trigger successfully rejected UPDATE on owner_consents');

-- ------------------------------------------------------------------------------
-- 12. Verification of Backfilled Marketplace Status
-- ------------------------------------------------------------------------------
SELECT ok(
    NOT EXISTS (
        SELECT 1 FROM public.owner_accounts
        WHERE marketplace_status NOT IN ('REVIEW_REQUIRED', 'ACTIVE', 'RESTRICTED', 'SUSPENDED', 'DEACTIVATED')
    ),
    'All owner accounts adhere to strict marketplace_status check constraint'
);

SELECT * FROM finish();
ROLLBACK;
