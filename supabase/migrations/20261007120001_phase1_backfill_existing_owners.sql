-- ==============================================================================
-- Migration: Phase 1 Backfill Existing Owners
-- Version: 20261007120001
-- Description: Backfills existing platform owners into owner_accounts with
--              marketplace_status = 'REVIEW_REQUIRED', creates baseline
--              compliance decisions, migrates legacy KYC cases, and logs audit events.
-- Directives:
--   - Additive only (zero drops or truncations)
--   - Safe ON CONFLICT handling
--   - Explicit transaction wrapping
-- ==============================================================================

DO $$
DECLARE
    v_owner RECORD;
    v_owner_account_id UUID;
    v_kyc RECORD;
    v_kyc_case_id UUID;
    v_profile RECORD;
    v_state_code CHAR(2);
    v_backfilled_count INT := 0;
BEGIN
    -- Loop through all existing owners identified by role, listings, or store KYC
    FOR v_owner IN
        SELECT DISTINCT u.id AS user_id, u.email, u.phone, u.full_name
        FROM public.users u
        WHERE u.user_type = 'OWNER'
           OR EXISTS (SELECT 1 FROM public.listings l WHERE l.owner_id = u.id)
           OR EXISTS (SELECT 1 FROM public.owner_kyc_applications oka WHERE oka.user_id = u.id)
    LOOP
        -- 1. Insert into owner_accounts
        INSERT INTO public.owner_accounts (
            id,
            user_id,
            legal_name,
            trade_name,
            legal_entity_type,
            onboarding_status,
            marketplace_status,
            phone,
            email,
            metadata,
            created_at,
            updated_at
        ) VALUES (
            gen_random_uuid(),
            v_owner.user_id,
            COALESCE(NULLIF(TRIM(v_owner.full_name), ''), 'Owner ' || SUBSTRING(v_owner.user_id::text, 1, 8)),
            NULL,
            'INDIVIDUAL',
            'UNDER_REVIEW',
            'REVIEW_REQUIRED', -- Explicit directive: Backfill existing owners as REVIEW_REQUIRED
            v_owner.phone,
            v_owner.email,
            jsonb_build_object('backfill_source', 'legacy_migration_phase1', 'backfilled_at', NOW()),
            NOW(),
            NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
            marketplace_status = CASE 
                WHEN owner_accounts.marketplace_status = 'REVIEW_REQUIRED' THEN owner_accounts.marketplace_status
                ELSE owner_accounts.marketplace_status
            END,
            updated_at = NOW()
        RETURNING id INTO v_owner_account_id;

        -- If id was not returned due to conflict, retrieve existing id
        IF v_owner_account_id IS NULL THEN
            SELECT id INTO v_owner_account_id
            FROM public.owner_accounts
            WHERE user_id = v_owner.user_id;
        END IF;

        -- 2. Create baseline owner_compliance_decisions record if none currently active
        IF NOT EXISTS (
            SELECT 1 FROM public.owner_compliance_decisions
            WHERE owner_id = v_owner_account_id AND effective_to IS NULL
        ) THEN
            INSERT INTO public.owner_compliance_decisions (
                id,
                owner_id,
                derived_segment,
                legacy_category,
                decision,
                facts_snapshot,
                reasons,
                rule_version,
                effective_from,
                effective_to,
                decided_by,
                created_at
            ) VALUES (
                gen_random_uuid(),
                v_owner_account_id,
                'MICRO_INDIVIDUAL',
                'LEGACY_OWNER',
                'MANUAL_REVIEW_REQUIRED',
                jsonb_build_object(
                    'source', 'legacy_backfill',
                    'user_id', v_owner.user_id,
                    'timestamp', NOW()
                ),
                ARRAY['Legacy owner account backfilled under Phase 1 requirements — compliance review required before unrestricted operation.'],
                'v1.0-legacy-backfill',
                NOW(),
                NULL,
                NULL,
                NOW()
            );
        END IF;

        -- 3. Migrate legacy store KYC application if present
        SELECT * INTO v_kyc
        FROM public.owner_kyc_applications
        WHERE user_id = v_owner.user_id
        ORDER BY created_at DESC
        LIMIT 1;

        IF FOUND THEN
            -- Check if kyc case already exists
            IF NOT EXISTS (
                SELECT 1 FROM public.owner_kyc_cases
                WHERE owner_id = v_owner_account_id
            ) THEN
                INSERT INTO public.owner_kyc_cases (
                    id,
                    owner_id,
                    case_status,
                    risk_score,
                    reviewer_id,
                    reviewed_at,
                    review_notes,
                    created_at,
                    updated_at
                ) VALUES (
                    gen_random_uuid(),
                    v_owner_account_id,
                    CASE
                        WHEN v_kyc.status = 'APPROVED' THEN 'APPROVED'
                        WHEN v_kyc.status = 'REJECTED' THEN 'REJECTED'
                        WHEN v_kyc.status = 'VIDEO_CALL_SCHEDULED' THEN 'IN_PROGRESS'
                        ELSE 'MANUAL_REVIEW'
                    END,
                    0.00,
                    v_kyc.reviewed_by,
                    v_kyc.reviewed_at,
                    COALESCE(v_kyc.admin_notes, v_kyc.rejection_reason, 'Migrated from legacy owner_kyc_applications'),
                    COALESCE(v_kyc.created_at, NOW()),
                    NOW()
                ) RETURNING id INTO v_kyc_case_id;

                -- If legacy store address exists, populate registered address
                IF v_kyc.store_address_line1 IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM public.owner_addresses
                    WHERE owner_id = v_owner_account_id AND address_type = 'REGISTERED' AND is_current = TRUE
                ) THEN
                    v_state_code := CASE UPPER(TRIM(COALESCE(v_kyc.store_state, '')))
                        WHEN 'JAMMU AND KASHMIR' THEN '01'
                        WHEN 'HIMACHAL PRADESH' THEN '02'
                        WHEN 'PUNJAB' THEN '03'
                        WHEN 'CHANDIGARH' THEN '04'
                        WHEN 'UTTARAKHAND' THEN '05'
                        WHEN 'HARYANA' THEN '06'
                        WHEN 'DELHI' THEN '07'
                        WHEN 'RAJASTHAN' THEN '08'
                        WHEN 'UTTAR PRADESH' THEN '09'
                        WHEN 'BIHAR' THEN '10'
                        WHEN 'SIKKIM' THEN '11'
                        WHEN 'ARUNACHAL PRADESH' THEN '12'
                        WHEN 'NAGALAND' THEN '13'
                        WHEN 'MANIPUR' THEN '14'
                        WHEN 'MIZORAM' THEN '15'
                        WHEN 'TRIPURA' THEN '16'
                        WHEN 'MEGHALAYA' THEN '17'
                        WHEN 'ASSAM' THEN '18'
                        WHEN 'WEST BENGAL' THEN '19'
                        WHEN 'JHARKHAND' THEN '20'
                        WHEN 'ODISHA' THEN '21'
                        WHEN 'CHHATTISGARH' THEN '22'
                        WHEN 'MADHYA PRADESH' THEN '23'
                        WHEN 'GUJARAT' THEN '24'
                        WHEN 'MAHARASHTRA' THEN '27'
                        WHEN 'ANDHRA PRADESH' THEN '28'
                        WHEN 'KARNATAKA' THEN '29'
                        WHEN 'GOA' THEN '30'
                        WHEN 'KERALA' THEN '32'
                        WHEN 'TAMIL NADU' THEN '33'
                        WHEN 'PUDUCHERRY' THEN '34'
                        WHEN 'TELANGANA' THEN '36'
                        WHEN 'ANDAMAN AND NICOBAR ISLANDS' THEN '35'
                        WHEN 'LADAKH' THEN '38'
                        ELSE '00'
                    END;

                    INSERT INTO public.owner_addresses (
                        id,
                        owner_id,
                        address_type,
                        is_current,
                        line1,
                        line2,
                        city,
                        state_code,
                        state_name,
                        postal_code,
                        country_code,
                        created_at,
                        updated_at
                    ) VALUES (
                        gen_random_uuid(),
                        v_owner_account_id,
                        'REGISTERED',
                        TRUE,
                        v_kyc.store_address_line1,
                        v_kyc.store_address_line2,
                        COALESCE(v_kyc.store_city, 'Unknown'),
                        v_state_code,
                        COALESCE(v_kyc.store_state, 'Unknown'),
                        COALESCE(NULLIF(v_kyc.store_pincode, ''), '000000'),
                        'IN',
                        NOW(),
                        NOW()
                    );
                END IF;
            END IF;
        END IF;

        -- Fallback: If no address was populated from KYC, check public.user_profiles
        IF NOT EXISTS (
            SELECT 1 FROM public.owner_addresses
            WHERE owner_id = v_owner_account_id AND address_type = 'REGISTERED' AND is_current = TRUE
        ) THEN
            SELECT * INTO v_profile FROM public.user_profiles WHERE user_id = v_owner.user_id;
            IF FOUND AND v_profile.address IS NOT NULL AND TRIM(v_profile.address) <> '' THEN
                v_state_code := CASE UPPER(TRIM(COALESCE(v_profile.state, '')))
                    WHEN 'DELHI' THEN '07'
                    WHEN 'MAHARASHTRA' THEN '27'
                    WHEN 'KARNATAKA' THEN '29'
                    WHEN 'TAMIL NADU' THEN '33'
                    WHEN 'TELANGANA' THEN '36'
                    WHEN 'HARYANA' THEN '06'
                    WHEN 'UTTAR PRADESH' THEN '09'
                    WHEN 'GUJARAT' THEN '24'
                    ELSE '00'
                END;

                INSERT INTO public.owner_addresses (
                    id,
                    owner_id,
                    address_type,
                    is_current,
                    line1,
                    line2,
                    city,
                    state_code,
                    state_name,
                    postal_code,
                    country_code,
                    created_at,
                    updated_at
                ) VALUES (
                    gen_random_uuid(),
                    v_owner_account_id,
                    'REGISTERED',
                    TRUE,
                    v_profile.address,
                    NULL,
                    COALESCE(v_profile.city, 'Unknown'),
                    v_state_code,
                    COALESCE(v_profile.state, 'Unknown'),
                    COALESCE(NULLIF(v_profile.pincode, ''), '000000'),
                    'IN',
                    NOW(),
                    NOW()
                );
            END IF;
        END IF;

        -- 4. Record audit event in owner_verification_events (Append-only)
        INSERT INTO public.owner_verification_events (
            id,
            owner_id,
            event_type,
            actor_type,
            actor_id,
            payload,
            created_at
        ) VALUES (
            gen_random_uuid(),
            v_owner_account_id,
            'BACKFILL_EXISTING_OWNER',
            'SYSTEM',
            NULL,
            jsonb_build_object(
                'migration', '20261007120001_phase1_backfill_existing_owners',
                'marketplace_status', 'REVIEW_REQUIRED',
                'user_id', v_owner.user_id,
                'email', v_owner.email
            ),
            NOW()
        );

        v_backfilled_count := v_backfilled_count + 1;
    END LOOP;

    RAISE NOTICE 'Phase 1 Backfill complete: % owner accounts processed with REVIEW_REQUIRED.', v_backfilled_count;
END $$;
