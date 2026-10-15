-- ==============================================================================
-- Test Suite: Phase 2 Security Isolation, Negative Gates & Realtime Replication
-- Location: supabase/tests/database/phase2_security_isolation_and_negative_gates.test.sql
-- Description: Rigorous pgTAP specifications verifying:
--              1. Invalid derived segment rejection (CHECK constraint).
--              2. Two-owner isolation helper logic (private.is_owner).
--              3. Feature flags presence and state.
--              4. Realtime publication inclusion for core tables.
--              5. Vehicle scrub backup table and archive state.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(10);

-- ------------------------------------------------------------------------------
-- 1. Invalid Derived Segment Rejection Test
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_owner_id UUID := gen_random_uuid();
    v_user_id UUID := gen_random_uuid();
    v_caught BOOLEAN := FALSE;
BEGIN
    INSERT INTO public.users (id, email, user_type)
    VALUES (v_user_id, 'test_segment_owner@gorentls.com', 'OWNER')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.owner_accounts (id, user_id, legal_name, legal_entity_type)
    VALUES (v_owner_id, v_user_id, 'Segment Test Owner', 'INDIVIDUAL');

    -- Attempt to insert invalid legacy/unsupported segment 'TYPE_A' (MUST fail CHECK constraint)
    BEGIN
        INSERT INTO public.owner_compliance_decisions (
            owner_id,
            derived_segment,
            decision,
            rule_version
        ) VALUES (
            v_owner_id,
            'TYPE_A', -- INVALID: violates CHECK constraint
            'APPROVED',
            'v2.0'
        );
    EXCEPTION WHEN check_violation THEN
        v_caught := TRUE;
    END;

    IF NOT v_caught THEN
        RAISE EXCEPTION 'Database allowed invalid derived_segment TYPE_A!';
    END IF;
END $$;

SELECT pass('Database strictly rejects invalid derived_segment values via CHECK constraint');

-- ------------------------------------------------------------------------------
-- 2. Two-Owner Isolation Logic (private.is_owner)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_user_a UUID := gen_random_uuid();
    v_user_b UUID := gen_random_uuid();
    v_owner_a UUID := gen_random_uuid();
    v_owner_b UUID := gen_random_uuid();
    v_is_owner_result BOOLEAN;
BEGIN
    -- Create Owner A and Owner B
    INSERT INTO public.users (id, email, user_type)
    VALUES 
        (v_user_a, 'owner_a@gorentls.com', 'OWNER'),
        (v_user_b, 'owner_b@gorentls.com', 'OWNER')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.owner_accounts (id, user_id, legal_name, legal_entity_type)
    VALUES 
        (v_owner_a, v_user_a, 'Owner A', 'INDIVIDUAL'),
        (v_owner_b, v_user_b, 'Owner B', 'INDIVIDUAL');

    -- Simulate user B calling private.is_owner(v_owner_a) with auth.uid() = user_b
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config('role', 'authenticated', true);

    SELECT private.is_owner(v_owner_a) INTO v_is_owner_result;

    IF v_is_owner_result IS TRUE THEN
        RAISE EXCEPTION 'Cross-owner isolation breach: User B evaluated as owner of Owner A account!';
    END IF;
END $$;

SELECT pass('private.is_owner strictly isolates tenants: Owner B cannot match Owner A account');

-- ------------------------------------------------------------------------------
-- 3. Feature Flags Table & Seeding
-- ------------------------------------------------------------------------------
SELECT has_table('public', 'feature_flags', 'Table public.feature_flags exists');

SELECT ok(
    EXISTS (
        SELECT 1 FROM public.feature_flags 
        WHERE key = 'IS_BETA_ZERO_FEE' AND enabled = TRUE
    ),
    'Feature flag IS_BETA_ZERO_FEE exists and is enabled'
);

SELECT ok(
    EXISTS (
        SELECT 1 FROM public.feature_flags 
        WHERE key = 'VEHICLE_LISTINGS_PENDING' AND enabled = TRUE
    ),
    'Feature flag VEHICLE_LISTINGS_PENDING exists and is enabled'
);

-- ------------------------------------------------------------------------------
-- 4. Realtime Publication Replication For Core Tables
-- ------------------------------------------------------------------------------
SELECT ok(
    EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_profiles'
    ),
    'Table public.user_profiles is in supabase_realtime publication'
);

SELECT ok(
    EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'business_owners'
    ),
    'Table public.business_owners is in supabase_realtime publication'
);

SELECT ok(
    EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'listings'
    ),
    'Table public.listings is in supabase_realtime publication'
);

-- ------------------------------------------------------------------------------
-- 5. Vehicle Scrub & Regulatory Archive Safeguards
-- ------------------------------------------------------------------------------
SELECT has_table('private', 'scrubbed_vehicle_listings_backup', 'Table private.scrubbed_vehicle_listings_backup exists');

SELECT ok(
    NOT EXISTS (
        SELECT 1 FROM public.listings
        WHERE LOWER(TRIM(COALESCE(category, ''))) IN ('cars', 'car', 'bikes', 'bike', 'vehicles')
          AND is_published = TRUE
    ),
    'Zero vehicle listings are published on equipment marketplace'
);

SELECT * FROM finish();
ROLLBACK;
