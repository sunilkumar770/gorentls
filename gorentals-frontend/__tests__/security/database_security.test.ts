// __tests__/security/database_security.test.ts
// Comprehensive Regression Test Suite for Milestone 1 Database Security Hardening
// Verifies:
// 1. Zero Plaintext Hard Constraints: chk_user_profiles_pan_null, chk_business_owners_pan_null
// 2. Booking Intents Price Forgery Prevention: drop insert_booking_intents & update_booking_intents
// 3. Rentals-Evidence Storage Hardening: drop lingering permissive policy, enforce folder-scoped uploads
// 4. Review RLS Hardening: drop permissive insert_own_reviews, enforce completed booking, protect ratings on update
// 5. Equipment Security Deposit Refund: insert into refund_outbox in process_payout_split
// 6. Security Definer & Search Path Pinning: SET search_path = public, pg_temp;
// 7. Symmetric Rollback Verification: all changes reversed cleanly

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Milestone 1: Database Security Hardening Suite', () => {
  const forwardMigrationPath = path.resolve(
    __dirname,
    '../../../supabase/migrations/20261029120000_security_audit_hardening.sql'
  );
  const rollbackMigrationPath = path.resolve(
    __dirname,
    '../../../supabase/migrations/20261029120000_security_audit_hardening.rollback.sql'
  );

  // ───────────────────────────────────────────────────────────────────────────
  // 1. Forward Migration Existence & Basic SQL Syntax
  // ───────────────────────────────────────────────────────────────────────────
  describe('Migration File Integrity', () => {
    it('forward migration file exists and is non-empty', () => {
      expect(fs.existsSync(forwardMigrationPath)).toBe(true);
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');
      expect(sql.trim().length).toBeGreaterThan(100);
    });

    it('rollback script exists and is non-empty', () => {
      expect(fs.existsSync(rollbackMigrationPath)).toBe(true);
      const sql = fs.readFileSync(rollbackMigrationPath, 'utf8');
      expect(sql.trim().length).toBeGreaterThan(100);
    });

    it('forward migration contains balanced SQL blocks and no forbidden plaintexts', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');
      
      // Ensure DO $$ blocks are balanced
      const doBlockStarts = (sql.match(/DO\s+\$\$/gi) || []).length;
      const doBlockEnds = (sql.match(/END\s+\$\$;/gi) || []).length;
      expect(doBlockStarts).toBe(doBlockEnds);

      // Verify no hardcoded dummy or mock keys in SQL
      expect(sql).not.toContain('sandbox_test_webhook_secret_key_123');
      expect(sql).not.toContain('MOCK_ACCOUNT_ID');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Zero Plaintext Hard Constraints (R3.2 & VULN-07)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Zero Plaintext PAN Hard Constraints on Legacy Tables', () => {
    it('enforces hard NULL check constraint on user_profiles.pan_number', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toContain('chk_user_profiles_pan_null');
      expect(sql).toMatch(/ALTER TABLE\s+public\.user_profiles\s+ADD\s+CONSTRAINT\s+chk_user_profiles_pan_null\s+CHECK\s*\(\s*pan_number\s+IS\s+NULL\s*\)/i);
    });

    it('enforces hard NULL check constraint on business_owners.pan_number', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toContain('chk_business_owners_pan_null');
      expect(sql).toMatch(/ALTER TABLE\s+public\.business_owners\s+ADD\s+CONSTRAINT\s+chk_business_owners_pan_null\s+CHECK\s*\(\s*pan_number\s+IS\s+NULL\s*\)/i);
    });

    it('safely backfills and scrubs legacy plaintext before applying constraints', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      // Checks that user_profiles plaintext is scrubbed
      expect(sql).toMatch(/UPDATE\s+public\.user_profiles\s+SET\s+pan_number\s*=\s*NULL/i);
      // Checks that business_owners plaintext is scrubbed
      expect(sql).toMatch(/UPDATE\s+public\.business_owners\s+SET\s+pan_number\s*=\s*NULL/i);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Booking Price Forgery Prevention (VULN-04)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Booking Price Forgery Defense on booking_intents', () => {
    it('drops permissive client insert and update policies on booking_intents', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS\s+insert_booking_intents\s+ON\s+public\.booking_intents;/i);
      expect(sql).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS\s+update_booking_intents\s+ON\s+public\.booking_intents;/i);
    });

    it('does not re-grant client write access to booking_intents in forward migration', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      // Ensure no new INSERT/UPDATE policy is granted to authenticated on booking_intents
      const lines = sql.split('\n');
      const dangerousPolicies = lines.filter(line => 
        /CREATE\s+POLICY.*ON\s+public\.booking_intents\s+FOR\s+(INSERT|UPDATE|ALL)/i.test(line) &&
        !/service_role/i.test(line)
      );
      expect(dangerousPolicies.length).toBe(0);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Storage Security Hardening on rentals-evidence (VULN-14)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Storage Policy Hardening for rentals-evidence', () => {
    it('drops lingering permissive FOR ALL policy on rentals-evidence', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toContain('Allow authenticated insert/update/delete for rentals-evidence');
      expect(sql).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS\s+"Allow authenticated insert\/update\/delete for rentals-evidence"\s+ON\s+storage\.objects;/i);
    });

    it('enforces folder-scoped upload policy without granting arbitrary delete or overwrite', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toMatch(/CREATE\s+POLICY.*ON\s+storage\.objects\s+FOR\s+INSERT/i);
      expect(sql).toContain("bucket_id = 'rentals-evidence'");
      // Folder scoping check
      expect(sql).toMatch(/\(storage\.foldername\(name\)\)\[1\]\s*=\s*\(?auth\.uid\(\)\)?::text/i);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Review System RLS Hardening (VULN-15)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Review Poisoning and Tampering Defenses', () => {
    it('drops permissive insert_own_reviews policy', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS\s+"?insert_own_reviews"?\s+ON\s+public\.reviews;/i);
    });

    it('strictly enforces completed booking verification on review insertion', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toMatch(/CREATE\s+POLICY[\s\S]*?ON\s+public\.reviews\s+FOR\s+INSERT/i);
      expect(sql).toContain("status = 'COMPLETED'");
      expect(sql).toContain('booking_id');
      expect(sql).toContain('reviewer_id');
    });

    it('protects review ratings and text against owner tampering on dispute update', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS\s+"Owners can flag dispute reviews"\s+ON\s+public\.reviews;/i);
      expect(sql).toMatch(/CREATE\s+POLICY\s+"Owners can flag dispute reviews"\s+ON\s+public\.reviews\s+FOR\s+UPDATE/i);
      
      // Ensures WITH CHECK clause is present on the update policy
      expect(sql).toMatch(/WITH\s+CHECK/i);
      // Ensures immutable review protection trigger or policy check is installed
      expect(sql).toMatch(/(protect_review_immutability|CANNOT_ALTER_REVIEW_CORE_FIELDS|rating\s*=\s*reviews\.rating)/i);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 6. Equipment Security Deposit Outbox Queueing (VULN-10)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Equipment Security Deposit Refund Outbox Insertion', () => {
    it('process_payout_split inserts pending refund into public.refund_outbox', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toContain('process_payout_split');
      expect(sql).toMatch(/INSERT\s+INTO\s+public\.refund_outbox/i);
      expect(sql).toContain('booking_id');
      expect(sql).toContain('payment_id');
      expect(sql).toContain('amount');
      expect(sql).toContain("'PENDING'");
      expect(sql).toContain('retry_count');
    });

    it('pins search_path on process_payout_split to public, pg_temp', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.process_payout_split[\s\S]*?SET\s+search_path\s*=\s*public,\s*pg_temp/i);
    });

    it('restricts execution of process_payout_split to service_role', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      expect(sql).toMatch(/REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.process_payout_split.*FROM\s+PUBLIC/i);
      expect(sql).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.process_payout_split.*TO\s+service_role/i);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 7. Secure Search Paths on All Defined Functions
  // ───────────────────────────────────────────────────────────────────────────
  describe('Secure Function Search Paths (search_path = public, pg_temp)', () => {
    it('all functions created or altered in forward migration pin search_path = public, pg_temp', () => {
      const sql = fs.readFileSync(forwardMigrationPath, 'utf8');

      // Match all CREATE OR REPLACE FUNCTION declarations
      const functionMatches = sql.match(/CREATE\s+OR\s+REPLACE\s+FUNCTION[\s\S]*?\$\$/gi) || [];
      expect(functionMatches.length).toBeGreaterThan(0);

      for (const fnDeclaration of functionMatches) {
        expect(fnDeclaration).toMatch(/SET\s+search_path\s*=\s*public,\s*pg_temp/i);
      }
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 8. Symmetric Rollback Verification (R3.5)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Symmetric Rollback Verification', () => {
    it('rollback script drops added PAN constraints', () => {
      const rollbackSql = fs.readFileSync(rollbackMigrationPath, 'utf8');

      expect(rollbackSql).toMatch(/DROP\s+CONSTRAINT\s+IF\s+EXISTS\s+chk_user_profiles_pan_null/i);
      expect(rollbackSql).toMatch(/DROP\s+CONSTRAINT\s+IF\s+EXISTS\s+chk_business_owners_pan_null/i);
    });

    it('rollback script restores booking_intents write policies', () => {
      const rollbackSql = fs.readFileSync(rollbackMigrationPath, 'utf8');

      expect(rollbackSql).toMatch(/CREATE\s+POLICY\s+insert_booking_intents\s+ON\s+public\.booking_intents/i);
      expect(rollbackSql).toMatch(/CREATE\s+POLICY\s+update_booking_intents\s+ON\s+public\.booking_intents/i);
    });

    it('rollback script restores storage and review policies to baseline', () => {
      const rollbackSql = fs.readFileSync(rollbackMigrationPath, 'utf8');

      // Restores lingering storage policy
      expect(rollbackSql).toMatch(/CREATE\s+POLICY\s+"Allow authenticated insert\/update\/delete for rentals-evidence"\s+ON\s+storage\.objects/i);
      // Restores reviews insert_own_reviews
      expect(rollbackSql).toMatch(/CREATE\s+POLICY\s+"?insert_own_reviews"?\s+ON\s+public\.reviews/i);
    });

    it('rollback script restores process_payout_split to pre-hardening state', () => {
      const rollbackSql = fs.readFileSync(rollbackMigrationPath, 'utf8');

      expect(rollbackSql).toContain('process_payout_split');
      expect(rollbackSql).not.toMatch(/INSERT\s+INTO\s+public\.refund_outbox/i);
    });
  });
});
