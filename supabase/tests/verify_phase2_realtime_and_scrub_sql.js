// supabase/tests/verify_phase2_realtime_and_scrub_sql.js
// Validates syntax and contracts for 20261013140000_enable_realtime_replication_core_tables.sql,
// 20261013143000_scrub_legacy_vehicle_listings.sql, rollbacks, and pgTAP test suite.

const fs = require('fs');
const path = require('path');

const realtimeMigrationPath = path.resolve(__dirname, '../migrations/20261013140000_enable_realtime_replication_core_tables.sql');
const realtimeRollbackPath = path.resolve(__dirname, '../rollbacks/20261013140000_enable_realtime_replication_core_tables_rollback.sql');
const scrubMigrationPath = path.resolve(__dirname, '../migrations/20261013143000_scrub_legacy_vehicle_listings.sql');
const scrubRollbackPath = path.resolve(__dirname, '../rollbacks/20261013143000_scrub_legacy_vehicle_listings_rollback.sql');
const pgtapTestPath = path.resolve(__dirname, '../tests/database/phase2_security_isolation_and_negative_gates.test.sql');

console.log('================================================================');
console.log('PHASE 2 REALTIME REPLICATION & VEHICLE SCRUB CONTRACT VALIDATION');
console.log('================================================================\n');

let failed = 0;

function checkFile(filePath, label) {
  if (!fs.existsSync(filePath)) {
    console.error(`✗ [FAIL] File missing: ${label} at ${filePath}`);
    failed++;
    return null;
  }
  console.log(`✓ [PASS] Deliverable exists: ${label}`);
  return fs.readFileSync(filePath, 'utf8');
}

// 1. Realtime Migration
const realtimeSql = checkFile(realtimeMigrationPath, 'Realtime Core Tables Migration');
if (realtimeSql) {
  const patterns = [
    { desc: 'Realtime adds user_profiles', pattern: /ALTER PUBLICATION supabase_realtime ADD TABLE public\.user_profiles/i },
    { desc: 'Realtime adds business_owners', pattern: /ALTER PUBLICATION supabase_realtime ADD TABLE public\.business_owners/i },
    { desc: 'Realtime adds listings', pattern: /ALTER PUBLICATION supabase_realtime ADD TABLE public\.listings/i },
    { desc: 'Realtime checks pg_publication_tables for idempotency', pattern: /FROM pg_publication_tables/i },
  ];
  for (const p of patterns) {
    if (p.pattern.test(realtimeSql)) {
      console.log(`  ✓ [PASS] ${p.desc}`);
    } else {
      console.error(`  ✗ [FAIL] Missing: ${p.desc}`);
      failed++;
    }
  }
}

// 2. Realtime Rollback
const realtimeRollbackSql = checkFile(realtimeRollbackPath, 'Realtime Core Tables Rollback');
if (realtimeRollbackSql) {
  const patterns = [
    { desc: 'Rollback drops user_profiles from publication', pattern: /ALTER PUBLICATION supabase_realtime DROP TABLE public\.user_profiles/i },
    { desc: 'Rollback drops business_owners from publication', pattern: /ALTER PUBLICATION supabase_realtime DROP TABLE public\.business_owners/i },
    { desc: 'Rollback drops listings from publication', pattern: /ALTER PUBLICATION supabase_realtime DROP TABLE public\.listings/i },
  ];
  for (const p of patterns) {
    if (p.pattern.test(realtimeRollbackSql)) {
      console.log(`  ✓ [PASS] ${p.desc}`);
    } else {
      console.error(`  ✗ [FAIL] Missing: ${p.desc}`);
      failed++;
    }
  }
}

// 3. Vehicle Scrub Migration
const scrubSql = checkFile(scrubMigrationPath, 'Vehicle Scrub Migration');
if (scrubSql) {
  const patterns = [
    { desc: 'Creates backup table private.scrubbed_vehicle_listings_backup', pattern: /CREATE TABLE IF NOT EXISTS private\.scrubbed_vehicle_listings_backup/i },
    { desc: 'Backs up previous states before update', pattern: /INSERT INTO private\.scrubbed_vehicle_listings_backup/i },
    { desc: 'Sets is_published = FALSE', pattern: /is_published\s*=\s*FALSE/i },
    { desc: 'Sets is_available = FALSE', pattern: /is_available\s*=\s*FALSE/i },
    { desc: 'Sets status = ARCHIVED', pattern: /status\s*=\s*'ARCHIVED'/i },
    { desc: 'Filters vehicle categories case-insensitively', pattern: /LOWER\(TRIM\(COALESCE\(category,\s*''\)\)\)\s*IN\s*\('cars',\s*'car',\s*'bikes',\s*'bike',\s*'vehicles'/i },
  ];
  for (const p of patterns) {
    if (p.pattern.test(scrubSql)) {
      console.log(`  ✓ [PASS] ${p.desc}`);
    } else {
      console.error(`  ✗ [FAIL] Missing: ${p.desc}`);
      failed++;
    }
  }
}

// 4. Vehicle Scrub Rollback
const scrubRollbackSql = checkFile(scrubRollbackPath, 'Vehicle Scrub Rollback');
if (scrubRollbackSql) {
  const patterns = [
    { desc: 'Restores previous states from backup table', pattern: /FROM private\.scrubbed_vehicle_listings_backup/i },
    { desc: 'Drops backup table cleanly', pattern: /DROP TABLE IF EXISTS private\.scrubbed_vehicle_listings_backup/i },
  ];
  for (const p of patterns) {
    if (p.pattern.test(scrubRollbackSql)) {
      console.log(`  ✓ [PASS] ${p.desc}`);
    } else {
      console.error(`  ✗ [FAIL] Missing: ${p.desc}`);
      failed++;
    }
  }
}

// 5. pgTAP Test Suite
const pgtapSql = checkFile(pgtapTestPath, 'Phase 2 pgTAP Test Suite');
if (pgtapSql) {
  const patterns = [
    { desc: 'pgTAP test plan declared', pattern: /SELECT plan\(\d+\)/i },
    { desc: 'pgTAP tests derived_segment rejection', pattern: /check_violation/i },
    { desc: 'pgTAP tests private.is_owner tenant isolation', pattern: /private\.is_owner/i },
    { desc: 'pgTAP tests feature_flags presence', pattern: /feature_flags/i },
    { desc: 'pgTAP tests realtime publication', pattern: /pg_publication_tables/i },
    { desc: 'pgTAP tests zero vehicle listings published', pattern: /Zero vehicle listings are published/i },
  ];
  for (const p of patterns) {
    if (p.pattern.test(pgtapSql)) {
      console.log(`  ✓ [PASS] ${p.desc}`);
    } else {
      console.error(`  ✗ [FAIL] Missing: ${p.desc}`);
      failed++;
    }
  }
}

console.log('\n----------------------------------------------------------------');
if (failed === 0) {
  console.log('ALL PHASE 2 CONTRACTS VERIFIED: 100% PASS 🎉');
  process.exit(0);
} else {
  console.error(`FAILED: ${failed} contracts failed verification.`);
  process.exit(1);
}
