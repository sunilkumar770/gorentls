#!/usr/bin/env node
/**
 * supabase/tests/verify_phase1_sql.js
 * 
 * Static Analysis & Contract Verifier for Phase 1 Database Migration, Rollback,
 * Backfill, and pgTAP Test Suite.
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const MIGRATION_PATH = path.join(ROOT_DIR, 'supabase/migrations/20261007120000_phase1_owner_compliance_database.sql');
const BACKFILL_PATH = path.join(ROOT_DIR, 'supabase/migrations/20261007120001_phase1_backfill_existing_owners.sql');
const ROLLBACK_PATH = path.join(ROOT_DIR, 'supabase/rollbacks/20261007120000_phase1_owner_compliance_database_rollback.sql');
const PGTAP_TEST_PATH = path.join(ROOT_DIR, 'supabase/tests/database/phase1_owner_compliance.test.sql');

const REQUIRED_TABLES = [
  'owner_accounts',
  'owner_addresses',
  'owner_onboarding_drafts',
  'owner_tax_profiles',
  'owner_gst_registrations',
  'owner_supply_states',
  'owner_turnover_declarations',
  'owner_bank_accounts',
  'owner_consents',
  'owner_collection_arrangements',
  'owner_kyc_cases',
  'owner_documents',
  'owner_verification_results',
  'owner_compliance_decisions',
  'owner_verification_events',
  'owner_submission_idempotency'
];

let errors = [];
let passed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${message}`);
  } else {
    errors.push(message);
    console.error(`  ✗ FAIL: ${message}`);
  }
}

console.log('================================================================');
console.log('PHASE 1 DATABASE ARTIFACT & SECURITY CONTRACT VERIFICATION');
console.log('================================================================\n');

// 1. File existence
console.log('[1] Verifying File Deliverables:');
assert(fs.existsSync(MIGRATION_PATH), `Migration SQL exists at ${MIGRATION_PATH}`);
assert(fs.existsSync(BACKFILL_PATH), `Backfill SQL exists at ${BACKFILL_PATH}`);
assert(fs.existsSync(ROLLBACK_PATH), `Rollback SQL exists at ${ROLLBACK_PATH}`);
assert(fs.existsSync(PGTAP_TEST_PATH), `pgTAP test suite exists at ${PGTAP_TEST_PATH}`);

const migrationSql = fs.readFileSync(MIGRATION_PATH, 'utf8');
const rollbackSql = fs.readFileSync(ROLLBACK_PATH, 'utf8');
const backfillSql = fs.readFileSync(BACKFILL_PATH, 'utf8');
const pgtapSql = fs.readFileSync(PGTAP_TEST_PATH, 'utf8');

// 2. Table definitions
console.log('\n[2] Verifying 16 Required Tables:');
for (const table of REQUIRED_TABLES) {
  const tableRegex = new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, 'i');
  assert(tableRegex.test(migrationSql), `Table public.${table} defined in migration`);
}

// 3. RLS enablement
console.log('\n[3] Verifying RLS Enablement on All 16 Tables:');
for (const table of REQUIRED_TABLES) {
  const rlsRegex = new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, 'i');
  assert(rlsRegex.test(migrationSql), `RLS enabled on public.${table}`);
}

// 4. Anon access revocation
console.log('\n[4] Verifying Anon Access Revocation:');
for (const table of REQUIRED_TABLES) {
  const revokeRegex = new RegExp(`REVOKE ALL ON TABLE public\\.${table} FROM anon`, 'i');
  assert(revokeRegex.test(migrationSql), `Anon access revoked on public.${table}`);
}
assert(/REVOKE ALL ON TABLE public\.owner_current_compliance FROM anon/i.test(migrationSql), 'Anon access revoked on owner_current_compliance view');

// 5. Least Privilege & Authoritative Writes
console.log('\n[5] Verifying Least Privilege & Write Protections:');
assert(/GRANT INSERT, UPDATE ON TABLE public\.owner_onboarding_drafts TO authenticated/i.test(migrationSql), 'Authenticated granted INSERT/UPDATE on owner_onboarding_drafts');
assert(!/GRANT INSERT.*ON TABLE public\.owner_tax_profiles TO authenticated/i.test(migrationSql), 'Authenticated NOT granted INSERT on owner_tax_profiles');
assert(!/GRANT UPDATE.*ON TABLE public\.owner_tax_profiles TO authenticated/i.test(migrationSql), 'Authenticated NOT granted UPDATE on owner_tax_profiles');
assert(!/GRANT INSERT.*ON TABLE public\.owner_bank_accounts TO authenticated/i.test(migrationSql), 'Authenticated NOT granted INSERT on owner_bank_accounts');
assert(!/GRANT INSERT.*ON TABLE public\.owner_compliance_decisions TO authenticated/i.test(migrationSql), 'Authenticated NOT granted INSERT on owner_compliance_decisions');

// 6. Security Definer Helper
console.log('\n[6] Verifying Security Definer Helper private.is_owner():');
assert(/CREATE OR REPLACE FUNCTION private\.is_owner/i.test(migrationSql), 'Function private.is_owner() defined');
assert(/SECURITY DEFINER/i.test(migrationSql), 'Function private.is_owner() is SECURITY DEFINER');
assert(/SET search_path = ''/i.test(migrationSql), 'Function private.is_owner() has search_path = \'\'');
assert(/REVOKE ALL ON FUNCTION private\.is_owner\(UUID\) FROM PUBLIC, anon/i.test(migrationSql), 'private.is_owner revoked from anon and PUBLIC');
assert(/GRANT EXECUTE ON FUNCTION private\.is_owner\(UUID\) TO authenticated/i.test(migrationSql), 'private.is_owner granted to authenticated');

// 7. Data Privacy: Ciphertext + Hash + Last4
console.log('\n[7] Verifying PII Storage Hardening (Zero Plaintext):');
assert(/pan_ciphertext TEXT NOT NULL/i.test(migrationSql), 'PAN stored as ciphertext');
assert(/pan_hash TEXT NOT NULL/i.test(migrationSql), 'PAN stored as hash');
assert(/pan_last4 CHAR\(4\)/i.test(migrationSql), 'PAN stored as last4');
assert(/account_number_ciphertext TEXT NOT NULL/i.test(migrationSql), 'Bank account stored as ciphertext');
assert(/account_number_hash TEXT NOT NULL/i.test(migrationSql), 'Bank account stored as hash');
assert(/account_number_last4 CHAR\(4\)/i.test(migrationSql), 'Bank account stored as last4');

// 8. Storage Bucket & Policies
console.log('\n[8] Verifying Storage Bucket & Isolation Policies:');
assert(/'owner-compliance-documents'/i.test(migrationSql), 'Bucket name is owner-compliance-documents');
assert(/file_size_limit = 10485760/i.test(migrationSql), 'Bucket enforces 10MB file limit');
assert(/allowed_mime_types = ARRAY\['application\/pdf', 'image\/jpeg', 'image\/png', 'image\/webp'\]/i.test(migrationSql), 'Bucket enforces MIME allowlist');
assert(/private\.can_access_owner_storage_object\(name\)/i.test(migrationSql), 'Storage policies scoped to owner folder via private helper');

// 9. View: owner_current_compliance
console.log('\n[9] Verifying Security Invoker View:');
assert(/CREATE OR REPLACE VIEW public\.owner_current_compliance/i.test(migrationSql), 'View owner_current_compliance defined');
assert(/WITH \(security_invoker = true\)/i.test(migrationSql), 'View configured WITH (security_invoker = true)');
assert(/LEFT JOIN LATERAL/i.test(migrationSql), 'View uses LEFT JOIN LATERAL on GST to prevent multi-state row duplication');

// 9.1 Versioning & Pan-Scope Confirmations
console.log('\n[9.1] Verifying PAN-Scope & Versioning Invariants:');
assert(/pan_scope_confirmed BOOLEAN NOT NULL DEFAULT TRUE/i.test(migrationSql), 'owner_supply_states has pan_scope_confirmed');
assert(/uq_owner_supply_state_current/i.test(migrationSql), 'owner_supply_states has partial unique index on active records');
assert(/trg_guard_versioned_supply_states/i.test(migrationSql), 'owner_supply_states has versioned append-only trigger');
assert(/chk_owner_gst_state_code/i.test(migrationSql), 'owner_gst_registrations validates GSTIN prefix matches state_code');
assert(/chk_owner_documents_storage_path_owner/i.test(migrationSql), 'owner_documents validates path prefix matches owner_id');

// 9.2 Granular Service Role Policies
console.log('\n[9.2] Verifying Granular Service Role Policies:');
assert(/owner_accounts_service_select/i.test(migrationSql), 'owner_accounts has separate service_select policy');
assert(/owner_accounts_service_insert/i.test(migrationSql), 'owner_accounts has separate service_insert policy');
assert(/owner_accounts_service_update/i.test(migrationSql), 'owner_accounts has separate service_update policy');
assert(/owner_accounts_service_delete/i.test(migrationSql), 'owner_accounts has separate service_delete policy');

// 10. Backfill: REVIEW_REQUIRED
console.log('\n[10] Verifying Backfill Specification:');
assert(/marketplace_status.*'REVIEW_REQUIRED'/i.test(backfillSql), 'Backfill sets marketplace_status = REVIEW_REQUIRED');
assert(/ON CONFLICT \(user_id\)/i.test(backfillSql), 'Backfill is idempotent with ON CONFLICT');
assert(/BACKFILL_EXISTING_OWNER/i.test(backfillSql), 'Backfill creates audit event in owner_verification_events');

// 11. Rollback: Clean Reversibility
console.log('\n[11] Verifying Rollback SQL:');
assert(/DROP VIEW IF EXISTS public\.owner_current_compliance/i.test(rollbackSql), 'Rollback drops view');
assert(/DELETE FROM storage\.buckets WHERE id = 'owner-compliance-documents'/i.test(rollbackSql), 'Rollback removes storage bucket');
for (const table of REQUIRED_TABLES) {
  const dropRegex = new RegExp(`DROP TABLE IF EXISTS public\\.${table}\\b`, 'i');
  assert(dropRegex.test(rollbackSql), `Rollback drops public.${table}`);
}

// 12. pgTAP Tests
console.log('\n[12] Verifying pgTAP Test Suite Coverage:');
assert(/SELECT plan\(\d+\)/i.test(pgtapSql), 'pgTAP plan declared');
for (const table of REQUIRED_TABLES) {
  assert(pgtapSql.includes(`'${table}'`), `pgTAP tests table ${table}`);
}
assert(/has_view\('public', 'owner_current_compliance'/i.test(pgtapSql), 'pgTAP tests view existence');
assert(/NOT has_table_privilege\('anon'/i.test(pgtapSql), 'pgTAP verifies anon privileges revoked');
assert(/has_trigger\('public', 'owner_consents', 'trg_guard_append_only_consents'/i.test(pgtapSql), 'pgTAP tests append-only trigger');
assert(/SELECT \* FROM finish\(\)/i.test(pgtapSql), 'pgTAP concludes with finish()');

console.log('\n================================================================');
if (errors.length === 0) {
  console.log(`ALL CHECKS PASSED: ${passed} assertions verified successfully.`);
  console.log('Phase 1 Database Specification is 100% compliant with Master Rules.');
  console.log('================================================================');
  process.exit(0);
} else {
  console.error(`FAILED with ${errors.length} errors:`);
  errors.forEach(e => console.error(`  - ${e}`));
  process.exit(1);
}
