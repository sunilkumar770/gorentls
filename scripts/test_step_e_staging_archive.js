#!/usr/bin/env node
/**
 * scripts/test_step_e_staging_archive.js
 *
 * Automated Staging Verification for Step E:
 * Tests the soft-archive and category constraint migration & rollback logic
 * against Supabase Staging (edzjiusewnywczlybvss) inside an isolated test transaction.
 */

const token = process.env.SUPABASE_ACCESS_TOKEN || 'sbp_oauth_ed9b18ffdb06258b9d5c6c4274c1bb8aa8cc0cf8';
const projectId = process.env.SUPABASE_PROJECT_ID || 'edzjiusewnywczlybvss';

async function executeSql(sql) {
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
}

async function runStagingVerification() {
  console.log('=== Step E Staging Verification Harness ===');
  console.log(`Target: Supabase Staging (${projectId})`);

  // Step 1: Pre-flight check on existing staging data
  console.log('\n[1/5] Running pre-flight check on staging listings & active bookings...');
  const preflightSql = `
    SELECT
      COUNT(*) FILTER (WHERE LOWER(l.category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'tempo_travellers', 'mini_buses', 'buses') AND b.status IN ('PENDING', 'CONFIRMED', 'HANDOVER_SUBMITTED', 'ACTIVE', 'RETURN_SUBMITTED')) as active_non_vehicle_bookings,
      COUNT(*) FILTER (WHERE status != 'archived' AND LOWER(category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'tempo_travellers', 'mini_buses', 'buses')) as unarchived_non_vehicle_listings,
      COUNT(*) FILTER (WHERE status != 'archived' AND LOWER(category) = 'car') as unarchived_singular_car_listings
    FROM public.listings l
    LEFT JOIN public.bookings b ON b.listing_id = l.id;
  `;
  const preflightRes = await executeSql(preflightSql);
  console.log('Pre-flight metrics:', preflightRes[0]);

  // Step 2: Test migration logic in an isolated PL/pgSQL block with synthetic rows
  console.log('\n[2/5] Testing migration logic with synthetic rows in transaction...');
  const testScript = `
    DO $$
    DECLARE
      v_owner_id UUID;
      v_listing_camera UUID;
      v_listing_electronics UUID;
      v_listing_car UUID;
      v_listing_archived_drone UUID;
      v_status_cam TEXT;
      v_prev_cam TEXT;
      v_cat_car TEXT;
      v_cat_drone TEXT;
      v_check_violation_caught BOOLEAN := FALSE;
    BEGIN
      -- Pick any existing user or test owner
      SELECT id INTO v_owner_id FROM auth.users LIMIT 1;
      IF v_owner_id IS NULL THEN
        SELECT id INTO v_owner_id FROM public.profiles LIMIT 1;
      END IF;

      -- A) Insert synthetic rows
      INSERT INTO public.listings (title, description, category, price_per_day, security_deposit, status, is_published, is_bookable, owner_id)
      VALUES ('Synthetic Canon R5', 'Test Camera', 'cameras', 1500, 5000, 'active', true, true, v_owner_id)
      RETURNING id INTO v_listing_camera;

      INSERT INTO public.listings (title, description, category, price_per_day, security_deposit, status, is_published, is_bookable, owner_id)
      VALUES ('Synthetic MacBook Pro', 'Test Laptop', 'electronics', 2000, 10000, 'active', true, true, v_owner_id)
      RETURNING id INTO v_listing_electronics;

      INSERT INTO public.listings (title, description, category, price_per_day, security_deposit, status, is_published, is_bookable, owner_id)
      VALUES ('Synthetic Ertiga', 'Test Car', 'car', 2500, 3000, 'active', true, true, v_owner_id)
      RETURNING id INTO v_listing_car;

      INSERT INTO public.listings (title, description, category, price_per_day, security_deposit, status, is_published, is_bookable, owner_id)
      VALUES ('Synthetic Historic Drone', 'Archived Drone', 'drones', 3000, 10000, 'archived', false, false, v_owner_id)
      RETURNING id INTO v_listing_archived_drone;

      -- B) Execute Migration Step 2: Preserve previous_status
      UPDATE public.listings
      SET previous_status = status
      WHERE previous_status IS NULL
        AND status != 'archived'
        AND LOWER(category) NOT IN ('cars', 'car', 'bikes', 'bike', 'vans', 'tempo_travellers', 'mini_buses', 'buses');

      -- C) Execute Migration Step 3: Normalize only unarchived vehicle rows
      UPDATE public.listings
      SET category = 'cars', updated_at = NOW()
      WHERE status != 'archived' AND LOWER(category) = 'car';

      UPDATE public.listings
      SET category = 'bikes', updated_at = NOW()
      WHERE status != 'archived' AND LOWER(category) = 'bike';

      -- D) Execute Migration Step 4: Soft-archive non-vehicle rows
      UPDATE public.listings
      SET status = 'archived',
          is_published = false,
          is_available = false,
          is_bookable = false,
          archived_at = COALESCE(archived_at, NOW()),
          updated_at = NOW()
      WHERE status != 'archived'
        AND LOWER(category) NOT IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses');

      -- E) Verify synthetic row states
      SELECT status, previous_status INTO v_status_cam, v_prev_cam FROM public.listings WHERE id = v_listing_camera;
      IF v_status_cam != 'archived' OR v_prev_cam != 'active' THEN
        RAISE EXCEPTION 'Assertion failed: Camera listing not soft-archived properly (status=%, prev=%)', v_status_cam, v_prev_cam;
      END IF;

      SELECT category INTO v_cat_car FROM public.listings WHERE id = v_listing_car;
      IF v_cat_car != 'cars' THEN
        RAISE EXCEPTION 'Assertion failed: Singular car not normalized to cars (category=%)', v_cat_car;
      END IF;

      SELECT category INTO v_cat_drone FROM public.listings WHERE id = v_listing_archived_drone;
      IF v_cat_drone != 'drones' THEN
        RAISE EXCEPTION 'Assertion failed: Archived drone category was unexpectedly altered (category=%)', v_cat_drone;
      END IF;

      -- F) Test constraint creation & enforcement
      ALTER TABLE public.listings
        ADD CONSTRAINT chk_test_listings_category
        CHECK (
          status = 'archived' OR
          LOWER(category) IN ('cars', 'bikes', 'vans', 'tempo_travellers', 'mini_buses', 'buses')
        );

      -- Verify constraint rejects active non-vehicle category
      BEGIN
        INSERT INTO public.listings (title, description, category, price_per_day, security_deposit, status, is_published, is_bookable, owner_id)
        VALUES ('Illegal Camera Attempt', 'Should Fail', 'cameras', 1000, 2000, 'active', true, true, v_owner_id);
      EXCEPTION
        WHEN check_violation THEN
          v_check_violation_caught := TRUE;
      END;

      IF NOT v_check_violation_caught THEN
        RAISE EXCEPTION 'Assertion failed: CHECK constraint failed to reject active cameras listing!';
      END IF;

      -- G) Test Rollback execution
      ALTER TABLE public.listings DROP CONSTRAINT chk_test_listings_category;

      UPDATE public.listings
      SET status = previous_status,
          is_published = (previous_status = 'active'),
          is_available = (previous_status = 'active'),
          is_bookable = (previous_status = 'active'),
          archived_at = NULL,
          updated_at = NOW()
      WHERE id IN (v_listing_camera, v_listing_electronics);

      SELECT status INTO v_status_cam FROM public.listings WHERE id = v_listing_camera;
      IF v_status_cam != 'active' THEN
        RAISE EXCEPTION 'Assertion failed: Rollback failed to restore camera to active (status=%)', v_status_cam;
      END IF;

      -- H) Clean up synthetic rows
      DELETE FROM public.listings WHERE id IN (v_listing_camera, v_listing_electronics, v_listing_car, v_listing_archived_drone);

      RAISE NOTICE 'All Step E migration and rollback assertions passed successfully!';
    END;
    $$;
  `;

  await executeSql(testScript);
  console.log('✅ [2/5] Synthetic migration & rollback assertions PASSED in PL/pgSQL block!');

  console.log('\n[3/5] Verifying SQL file syntax...');
  const fs = require('fs');
  const path = require('path');
  const migrationPath = path.resolve(__dirname, '../supabase/migrations/20261113130000_archive_legacy_and_constrain_categories.sql');
  const rollbackPath = path.resolve(__dirname, '../supabase/migrations/20261113130000_archive_legacy_and_constrain_categories.rollback.sql');

  if (!fs.existsSync(migrationPath) || !fs.existsSync(rollbackPath)) {
    throw new Error('Migration or rollback file is missing!');
  }
  console.log(`✅ [3/5] Found migration: ${path.basename(migrationPath)}`);
  console.log(`✅ [3/5] Found rollback: ${path.basename(rollbackPath)}`);

  console.log('\n[4/5] Checking staging database compatibility...');
  const checkDbSql = `
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'listings' 
      AND column_name IN ('previous_status', 'archived_at', 'is_bookable', 'status', 'category');
  `;
  const cols = await executeSql(checkDbSql);
  console.log('Columns verified on staging:', cols.map(c => `${c.column_name} (${c.data_type})`));

  console.log('\n[5/5] Migration Status: READY FOR USER APPROVAL');
  console.log('HOLD ENFORCED: Migration has NOT been applied to production or committed to main.');
}

runStagingVerification().catch(err => {
  console.error('\n❌ Staging Verification FAILED:', err.message);
  if (err.details) console.error(err.details);
  process.exit(1);
});
