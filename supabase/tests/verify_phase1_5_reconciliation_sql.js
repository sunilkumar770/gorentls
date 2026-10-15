#!/usr/bin/env node
/**
 * supabase/tests/verify_phase1_5_reconciliation_sql.js
 * 
 * Static Analysis & Contract Verifier for Phase 1.5 Database Migrations,
 * Rollbacks, and Reconciliations:
 * - 20261008120000_passkey_nullable.sql
 * - 20261008120001_segment_alignment_and_reconciliation.sql
 * 
 * NOTE: These are static file checks validating SQL syntax and structural contracts.
 * They do NOT run against a live database.
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const PASSKEY_MIG_PATH = path.join(ROOT_DIR, 'supabase/migrations/20261008120000_passkey_nullable.sql');
const PASSKEY_ROLL_PATH = path.join(ROOT_DIR, 'supabase/rollbacks/20261008120000_passkey_nullable_rollback.sql');
const RECON_MIG_PATH = path.join(ROOT_DIR, 'supabase/migrations/20261008120001_segment_alignment_and_reconciliation.sql');
const RECON_ROLL_PATH = path.join(ROOT_DIR, 'supabase/rollbacks/20261008120001_segment_alignment_and_reconciliation_rollback.sql');

const APPROVED_SEGMENTS = [
  'UNREGISTERED_OWNER_COLLECTS',
  'REGISTERED_OWNER_COLLECTS',
  'REGISTERED_PLATFORM_COLLECTS',
  'UNREGISTERED_PLATFORM_COLLECTS',
  'UNSUPPORTED_BY_POLICY',
  'REVIEW_REQUIRED'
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
console.log('PHASE 1.5 RECONCILIATION & PASSKEY STATIC CONTRACT VERIFICATION');
console.log('================================================================\n');

// 1. File existence
console.log('[1] Verifying File Deliverables:');
assert(fs.existsSync(PASSKEY_MIG_PATH), `Passkey migration exists at ${PASSKEY_MIG_PATH}`);
assert(fs.existsSync(PASSKEY_ROLL_PATH), `Passkey rollback exists at ${PASSKEY_ROLL_PATH}`);
assert(fs.existsSync(RECON_MIG_PATH), `Reconciliation migration exists at ${RECON_MIG_PATH}`);
assert(fs.existsSync(RECON_ROLL_PATH), `Reconciliation rollback exists at ${RECON_ROLL_PATH}`);

const passkeyMig = fs.readFileSync(PASSKEY_MIG_PATH, 'utf8');
const passkeyRoll = fs.readFileSync(PASSKEY_ROLL_PATH, 'utf8');
const reconMig = fs.readFileSync(RECON_MIG_PATH, 'utf8');
const reconRoll = fs.readFileSync(RECON_ROLL_PATH, 'utf8');

// 2. Passkey nullable migration contracts
console.log('\n[2] Verifying Passkey Nullable Migration Contracts:');
assert(/ALTER COLUMN passkey DROP NOT NULL/i.test(passkeyMig), 'passkey column altered to DROP NOT NULL');
assert(/UPDATE public\.owner_kyc_applications\s+SET passkey = NULL/i.test(passkeyMig), 'All existing plaintext passkeys set to NULL');
assert(/IRREVERSIBLE/i.test(passkeyMig), 'Migration header explicitly documents irreversible data operation');
assert(/IRREVERSIBLE/i.test(passkeyRoll), 'Rollback script explicitly documents irreversible data operation');

// 3. Structured backup table & explicit privileges
console.log('\n[3] Verifying Structured Backup Table & Privileges:');
assert(/CREATE SCHEMA IF NOT EXISTS private_backup/i.test(reconMig), 'private_backup schema created');
assert(/REVOKE ALL ON SCHEMA private_backup FROM PUBLIC, anon, authenticated/i.test(reconMig), 'Schema access revoked from public/anon/authenticated');
assert(/REVOKE ALL ON TABLE private_backup\.decisions_pre_reconciliation FROM PUBLIC, anon, authenticated/i.test(reconMig), 'Table access explicitly revoked from public/anon/authenticated');
assert(/retention_until/i.test(reconMig), 'Backup table includes retention metadata');
assert(/INSERT INTO private_backup\.decisions_pre_reconciliation/i.test(reconMig), 'Snapshots pre-reconciliation rows before updates');

// 4. Trigger Guard Integrity (Zero Trigger Disabling / Zero Bypass)
console.log('\n[4] Verifying Trigger Guard Integrity:');
assert(!/DISABLE TRIGGER/i.test(reconMig), 'Migration does NOT disable trigger guards (zero trigger bypass)');
assert(!/DISABLE TRIGGER/i.test(reconRoll), 'Rollback does NOT disable trigger guards');
assert(/UPDATE public\.owner_compliance_decisions\s+SET effective_to = NOW\(\)/i.test(reconMig), 'Retires legacy records cleanly within trigger rules');

// 5. Strict 6-segment domain check constraint with NOT VALID
console.log('\n[5] Verifying Strict 6-Segment Domain Constraint (NOT VALID):');
assert(/DROP CONSTRAINT IF EXISTS owner_compliance_decisions_derived_segment_check/i.test(reconMig), 'Legacy derived_segment constraint dropped');
for (const seg of APPROVED_SEGMENTS) {
  assert(reconMig.includes(`'${seg}'`), `Strict constraint includes approved segment: ${seg}`);
}
assert(!reconMig.includes(`'MICRO_INDIVIDUAL'`), 'Strict constraint does NOT contain legacy MICRO_INDIVIDUAL');
assert(!reconMig.includes(`'HIGH_RISK'`), 'Strict constraint does NOT contain legacy HIGH_RISK');
assert(/CHECK\s*\(.*derived_segment IN\s*\(.*?\)\)\s*NOT VALID/is.test(reconMig), 'Check constraint added with NOT VALID');

// 6. Clean baseline re-population
console.log('\n[6] Verifying Clean Reconciled Decision Baseline:');
assert(/INSERT INTO public\.owner_compliance_decisions/i.test(reconMig), 'Reconciled baseline decision rows inserted');
assert(/owner-compliance-v2/i.test(reconMig), 'Rule version owner-compliance-v2 assigned');
assert(/REVIEW_REQUIRED/i.test(reconMig), 'Derived segment REVIEW_REQUIRED assigned');

// 7. Copy-back rollback reversibility preserving active invariant
console.log('\n[7] Verifying Copy-Back Rollback Reversibility:');
assert(/UPDATE public\.owner_compliance_decisions\s+SET effective_to = NOW\(\)\s+WHERE rule_version = 'owner-compliance-v2'/i.test(reconRoll), 'Rollback retires v2 reconciled rows cleanly');
assert(/INSERT INTO public\.owner_compliance_decisions/i.test(reconRoll), 'Rollback re-inserts active rows from private_backup (copy-back pattern)');
assert(/restored_from_backup/i.test(reconRoll), 'Rollback records audit trail in facts_snapshot and reasons');

console.log('\n================================================================');
if (errors.length === 0) {
  console.log(`ALL CHECKS PASSED: ${passed} assertions verified successfully.`);
  console.log('Phase 1.5 Database Reconciliation static contracts verified.');
  console.log('================================================================');
  process.exit(0);
} else {
  console.error(`FAILED with ${errors.length} errors:`);
  errors.forEach(e => console.error(`  - ${e}`));
  process.exit(1);
}
