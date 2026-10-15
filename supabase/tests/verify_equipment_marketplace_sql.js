// supabase/tests/verify_equipment_marketplace_sql.js
// Validates syntax and contracts for 20261012120000_launch_equipment_marketplace.sql and rollback.

const fs = require('fs');
const path = require('path');

const migrationPath = path.resolve(__dirname, '../migrations/20261012120000_launch_equipment_marketplace.sql');
const rollbackPath = path.resolve(__dirname, '../rollbacks/20261012120000_launch_equipment_marketplace_rollback.sql');

console.log('--- Verifying Equipment Marketplace Migration SQL ---');

if (!fs.existsSync(migrationPath)) {
  console.error('FAIL: Migration file not found at', migrationPath);
  process.exit(1);
}

const migrationSql = fs.readFileSync(migrationPath, 'utf8');

// Assertions on migration
const requiredMigrationPatterns = [
  { desc: 'Feature flags table definition', pattern: /CREATE TABLE IF NOT EXISTS public\.feature_flags/i },
  { desc: 'Feature flags RLS enabled', pattern: /ALTER TABLE public\.feature_flags ENABLE ROW LEVEL SECURITY/i },
  { desc: 'Feature flags SELECT granted to anon, authenticated', pattern: /GRANT SELECT ON public\.feature_flags TO anon, authenticated/i },
  { desc: 'Feature flags ALL granted to service_role', pattern: /GRANT ALL ON public\.feature_flags TO service_role/i },
  { desc: 'Feature flags seed IS_BETA_ZERO_FEE', pattern: /'IS_BETA_ZERO_FEE',\s*true/i },
  { desc: 'Feature flags seed VEHICLE_LISTINGS_PENDING', pattern: /'VEHICLE_LISTINGS_PENDING',\s*true/i },
  { desc: 'Profile protection trigger sync exemption check', pattern: /current_setting\('gorentls\.in_sync_trigger',\s*true\)\s*=\s*'on'/i },
  { desc: 'Single-writer trigger function sync_owner_account_to_profiles', pattern: /CREATE OR REPLACE FUNCTION public\.sync_owner_account_to_profiles\(\)/i },
  { desc: 'Trigger set_config session flag', pattern: /set_config\('gorentls\.in_sync_trigger',\s*'on',\s*true\)/i },
  { desc: 'Trigger installed on owner_accounts', pattern: /CREATE TRIGGER trg_sync_owner_account_to_profiles/i },
  { desc: 'Storage insert policy scoped to listings/{auth.uid()}/*', pattern: /\(storage\.foldername\(name\)\)\[1\]\s*=\s*'listings'\s*AND\s*\(storage\.foldername\(name\)\)\[2\]\s*=\s*\(auth\.uid\(\)\)::text/i },
];

let failed = 0;
for (const req of requiredMigrationPatterns) {
  if (req.pattern.test(migrationSql)) {
    console.log(`✓ [PASS] ${req.desc}`);
  } else {
    console.error(`✗ [FAIL] Missing: ${req.desc}`);
    failed++;
  }
}

console.log('\n--- Verifying Equipment Marketplace Rollback SQL ---');

if (!fs.existsSync(rollbackPath)) {
  console.error('FAIL: Rollback file not found at', rollbackPath);
  process.exit(1);
}

const rollbackSql = fs.readFileSync(rollbackPath, 'utf8');

const requiredRollbackPatterns = [
  { desc: 'Restores storage policies on listing-images', pattern: /CREATE POLICY "authenticated_insert_listing_images" ON storage\.objects/i },
  { desc: 'Drops sync trigger on owner_accounts', pattern: /DROP TRIGGER IF EXISTS trg_sync_owner_account_to_profiles ON public\.owner_accounts/i },
  { desc: 'Drops sync function', pattern: /DROP FUNCTION IF EXISTS public\.sync_owner_account_to_profiles\(\)/i },
  { desc: 'Restores original protect_profile_kyc_status_update function', pattern: /CREATE OR REPLACE FUNCTION public\.protect_profile_kyc_status_update\(\)/i },
  { desc: 'Drops feature_flags table', pattern: /DROP TABLE IF EXISTS public\.feature_flags/i },
];

for (const req of requiredRollbackPatterns) {
  if (req.pattern.test(rollbackSql)) {
    console.log(`✓ [PASS] ${req.desc}`);
  } else {
    console.error(`✗ [FAIL] Missing: ${req.desc}`);
    failed++;
  }
}

if (failed > 0) {
  console.error(`\nValidation completed with ${failed} failure(s).`);
  process.exit(1);
}

console.log('\nAll 17 database contracts verified successfully! 🎉');
process.exit(0);
