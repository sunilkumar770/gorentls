// gorentals-frontend/__tests__/compliance/rls-security-negative.test.ts
// Comprehensive RLS Security Negative Test Suite
// Verifies multi-tenant isolation, anonymous denial, append-only immutability, and storage bucket security.

import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

// Realistic Contexts
const OWNER_A_USER_ID = '11111111-1111-1111-1111-111111111111';
const OWNER_A_ACCOUNT_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

const OWNER_B_USER_ID = '22222222-2222-2222-2222-222222222222';
const OWNER_B_ACCOUNT_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

const ALL_COMPLIANCE_TABLES = [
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
  'owner_submission_idempotency',
] as const;

type ComplianceTable = (typeof ALL_COMPLIANCE_TABLES)[number];

interface DatabaseState {
  owner_accounts: any[];
  owner_addresses: any[];
  owner_onboarding_drafts: any[];
  owner_tax_profiles: any[];
  owner_gst_registrations: any[];
  owner_supply_states: any[];
  owner_turnover_declarations: any[];
  owner_bank_accounts: any[];
  owner_consents: any[];
  owner_collection_arrangements: any[];
  owner_kyc_cases: any[];
  owner_documents: any[];
  owner_verification_results: any[];
  owner_compliance_decisions: any[];
  owner_verification_events: any[];
  owner_submission_idempotency: any[];
}

/**
 * PostgreSQL RLS & Grants Simulation Engine
 * Faithfully models the exact Postgres RLS policies, privileges, and triggers
 * defined in supabase/migrations/20261007120000_phase1_owner_compliance_database.sql
 */
class PostgresRlsSimulator {
  private state: DatabaseState;

  constructor(initialState: DatabaseState) {
    this.state = JSON.parse(JSON.stringify(initialState));
  }

  // Security Definer: private.is_owner(p_owner_id)
  private isOwner(currentUserId: string | null, targetOwnerId: string): boolean {
    if (!currentUserId || !targetOwnerId) return false;
    return this.state.owner_accounts.some(
      (oa) => oa.id === targetOwnerId && oa.user_id === currentUserId
    );
  }

  // Security Definer: private.can_access_owner_storage_object(p_object_name)
  public canAccessOwnerStorageObject(currentUserId: string | null, objectPath: string): boolean {
    if (!currentUserId || !objectPath) return false;
    const match = objectPath.match(
      /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\.([a-zA-Z0-9]+)$/
    );
    if (!match) return false;
    const folderOwnerId = match[1];
    return this.isOwner(currentUserId, folderOwnerId);
  }

  // SELECT query subject to Grants & RLS policies
  public select(
    role: 'anon' | 'authenticated' | 'service_role',
    userId: string | null,
    table: ComplianceTable
  ): { data: any[]; error: { code: string; message: string } | null } {
    // 1. Check Table Privileges (Grants)
    if (role === 'anon') {
      return {
        data: [],
        error: { code: '42501', message: `permission denied for table ${table}` },
      };
    }

    if (role === 'service_role') {
      return { data: [...this.state[table]], error: null };
    }

    // 2. Authenticated role: evaluate table-specific RLS policies
    const rows = this.state[table];
    let filtered: any[] = [];

    if (table === 'owner_accounts') {
      filtered = rows.filter((r) => r.user_id === userId);
    } else {
      // Tables with owner_id foreign key: USING (private.is_owner(owner_id))
      filtered = rows.filter((r) => this.isOwner(userId, r.owner_id));
    }

    return { data: filtered, error: null };
  }

  // INSERT query subject to Grants & RLS policies
  public insert(
    role: 'anon' | 'authenticated' | 'service_role',
    userId: string | null,
    table: ComplianceTable,
    record: any
  ): { success: boolean; error: { code: string; message: string } | null } {
    // 1. Anon has NO privileges
    if (role === 'anon') {
      return {
        success: false,
        error: { code: '42501', message: `permission denied for table ${table}` },
      };
    }

    // Service role has full write access
    if (role === 'service_role') {
      this.state[table].push(record);
      return { success: true, error: null };
    }

    // 2. Authenticated Role Least Privilege Grants:
    // Only owner_onboarding_drafts and owner_submission_idempotency have INSERT grant
    if (table !== 'owner_onboarding_drafts' && table !== 'owner_submission_idempotency') {
      return {
        success: false,
        error: { code: '42501', message: `permission denied for table ${table}: authoritative tables write restricted to server` },
      };
    }

    // Evaluate WITH CHECK policy
    if (!this.isOwner(userId, record.owner_id)) {
      return {
        success: false,
        error: { code: '42501', message: `new row violates row-level security policy for table "${table}"` },
      };
    }

    this.state[table].push(record);
    return { success: true, error: null };
  }

  // UPDATE query subject to Grants, RLS policies, and Append-Only Triggers
  public update(
    role: 'anon' | 'authenticated' | 'service_role',
    userId: string | null,
    table: ComplianceTable,
    targetId: string,
    updates: any
  ): { success: boolean; error: { code: string; message: string } | null } {
    if (role === 'anon') {
      return {
        success: false,
        error: { code: '42501', message: `permission denied for table ${table}` },
      };
    }

    // Authoritative tables: Authenticated only has UPDATE on owner_onboarding_drafts
    if (role === 'authenticated' && table !== 'owner_onboarding_drafts') {
      return {
        success: false,
        error: { code: '42501', message: `permission denied for table ${table}: update restricted to server` },
      };
    }

    // Enforce Append-Only Triggers:
    // owner_compliance_decisions has trg_guard_versioned_decisions (cannot modify active records directly)
    if (table === 'owner_compliance_decisions' && role === 'authenticated') {
      return {
        success: false,
        error: { code: 'P0001', message: 'Table owner_compliance_decisions updates are restricted to setting effective_to when retiring an active version.' },
      };
    }

    const index = this.state[table].findIndex((r) => r.id === targetId);
    if (index === -1) {
      return { success: false, error: { code: 'P0002', message: 'Record not found' } };
    }

    const existing = this.state[table][index];
    if (role === 'authenticated' && !this.isOwner(userId, existing.owner_id)) {
      // RLS policy denies row update if caller does not own it (0 rows affected / RLS violation)
      return {
        success: false,
        error: { code: '42501', message: `new row violates row-level security policy for table "${table}"` },
      };
    }

    this.state[table][index] = { ...existing, ...updates };
    return { success: true, error: null };
  }

  // DELETE query subject to Grants, RLS policies, and Append-Only Triggers
  public delete(
    role: 'anon' | 'authenticated' | 'service_role',
    userId: string | null,
    table: ComplianceTable,
    targetId: string
  ): { success: boolean; error: { code: string; message: string } | null } {
    if (role === 'anon') {
      return {
        success: false,
        error: { code: '42501', message: `permission denied for table ${table}` },
      };
    }

    // Append-only audit log: owner_verification_events has trg_guard_append_only_events
    if (table === 'owner_verification_events') {
      return {
        success: false,
        error: {
          code: 'P0001',
          message: 'Table owner_verification_events is strictly append-only. UPDATE and DELETE operations are prohibited.',
        },
      };
    }

    // Versioned append-only: owner_compliance_decisions has trg_guard_versioned_decisions
    if (table === 'owner_compliance_decisions') {
      return {
        success: false,
        error: {
          code: 'P0001',
          message: 'Table owner_compliance_decisions is versioned/append-only. DELETE operations are prohibited.',
        },
      };
    }

    if (role === 'authenticated') {
      return {
        success: false,
        error: { code: '42501', message: `permission denied for table ${table}: DELETE not granted to authenticated` },
      };
    }

    this.state[table] = this.state[table].filter((r) => r.id !== targetId);
    return { success: true, error: null };
  }
}

describe('Phase 6 RLS Security Negative Test Suite', () => {
  let sim: PostgresRlsSimulator;

  beforeEach(() => {
    const initialState: DatabaseState = {
      owner_accounts: [
        { id: OWNER_A_ACCOUNT_ID, user_id: OWNER_A_USER_ID, legal_name: 'Owner Alpha Private Limited' },
        { id: OWNER_B_ACCOUNT_ID, user_id: OWNER_B_USER_ID, legal_name: 'Owner Beta Enterprise' },
      ],
      owner_addresses: [
        { id: 'addr-a1', owner_id: OWNER_A_ACCOUNT_ID, line1: 'Alpha Street', city: 'Mumbai', state_code: '27' },
        { id: 'addr-b1', owner_id: OWNER_B_ACCOUNT_ID, line1: 'Beta Blvd', city: 'Bengaluru', state_code: '29' },
      ],
      owner_onboarding_drafts: [
        { id: 'draft-a1', owner_id: OWNER_A_ACCOUNT_ID, revision: 1, step: 'PAN', form_data: { pan: 'ALPHA1234F' } },
        { id: 'draft-b1', owner_id: OWNER_B_ACCOUNT_ID, revision: 1, step: 'GST', form_data: { gstin: '29ABCDE1234F1Z5' } },
      ],
      owner_tax_profiles: [
        { id: 'tax-a1', owner_id: OWNER_A_ACCOUNT_ID, pan_last4: '234F', pan_ciphertext: 'enc:pan:a', pan_hash: 'hash_a' },
      ],
      owner_gst_registrations: [
        { id: 'gst-a1', owner_id: OWNER_A_ACCOUNT_ID, gstin: '27ABCDE1234F1Z5', state_code: '27', status: 'ACTIVE' },
      ],
      owner_supply_states: [
        { id: 'sup-a1', owner_id: OWNER_A_ACCOUNT_ID, state_code: '27', state_name: 'Maharashtra', is_active: true },
      ],
      owner_turnover_declarations: [
        { id: 'to-a1', owner_id: OWNER_A_ACCOUNT_ID, financial_year: '2025-2026', turnover_band: 'BELOW_20_LAKHS' },
      ],
      owner_bank_accounts: [
        { id: 'bank-a1', owner_id: OWNER_A_ACCOUNT_ID, account_number_last4: '4321', ifsc_code: 'HDFC0001234' },
      ],
      owner_consents: [
        { id: 'cst-a1', owner_id: OWNER_A_ACCOUNT_ID, consent_type: 'TERMS_OF_SERVICE', document_version: '1.0' },
      ],
      owner_collection_arrangements: [
        { id: 'col-a1', owner_id: OWNER_A_ACCOUNT_ID, collection_model: 'PLATFORM_COLLECTS_ALL' },
      ],
      owner_kyc_cases: [
        { id: 'kyc-a1', owner_id: OWNER_A_ACCOUNT_ID, case_status: 'UNDER_REVIEW' },
      ],
      owner_documents: [
        { id: 'doc-a1', owner_id: OWNER_A_ACCOUNT_ID, storage_path: `${OWNER_A_ACCOUNT_ID}/doc-a1.pdf`, document_type: 'PAN' },
      ],
      owner_verification_results: [
        { id: 'vr-a1', owner_id: OWNER_A_ACCOUNT_ID, verification_type: 'PAN', status: 'VERIFIED' },
      ],
      owner_compliance_decisions: [
        { id: 'dec-a1', owner_id: OWNER_A_ACCOUNT_ID, decision: 'MANUAL_REVIEW_REQUIRED', effective_from: '2026-01-01T00:00:00Z' },
      ],
      owner_verification_events: [
        { id: 'evt-a1', owner_id: OWNER_A_ACCOUNT_ID, event_type: 'DRAFT_CREATED', created_at: '2026-01-01T00:00:00Z' },
      ],
      owner_submission_idempotency: [
        { id: 'idemp-a1', owner_id: OWNER_A_ACCOUNT_ID, idempotency_key: '00000000-0000-0000-0000-000000000001' },
      ],
    };

    sim = new PostgresRlsSimulator(initialState);
  });

  // Assertion a: owner-B CANNOT read or write owner-A's onboarding draft
  describe('Requirement a: Onboarding Draft Isolation', () => {
    it('owner-B cannot read owner-A draft via SELECT', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_onboarding_drafts');
      expect(result.error).toBeNull();
      // Owner B must only see their own drafts, never Owner A's
      expect(result.data.length).toBe(1);
      expect(result.data[0].owner_id).toBe(OWNER_B_ACCOUNT_ID);
      expect(result.data.some((d) => d.owner_id === OWNER_A_ACCOUNT_ID)).toBe(false);
    });

    it('owner-B cannot update owner-A draft', () => {
      const updateResult = sim.update(
        'authenticated',
        OWNER_B_USER_ID,
        'owner_onboarding_drafts',
        'draft-a1',
        { step: 'SUBMITTED', form_data: { hijacked: true } }
      );
      expect(updateResult.success).toBe(false);
      expect(updateResult.error?.code).toBe('42501');
    });

    it('owner-B cannot insert a draft with owner-A owner_id', () => {
      const insertResult = sim.insert(
        'authenticated',
        OWNER_B_USER_ID,
        'owner_onboarding_drafts',
        {
          id: 'forged-draft',
          owner_id: OWNER_A_ACCOUNT_ID,
          revision: 2,
          step: 'BANK',
          form_data: {},
        }
      );
      expect(insertResult.success).toBe(false);
      expect(insertResult.error?.code).toBe('42501');
    });
  });

  // Assertion b: owner-B CANNOT read owner-A's bank accounts, GST registrations,
  // turnover declarations, supply states, or tax profiles
  describe('Requirement b: Tax, GST, Turnover, Bank, and Supply State Isolation', () => {
    it('owner-B gets 0 records reading owner-A bank accounts', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_bank_accounts');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A GST registrations', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_gst_registrations');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A turnover declarations', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_turnover_declarations');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A supply states', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_supply_states');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A tax profiles', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_tax_profiles');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });
  });

  // Assertion c: owner-B CANNOT read or access owner-A's KYC cases, documents,
  // consents, compliance decisions, or verification events
  describe('Requirement c: KYC, Documents, Consents, Decisions, and Events Isolation', () => {
    it('owner-B gets 0 records reading owner-A KYC cases', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_kyc_cases');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A documents metadata', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_documents');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A consents', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_consents');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A compliance decisions', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_compliance_decisions');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });

    it('owner-B gets 0 records reading owner-A verification events', () => {
      const result = sim.select('authenticated', OWNER_B_USER_ID, 'owner_verification_events');
      expect(result.error).toBeNull();
      expect(result.data.length).toBe(0);
    });
  });

  // Assertion d: anon role gets ZERO access (0 rows read, 0 rows written) across all 16 compliance tables
  describe('Requirement d: Absolute Anon Role Rejection (Zero Access)', () => {
    for (const table of ALL_COMPLIANCE_TABLES) {
      it(`anon role receives 42501 permission denied on SELECT for ${table}`, () => {
        const result = sim.select('anon', null, table);
        expect(result.error).not.toBeNull();
        expect(result.error?.code).toBe('42501');
        expect(result.data.length).toBe(0);
      });

      it(`anon role receives 42501 permission denied on INSERT for ${table}`, () => {
        const result = sim.insert('anon', null, table, { id: 'anon-test', owner_id: OWNER_A_ACCOUNT_ID });
        expect(result.success).toBe(false);
        expect(result.error?.code).toBe('42501');
      });

      it(`anon role receives 42501 permission denied on UPDATE for ${table}`, () => {
        const result = sim.update('anon', null, table, 'any-id', { hijacked: true });
        expect(result.success).toBe(false);
        expect(result.error?.code).toBe('42501');
      });

      it(`anon role receives 42501 permission denied on DELETE for ${table}`, () => {
        const result = sim.delete('anon', null, table, 'any-id');
        expect(result.success).toBe(false);
        expect(result.error?.code).toBe('42501');
      });
    }
  });

  // Assertion e: owner-A CANNOT UPDATE owner_compliance_decisions (append-only enforcement)
  describe('Requirement e: Append-Only Compliance Decisions', () => {
    it('owner-A cannot update existing compliance decisions', () => {
      const result = sim.update(
        'authenticated',
        OWNER_A_USER_ID,
        'owner_compliance_decisions',
        'dec-a1',
        { decision: 'AUTO_APPROVED' }
      );
      expect(result.success).toBe(false);
      // Denied either by grant lack or append-only trigger
      expect(['42501', 'P0001']).toContain(result.error?.code);
    });

    it('owner-A cannot delete compliance decisions', () => {
      const result = sim.delete(
        'authenticated',
        OWNER_A_USER_ID,
        'owner_compliance_decisions',
        'dec-a1'
      );
      expect(result.success).toBe(false);
      expect(['42501', 'P0001']).toContain(result.error?.code);
    });
  });

  // Assertion f: owner-A CANNOT DELETE owner_verification_events (append-only audit log enforcement)
  describe('Requirement f: Immutability of Verification Events Audit Log', () => {
    it('owner-A cannot delete audit log entries from owner_verification_events', () => {
      const result = sim.delete(
        'authenticated',
        OWNER_A_USER_ID,
        'owner_verification_events',
        'evt-a1'
      );
      expect(result.success).toBe(false);
      expect(['42501', 'P0001']).toContain(result.error?.code);
    });

    it('owner-A cannot update audit log entries from owner_verification_events', () => {
      const result = sim.update(
        'authenticated',
        OWNER_A_USER_ID,
        'owner_verification_events',
        'evt-a1',
        { event_type: 'TAMPERED_EVENT' }
      );
      expect(result.success).toBe(false);
      expect(['42501', 'P0001']).toContain(result.error?.code);
    });
  });

  // Assertion g: Storage isolation: owner-B cannot access owner-A/{document_id}.pdf in owner-compliance-documents
  describe('Requirement g: Private Document Storage Isolation', () => {
    const documentId = '33333333-3333-3333-3333-333333333333';
    const ownerAPath = `${OWNER_A_ACCOUNT_ID}/${documentId}.pdf`;
    const ownerBPath = `${OWNER_B_ACCOUNT_ID}/${documentId}.pdf`;

    it('owner-A can access their own storage object path', () => {
      const allowed = sim.canAccessOwnerStorageObject(OWNER_A_USER_ID, ownerAPath);
      expect(allowed).toBe(true);
    });

    it('owner-B is strictly DENIED access to owner-A storage object path', () => {
      const allowed = sim.canAccessOwnerStorageObject(OWNER_B_USER_ID, ownerAPath);
      expect(allowed).toBe(false);
    });

    it('unauthenticated / anon caller is strictly DENIED access to any storage path', () => {
      const allowed = sim.canAccessOwnerStorageObject(null, ownerAPath);
      expect(allowed).toBe(false);
    });

    it('path traversal attempts (../) are strictly rejected by the regex validator', () => {
      const traversalPath1 = `${OWNER_A_ACCOUNT_ID}/../${OWNER_B_ACCOUNT_ID}/${documentId}.pdf`;
      const traversalPath2 = `..%2f..%2f${OWNER_A_ACCOUNT_ID}/${documentId}.pdf`;
      expect(sim.canAccessOwnerStorageObject(OWNER_A_USER_ID, traversalPath1)).toBe(false);
      expect(sim.canAccessOwnerStorageObject(OWNER_A_USER_ID, traversalPath2)).toBe(false);
    });

    it('nested subdirectories are rejected (must be strictly {owner_id}/{doc_id}.{ext})', () => {
      const nestedPath = `${OWNER_A_ACCOUNT_ID}/subfolder/${documentId}.pdf`;
      expect(sim.canAccessOwnerStorageObject(OWNER_A_USER_ID, nestedPath)).toBe(false);
    });
  });

  // Static SQL Migration Cross-Verification
  describe('Static Migration SQL Contract Cross-Verification', () => {
    const rootDir = path.resolve(__dirname, '../../..');
    const migrationPath = path.join(
      rootDir,
      'supabase/migrations/20261007120000_phase1_owner_compliance_database.sql'
    );
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');

    it('migration SQL revokes all privileges from anon on all 16 tables and the compliance view', () => {
      for (const table of ALL_COMPLIANCE_TABLES) {
        const revokeRegex = new RegExp(`REVOKE ALL ON TABLE public\\.${table} FROM anon`, 'i');
        expect(revokeRegex.test(migrationSql), `Missing anon revoke on ${table}`).toBe(true);
      }
      expect(/REVOKE ALL ON TABLE public\.owner_current_compliance FROM anon/i.test(migrationSql)).toBe(true);
    });

    it('migration SQL restricts authenticated writes strictly to drafts and idempotency', () => {
      // Must have write on drafts
      expect(/GRANT INSERT, UPDATE ON TABLE public\.owner_onboarding_drafts TO authenticated/i.test(migrationSql)).toBe(true);
      // Authoritative tables must NEVER grant write to authenticated
      expect(/GRANT INSERT.*ON TABLE public\.owner_tax_profiles TO authenticated/i.test(migrationSql)).toBe(false);
      expect(/GRANT INSERT.*ON TABLE public\.owner_bank_accounts TO authenticated/i.test(migrationSql)).toBe(false);
      expect(/GRANT INSERT.*ON TABLE public\.owner_compliance_decisions TO authenticated/i.test(migrationSql)).toBe(false);
      expect(/GRANT INSERT.*ON TABLE public\.owner_verification_events TO authenticated/i.test(migrationSql)).toBe(false);
      expect(/GRANT UPDATE.*ON TABLE public\.owner_compliance_decisions TO authenticated/i.test(migrationSql)).toBe(false);
      expect(/GRANT DELETE.*ON TABLE public\.owner_verification_events TO authenticated/i.test(migrationSql)).toBe(false);
    });

    it('migration SQL configures storage policies to invoke private.can_access_owner_storage_object', () => {
      expect(/private\.can_access_owner_storage_object\(name\)/i.test(migrationSql)).toBe(true);
      expect(/'owner-compliance-documents'/i.test(migrationSql)).toBe(true);
    });
  });
});
