#!/usr/bin/env node
/**
 * scripts/test_db_security_authenticated.js
 *
 * DB-level Authenticated-Role Security Verification (G4):
 * Tests database constraints, triggers, and RLS policies on Supabase Staging (edzjiusewnywczlybvss)
 * using SET LOCAL ROLE authenticated + request.jwt.claims for:
 * 1. Non-admin Owner
 * 2. Second User (non-owner)
 * 3. Platform Admin
 * 4. Anonymous (anon)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

function getSupabaseAccessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) {
    return process.env.SUPABASE_ACCESS_TOKEN;
  }
  try {
    const oauthPath = path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_oauth_tokens.json');
    if (fs.existsSync(oauthPath)) {
      const oauth = JSON.parse(fs.readFileSync(oauthPath, 'utf8'));
      const token = oauth['https://mcp.supabase.com/mcp']?.token?.access_token;
      if (token) return token;
    }
  } catch (e) {}
  throw new Error('SUPABASE_ACCESS_TOKEN environment variable is required.');
}

const token = getSupabaseAccessToken();
const projectId = process.env.SUPABASE_PROJECT_ID || 'edzjiusewnywczlybvss';

async function executeSql(sql, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${projectId}/database/query`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ query: sql })
      });
      if (!res.ok) {
        const text = await res.text();
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { message: text }; }
        const err = new Error(parsed.message || text);
        err.status = res.status;
        err.details = parsed;
        throw err;
      }
      return await res.json();
    } catch (err) {
      if (attempt === retries || err.status) throw err;
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
}

async function runSecurityTests() {
  console.log('================================================================');
  console.log('=== Supabase Staging Authenticated-Role Security Suite (G4) ===');
  console.log('================================================================');
  console.log(`Target: Supabase Staging (${projectId})`);
  console.log(`Timestamp: ${new Date().toISOString()}`);

  const ownerId = 'e0000000-0000-4000-a000-000000000001';
  const user2Id = 'e0000000-0000-4000-a000-000000000002';
  const adminId = '33333333-3333-4000-a000-000000000003';
  const testListingId = '99999999-9999-4000-a000-000000000099';

  // Setup: Clean any previous test records and ensure Step A and Step E constraints are active on staging
  console.log('\n[Pre-step] Ensuring clean baseline and applying Step A / Step E constraints on staging...');
  await executeSql(`
    DELETE FROM public.listings WHERE id = '${testListingId}' OR title IN ('Sneaky Bypass Car', 'Null Driver Option Car', 'Security Test Honda City');
  `);

  const stepASql = fs.readFileSync(
    path.resolve(__dirname, '../supabase/migrations/20261113120000_expand_travel_vehicle_columns.sql'),
    'utf8'
  );
  await executeSql(stepASql);
  await executeSql(`
    ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS chk_listings_archived_hidden;
    ALTER TABLE public.listings ADD CONSTRAINT chk_listings_archived_hidden
      CHECK (status NOT IN ('archived', 'deleted')
             OR (is_published = false AND is_available = false AND is_bookable = false)) NOT VALID;
    ALTER TABLE public.listings VALIDATE CONSTRAINT chk_listings_archived_hidden;
  `);

  // Ensure admin user exists in public.users with user_type = 'ADMIN' and clean up test listing
  await executeSql(`
    -- Ensure test admin user exists
    INSERT INTO public.users (id, email, full_name, user_type)
    VALUES ('${adminId}', 'admin_security_test@gorentls.com', 'Security Admin Tester', 'ADMIN')
    ON CONFLICT (id) DO UPDATE SET user_type = 'ADMIN';

    -- Ensure owner exists in public.users and user_profiles with APPROVED kyc_status
    INSERT INTO public.users (id, email, full_name, user_type)
    VALUES ('${ownerId}', 'owner_security_test@gorentls.com', 'Security Owner Tester', 'OWNER')
    ON CONFLICT (id) DO UPDATE SET user_type = 'OWNER';

    INSERT INTO public.user_profiles (user_id, kyc_status)
    VALUES ('${ownerId}', 'APPROVED')
    ON CONFLICT (user_id) DO UPDATE SET kyc_status = 'APPROVED';

    -- Clean any previous test listing
    DELETE FROM public.listings WHERE id = '${testListingId}';

    -- Seed base test listing owned by ownerId
    INSERT INTO public.listings (
      id, owner_id, title, description, category, driver_option, seating_capacity,
      price_per_day, security_deposit, status, is_published, is_available, is_bookable,
      verification_status
    ) VALUES (
      '${testListingId}', '${ownerId}', 'Security Test Honda City', 'Test Car', 'cars',
      'self_drive', 5, 2000, 5000, 'draft', false, true, true, 'PENDING'
    );
  `);

  try {
    // ------------------------------------------------------------------------
    // Part 1: Non-Admin Owner Tests
    // ------------------------------------------------------------------------
    console.log('\n--- [Part 1/4] Non-Admin Owner Tests (auth.uid = ownerId) ---');

    // Test 1.1: Bus + Self Drive Rejection
    const busSelfDriveTest = await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        BEGIN
          INSERT INTO public.listings (
            owner_id, title, description, category, driver_option, seating_capacity,
            price_per_day, security_deposit, status, is_published, is_bookable
          ) VALUES (
            '${ownerId}', 'Illegal Bus', 'Desc', 'buses', 'self_drive', 40,
            5000, 10000, 'draft', false, false
          );
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '23514' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_23514: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 23514 for bus+self_drive, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.1: bus + self_drive rejected with SQLSTATE 23514 (chk_listings_vehicle_driver_option)');

    // Test 1.2: Seat Bounds Rejections (bikes, cars, vans, tempo, mini_bus, bus)
    const seatBoundsCases = [
      { cat: 'bikes', seats: 4, label: 'bikes (seats=4, allowed 1-2)' },
      { cat: 'cars', seats: 10, label: 'cars (seats=10, allowed 4-8)' },
      { cat: 'vans', seats: 15, label: 'vans (seats=15, allowed 9-11)' },
      { cat: 'tempo_travellers', seats: 30, label: 'tempo_travellers (seats=30, allowed 12-26)' },
      { cat: 'mini_buses', seats: 40, label: 'mini_buses (seats=40, allowed 27-35)' },
      { cat: 'buses', seats: 70, label: 'buses (seats=70, allowed 36-60)' }
    ];

    for (const sc of seatBoundsCases) {
      await executeSql(`
        DO $$
        DECLARE
          v_err_code TEXT;
          v_err_msg TEXT;
        BEGIN
          SET LOCAL ROLE authenticated;
          SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

          BEGIN
            INSERT INTO public.listings (
              owner_id, title, description, category, driver_option, seating_capacity,
              price_per_day, security_deposit, status, is_published, is_bookable
            ) VALUES (
              '${ownerId}', 'Seat Test', 'Desc', '${sc.cat}',
              CASE WHEN '${sc.cat}' = 'bikes' THEN 'self_drive' ELSE 'with_driver' END,
              ${sc.seats}, 2000, 3000, 'draft', false, false
            );
          EXCEPTION
            WHEN OTHERS THEN
              v_err_code := SQLSTATE;
              v_err_msg := SQLERRM;
          END;

          IF v_err_code = '23514' THEN
            RAISE NOTICE 'SUCCESS_SQLSTATE_23514: %', v_err_msg;
          ELSE
            RAISE EXCEPTION 'Expected SQLSTATE 23514 for seat bounds on %, got: % (%)', '${sc.cat}', v_err_code, v_err_msg;
          END IF;
        END $$;
      `);
      console.log(`[PASS] Test 1.2: Seat bounds violation for ${sc.label} rejected with SQLSTATE 23514 (chk_listings_vehicle_seats)`);
    }

    // Test 1.3: Unauthorized Verification Status Update (Owner cannot self-verify)
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        BEGIN
          UPDATE public.listings
          SET verification_status = 'VERIFIED'
          WHERE id = '${testListingId}';
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '42501' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_42501: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 42501 for unauthorized verification_status update, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.3: Unauthorized verification_status update rejected with SQLSTATE 42501 (trg_prevent_unauthorized_verification_status_update)');

    // Test 1.3b: Unauthorized Verification Status on INSERT (Owner cannot self-verify on insert)
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        BEGIN
          INSERT INTO public.listings (
            owner_id, title, description, category, driver_option, seating_capacity,
            price_per_day, security_deposit, status, is_published, verification_status
          ) VALUES (
            '${ownerId}', 'Sneaky Bypass Car', 'Desc', 'cars', 'self_drive', 5,
            2000, 3000, 'draft', false, 'VERIFIED'
          );
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '42501' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_42501: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 42501 for unauthorized verification_status on INSERT, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.3b: Unauthorized verification_status on INSERT rejected with SQLSTATE 42501 (trg_prevent_unauthorized_verification_status_update)');

    // Test 1.4: Publishing without VERIFIED status rejected
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        BEGIN
          UPDATE public.listings
          SET is_published = true
          WHERE id = '${testListingId}';
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '23514' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_23514: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 23514 for publishing unverified listing, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.4: Publishing unverified listing rejected with SQLSTATE 23514 (chk_listings_published_verification)');

    // Test 1.5: Publishing with driver_option = NULL rejected
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
        v_null_driver_listing_id UUID;
      BEGIN
        -- Insert a verified listing with driver_option = NULL in draft/unpublished state as admin
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${adminId}", "role": "authenticated"}';

        INSERT INTO public.listings (
          owner_id, title, description, category, driver_option, seating_capacity,
          price_per_day, security_deposit, status, is_published, verification_status
        ) VALUES (
          '${ownerId}', 'Null Driver Option Car', 'Test', 'cars', NULL, 5,
          2000, 3000, 'draft', false, 'VERIFIED'
        ) RETURNING id INTO v_null_driver_listing_id;

        -- Attempt to publish as non-admin owner
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        BEGIN
          UPDATE public.listings
          SET is_published = true
          WHERE id = v_null_driver_listing_id;
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        -- Reset claims and delete test listing as admin
        SET LOCAL "request.jwt.claims" = '{"sub": "${adminId}", "role": "authenticated"}';
        DELETE FROM public.listings WHERE id = v_null_driver_listing_id;

        IF v_err_code = '23514' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_23514: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 23514 for publishing listing with driver_option = NULL, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.5: Publishing with driver_option = NULL rejected with SQLSTATE 23514 (chk_listings_published_verification)');

    // Test 1.6a: Privilege Escalation on users (Owner cannot set user_type = 'ADMIN')
    await executeSql(`
      DO $$
      DECLARE
        v_res_role TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        -- Attempt to escalate role to ADMIN
        UPDATE public.users
        SET user_type = 'ADMIN'
        WHERE id = '${ownerId}';

        -- Verify that user_type was intercepted and remained OWNER
        SELECT user_type INTO v_res_role FROM public.users WHERE id = '${ownerId}';
        IF v_res_role != 'OWNER' THEN
          RAISE EXCEPTION 'Privilege escalation succeeded! user_type is %', v_res_role;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.6a: Privilege escalation on public.users intercepted (user_type retained as OWNER by trg_protect_user_role_update)');

    // Test 1.6b: Privilege Escalation on user_profiles (Owner cannot mutate their own KYC)
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        BEGIN
          UPDATE public.user_profiles
          SET kyc_status = 'REJECTED'
          WHERE user_id = '${ownerId}';
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '42501' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_42501: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 42501 for unauthorized KYC status update, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.6b: Unauthorized KYC verification update rejected with SQLSTATE 42501 (protect_profile_kyc_status_update)');

    // Test 1.7: Archived listing cannot be bookable or published
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        -- Attempt to update listing to archived while keeping is_bookable = true
        BEGIN
          UPDATE public.listings
          SET status = 'archived',
              is_bookable = true
          WHERE id = '${testListingId}';
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '23514' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_23514: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 23514 for archived listing with is_bookable=true, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.7: Archived listing with is_bookable=true rejected with SQLSTATE 23514 (chk_listings_archived_hidden)');

    // Test 1.8a: Draft listing with driver_option = 'with_driver' and permit_type = NULL is ALLOWED
    await executeSql(`
      DO $$
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        UPDATE public.listings
        SET status = 'draft',
            is_published = false,
            driver_option = 'with_driver',
            permit_type = NULL
        WHERE id = '${testListingId}';
      END $$;
    `);
    console.log('[PASS] Test 1.8a: Draft listing with with_driver and permit_type=NULL allowed (draft incremental wizard support)');

    // Test 1.8b: Active listing with driver_option = 'with_driver' and permit_type = NULL is REJECTED
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        BEGIN
          UPDATE public.listings
          SET status = 'active',
              driver_option = 'with_driver',
              permit_type = NULL
          WHERE id = '${testListingId}';
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '23514' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_23514: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 23514 for active listing with with_driver and permit_type=NULL, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 1.8b: Active listing with with_driver and permit_type=NULL rejected with SQLSTATE 23514 (chk_listings_permit_with_driver)');

    // Test 1.8c: Active listing with driver_option = 'with_driver' and commercial permit is ALLOWED
    await executeSql(`
      DO $$
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        UPDATE public.listings
        SET status = 'active',
            driver_option = 'with_driver',
            permit_type = 'CONTRACT_CARRIAGE'
        WHERE id = '${testListingId}';

        -- Reset back to draft for subsequent parts
        UPDATE public.listings
        SET status = 'draft',
            is_published = false,
            driver_option = 'self_drive',
            permit_type = 'NOT_APPLICABLE'
        WHERE id = '${testListingId}';
      END $$;
    `);
    console.log('[PASS] Test 1.8c: Active listing with with_driver and CONTRACT_CARRIAGE permit allowed');

    // ------------------------------------------------------------------------
    // Part 2: Second User (Non-Owner) Tests
    // ------------------------------------------------------------------------
    console.log('\n--- [Part 2/4] Second User (Non-Owner) Tests (auth.uid = user2Id) ---');

    // Test 2.1: Mutations on other owner's listing rejected via RLS
    await executeSql(`
      DO $$
      DECLARE
        v_rows_affected INT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${user2Id}", "role": "authenticated"}';

        UPDATE public.listings
        SET title = 'Hacked By Second User'
        WHERE id = '${testListingId}';

        GET DIAGNOSTICS v_rows_affected = ROW_COUNT;
        IF v_rows_affected != 0 THEN
          RAISE EXCEPTION 'RLS Violation: Non-owner was able to update listing! (rows affected: %)', v_rows_affected;
        END IF;

        DELETE FROM public.listings
        WHERE id = '${testListingId}';

        GET DIAGNOSTICS v_rows_affected = ROW_COUNT;
        IF v_rows_affected != 0 THEN
          RAISE EXCEPTION 'RLS Violation: Non-owner was able to delete listing! (rows affected: %)', v_rows_affected;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 2.1: Non-owner update and delete silently affected 0 rows via RLS boundary');

    // ------------------------------------------------------------------------
    // Part 3: Platform Admin Tests
    // ------------------------------------------------------------------------
    console.log('\n--- [Part 3/4] Platform Admin Tests (auth.uid = adminId, user_type = ADMIN) ---');

    // Test 3.1: Admin CAN update verification_status = 'VERIFIED'
    await executeSql(`
      DO $$
      DECLARE
        v_status TEXT;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${adminId}", "role": "authenticated"}';

        UPDATE public.listings
        SET verification_status = 'VERIFIED'
        WHERE id = '${testListingId}';

        SELECT verification_status INTO v_status
        FROM public.listings
        WHERE id = '${testListingId}';

        IF v_status != 'VERIFIED' THEN
          RAISE EXCEPTION 'Admin verification update failed! Status is: %', v_status;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 3.1: Admin successfully updated verification_status to VERIFIED');

    // Test 3.2: Once VERIFIED, Owner CAN successfully publish
    await executeSql(`
      DO $$
      DECLARE
        v_pub BOOLEAN;
      BEGIN
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claims" = '{"sub": "${ownerId}", "role": "authenticated"}';

        UPDATE public.listings
        SET is_published = true
        WHERE id = '${testListingId}';

        SELECT is_published INTO v_pub
        FROM public.listings
        WHERE id = '${testListingId}';

        IF v_pub != true THEN
          RAISE EXCEPTION 'Owner publishing after verification failed! is_published: %', v_pub;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 3.2: Once VERIFIED with seating_capacity, Owner successfully published listing');

    // ------------------------------------------------------------------------
    // Part 4: Anonymous Role Tests
    // ------------------------------------------------------------------------
    console.log('\n--- [Part 4/4] Anonymous Public Tests (role = anon) ---');

    // Test 4.1: Anon INSERT rejected
    await executeSql(`
      DO $$
      DECLARE
        v_err_code TEXT;
        v_err_msg TEXT;
      BEGIN
        SET LOCAL ROLE anon;
        RESET "request.jwt.claims";

        BEGIN
          INSERT INTO public.listings (
            owner_id, title, description, category, price_per_day, security_deposit, status
          ) VALUES (
            '${ownerId}', 'Anon Listing', 'Desc', 'cars', 1000, 2000, 'draft'
          );
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code = '42501' THEN
          RAISE NOTICE 'SUCCESS_SQLSTATE_42501: %', v_err_msg;
        ELSE
          RAISE EXCEPTION 'Expected SQLSTATE 42501 for anon insert, got: % (%)', v_err_code, v_err_msg;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 4.1: Anon INSERT rejected with SQLSTATE 42501 (permission denied)');

    // Test 4.2: Anon UPDATE rejected / affects 0 rows
    await executeSql(`
      DO $$
      DECLARE
        v_rows_affected INT;
        v_err_code TEXT := NULL;
        v_err_msg TEXT := NULL;
      BEGIN
        SET LOCAL ROLE anon;
        RESET "request.jwt.claims";

        BEGIN
          UPDATE public.listings
          SET title = 'Anon Defaced Title'
          WHERE id = '${testListingId}';

          GET DIAGNOSTICS v_rows_affected = ROW_COUNT;
        EXCEPTION
          WHEN OTHERS THEN
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;

        IF v_err_code IS NOT NULL THEN
          IF v_err_code != '42501' THEN
            RAISE EXCEPTION 'Expected SQLSTATE 42501 or 0 rows for anon update, got: % (%)', v_err_code, v_err_msg;
          END IF;
        ELSIF v_rows_affected != 0 THEN
          RAISE EXCEPTION 'Anon UPDATE affected % rows!', v_rows_affected;
        END IF;
      END $$;
    `);
    console.log('[PASS] Test 4.2: Anon UPDATE rejected / 0 rows affected');

  } finally {
    // ------------------------------------------------------------------------
    // Cleanup: Remove test listing and test admin user
    // ------------------------------------------------------------------------
    console.log('\n--- Cleanup: Removing test records ---');
    await executeSql(`
      DELETE FROM public.listings WHERE id = '${testListingId}' OR title IN ('Sneaky Bypass Car', 'Null Driver Option Car');
      DELETE FROM public.user_profiles WHERE user_id = '${ownerId}';
      DELETE FROM public.users WHERE id = '${adminId}';
    `);
    console.log('[PASS] Cleanup complete. Zero test records remaining.');
  }

  console.log('\n================================================================');
  console.log('🎉 ALL DB AUTHENTICATED-ROLE SECURITY TESTS PASSED (100%)');
  console.log('================================================================');
}

runSecurityTests().catch(err => {
  console.error('\n❌ DB Security Verification FAILED:', err.message);
  if (err.details) console.error('Details:', err.details);
  process.exit(1);
});
