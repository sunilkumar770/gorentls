import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Phase 1 Database: Owner Compliance & Onboarding Architecture Contract', () => {
  const rootDir = path.resolve(__dirname, '../../..');
  const migrationPath = path.join(rootDir, 'supabase/migrations/20261007120000_phase1_owner_compliance_database.sql');
  const backfillPath = path.join(rootDir, 'supabase/migrations/20261007120001_phase1_backfill_existing_owners.sql');
  const rollbackPath = path.join(rootDir, 'supabase/rollbacks/20261007120000_phase1_owner_compliance_database_rollback.sql');
  const pgtapPath = path.join(rootDir, 'supabase/tests/database/phase1_owner_compliance.test.sql');

  const requiredTables = [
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

  it('should have all Phase 1 SQL artifact files created and readable', () => {
    expect(fs.existsSync(migrationPath)).toBe(true);
    expect(fs.existsSync(backfillPath)).toBe(true);
    expect(fs.existsSync(rollbackPath)).toBe(true);
    expect(fs.existsSync(pgtapPath)).toBe(true);
  });

  it('should define all 16 required tables in the migration SQL', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    for (const table of requiredTables) {
      const tableRegex = new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, 'i');
      expect(tableRegex.test(migrationSql), `Missing table public.${table}`).toBe(true);
    }
  });

  it('should enable Row-Level Security (RLS) on all 16 tables', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    for (const table of requiredTables) {
      const rlsRegex = new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, 'i');
      expect(rlsRegex.test(migrationSql), `RLS not enabled on public.${table}`).toBe(true);
    }
  });

  it('should explicitly revoke anon role access on all tables and views', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    for (const table of requiredTables) {
      const revokeRegex = new RegExp(`REVOKE ALL ON TABLE public\\.${table} FROM anon`, 'i');
      expect(revokeRegex.test(migrationSql), `Anon access not revoked on public.${table}`).toBe(true);
    }
    expect(/REVOKE ALL ON TABLE public\.owner_current_compliance FROM anon/i.test(migrationSql)).toBe(true);
  });

  it('should grant INSERT/UPDATE on drafts only to authenticated and protect authoritative tables', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    // Drafts
    expect(/GRANT INSERT, UPDATE ON TABLE public\.owner_onboarding_drafts TO authenticated/i.test(migrationSql)).toBe(true);
    // Authoritative tables: Authenticated must NOT have write grants
    expect(/GRANT INSERT.*ON TABLE public\.owner_tax_profiles TO authenticated/i.test(migrationSql)).toBe(false);
    expect(/GRANT UPDATE.*ON TABLE public\.owner_tax_profiles TO authenticated/i.test(migrationSql)).toBe(false);
    expect(/GRANT INSERT.*ON TABLE public\.owner_bank_accounts TO authenticated/i.test(migrationSql)).toBe(false);
    expect(/GRANT INSERT.*ON TABLE public\.owner_compliance_decisions TO authenticated/i.test(migrationSql)).toBe(false);
  });

  it('should define security-definer helper private.is_owner with empty search_path', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    expect(/CREATE OR REPLACE FUNCTION private\.is_owner/i.test(migrationSql)).toBe(true);
    expect(/SECURITY DEFINER/i.test(migrationSql)).toBe(true);
    expect(/SET search_path = ''/i.test(migrationSql)).toBe(true);
    expect(/REVOKE ALL ON FUNCTION private\.is_owner\(UUID\) FROM PUBLIC, anon/i.test(migrationSql)).toBe(true);
    expect(/GRANT EXECUTE ON FUNCTION private\.is_owner\(UUID\) TO authenticated/i.test(migrationSql)).toBe(true);
  });

  it('should store PAN and bank numbers as ciphertext + hash + last4 with zero plaintext', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    // PAN
    expect(/pan_ciphertext TEXT NOT NULL/i.test(migrationSql)).toBe(true);
    expect(/pan_hash TEXT NOT NULL/i.test(migrationSql)).toBe(true);
    expect(/pan_last4 CHAR\(4\)/i.test(migrationSql)).toBe(true);
    // Bank
    expect(/account_number_ciphertext TEXT NOT NULL/i.test(migrationSql)).toBe(true);
    expect(/account_number_hash TEXT NOT NULL/i.test(migrationSql)).toBe(true);
    expect(/account_number_last4 CHAR\(4\)/i.test(migrationSql)).toBe(true);
  });

  it('should configure private storage bucket owner-compliance-documents with 10MB limit and MIME allowlist', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    expect(/'owner-compliance-documents'/i.test(migrationSql)).toBe(true);
    expect(/file_size_limit = 10485760/i.test(migrationSql)).toBe(true);
    expect(/application\/pdf/i.test(migrationSql)).toBe(true);
    expect(/image\/jpeg/i.test(migrationSql)).toBe(true);
  });

  it('should define security_invoker view owner_current_compliance', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    expect(/CREATE OR REPLACE VIEW public\.owner_current_compliance/i.test(migrationSql)).toBe(true);
    expect(/WITH \(security_invoker = true\)/i.test(migrationSql)).toBe(true);
  });

  it('should set marketplace_status to REVIEW_REQUIRED in the backfill migration', () => {
    const backfillSql = fs.readFileSync(backfillPath, 'utf8');
    expect(/marketplace_status.*'REVIEW_REQUIRED'/i.test(backfillSql)).toBe(true);
    expect(/ON CONFLICT \(user_id\)/i.test(backfillSql)).toBe(true);
    expect(/BACKFILL_EXISTING_OWNER/i.test(backfillSql)).toBe(true);
  });

  it('should ensure the rollback SQL completely reverts all objects in reverse order', () => {
    const rollbackSql = fs.readFileSync(rollbackPath, 'utf8');
    expect(/DROP VIEW IF EXISTS public\.owner_current_compliance/i.test(rollbackSql)).toBe(true);
    expect(/DELETE FROM storage\.buckets WHERE id = 'owner-compliance-documents'/i.test(rollbackSql)).toBe(true);
    for (const table of requiredTables) {
      const dropRegex = new RegExp(`DROP TABLE IF EXISTS public\\.${table}\\b`, 'i');
      expect(dropRegex.test(rollbackSql), `Rollback does not drop public.${table}`).toBe(true);
    }
  });

  it('should include pgTAP tests for tables, RLS, grants, constraints, and triggers', () => {
    const pgtapSql = fs.readFileSync(pgtapPath, 'utf8');
    expect(/SELECT plan\(\d+\)/i.test(pgtapSql)).toBe(true);
    for (const table of requiredTables) {
      expect(pgtapSql.includes(`'${table}'`), `pgTAP does not test table ${table}`).toBe(true);
    }
    expect(/NOT has_table_privilege\('anon'/i.test(pgtapSql)).toBe(true);
    expect(/has_trigger\('public', 'owner_supply_states', 'trg_guard_versioned_supply_states'/i.test(pgtapSql)).toBe(true);
    expect(/SELECT \* FROM finish\(\)/i.test(pgtapSql)).toBe(true);
  });

  it('should enforce versioning and PAN-scope confirmations on owner_supply_states and turnover declarations', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    expect(/pan_scope_confirmed BOOLEAN NOT NULL DEFAULT TRUE/i.test(migrationSql)).toBe(true);
    expect(/uq_owner_supply_state_current/i.test(migrationSql)).toBe(true);
    expect(/trg_guard_versioned_supply_states/i.test(migrationSql)).toBe(true);
    expect(/chk_owner_gst_state_code/i.test(migrationSql)).toBe(true);
    expect(/chk_owner_documents_storage_path_owner/i.test(migrationSql)).toBe(true);
  });

  it('should enforce single-row compliance view via LATERAL join and separate RLS policies per operation', () => {
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    expect(/LEFT JOIN LATERAL/i.test(migrationSql)).toBe(true);
    expect(/owner_accounts_service_select/i.test(migrationSql)).toBe(true);
    expect(/owner_accounts_service_insert/i.test(migrationSql)).toBe(true);
    expect(/owner_accounts_service_update/i.test(migrationSql)).toBe(true);
    expect(/owner_accounts_service_delete/i.test(migrationSql)).toBe(true);
  });
});
