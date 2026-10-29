/**
 * Evidence Audit Test Suite
 * Validates security, RLS, middleware, storage, and database contracts
 * for GoRentls Owner Flow Audit (F-01 to F-20)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('GoRentls Evidence Audit & Security Invariants', () => {

  // --------------------------------------------------------------------------
  // 1. Anonymous Access to Views (active_rental_bookings, user_effective_kyc, schema_columns)
  // --------------------------------------------------------------------------
  describe('View Grants & RLS Policies (active_rental_bookings, user_effective_kyc, schema_columns)', () => {
    const migrationsDir = path.resolve(__dirname, '../../../supabase/migrations');

    it('verifies public.active_rental_bookings is guarded with security_invoker = true', () => {
      const hardeningMigration = fs.readFileSync(
        path.join(migrationsDir, '20261020000000_database_hardening_and_perf_optimization.sql'),
        'utf8'
      );
      expect(hardeningMigration).toContain("ALTER VIEW public.active_rental_bookings SET (security_invoker = true)");
    });

    it('verifies public.user_effective_kyc grants anon access without security_invoker (VULNERABILITY EVIDENCE)', () => {
      const kycMigration = fs.readFileSync(
        path.join(migrationsDir, '20260908120000_sync_owner_kyc_trigger.sql'),
        'utf8'
      );
      // View was granted to anon
      expect(kycMigration).toContain('GRANT SELECT ON public.user_effective_kyc TO authenticated, anon, service_role');
      // Notice: security_invoker = true is absent on user_effective_kyc!
      expect(kycMigration).not.toContain('user_effective_kyc SET (security_invoker = true)');
    });

    it('verifies public.schema_columns is granted to anon as an intentional read-only CI discovery view', () => {
      const driftMigration = fs.readFileSync(
        path.join(migrationsDir, '20260908170000_schema_drift_detection_view.sql'),
        'utf8'
      );
      expect(driftMigration).toContain('GRANT SELECT ON public.schema_columns TO service_role, authenticated, anon');
      expect(driftMigration).toContain('CI schema drift detection and contract verification');
    });
  });

  // --------------------------------------------------------------------------
  // 2. Spoofed x-user-id on /api/owner/* & Middleware Edge Stripping
  // --------------------------------------------------------------------------
  describe('Spoofed x-user-id Header Defense', () => {
    it('verifies Edge Middleware unconditionally deletes incoming x-user-id, x-user-role, x-user-email', () => {
      const middlewarePath = path.resolve(__dirname, '../../src/middleware.ts');
      const middlewareContent = fs.readFileSync(middlewarePath, 'utf8');

      expect(middlewareContent).toContain("request.headers.delete('x-user-id');");
      expect(middlewareContent).toContain("request.headers.delete('x-user-role');");
      expect(middlewareContent).toContain("request.headers.delete('x-user-email');");
    });

    it('verifies server-auth.ts rejects x-user-id fallback and enforces cryptographic token session (REMEDIATED)', () => {
      const serverAuthPath = path.resolve(__dirname, '../../src/lib/compliance/server-auth.ts');
      const serverAuthContent = fs.readFileSync(serverAuthPath, 'utf8');

      // Header fallback removed: identity derived strictly from cryptographically verified token
      expect(serverAuthContent).not.toContain("const headerUserId = req.headers.get('x-user-id');");
      expect(serverAuthContent).toContain("Never trust client-supplied or proxy x-user-id");
    });
  });

  // --------------------------------------------------------------------------
  // 3. Unauthenticated POST /api/owner/onboarding/submit
  // --------------------------------------------------------------------------
  describe('Unauthenticated Onboarding Submit Protection', () => {
    it('verifies Middleware enforces 401 Unauthorized on /api/owner/*, /api/admin/*, /api/payments/* when unauthenticated (REMEDIATED)', () => {
      const middlewarePath = path.resolve(__dirname, '../../src/middleware.ts');
      const middlewareContent = fs.readFileSync(middlewarePath, 'utf8');

      expect(middlewareContent).toContain("const isOwnerApi = pathname.startsWith('/api/owner');");
      expect(middlewareContent).toContain("const isProtectedApi = isOwnerApi || isAdminApi || isPaymentsApi;");
      expect(middlewareContent).toContain("if (!userId || !role) {");
      expect(middlewareContent).toContain("status: 401");
    });

    it('verifies Onboarding Submit route handler independently fails closed on missing context', () => {
      const submitRoutePath = path.resolve(__dirname, '../../src/app/api/owner/onboarding/submit/route.ts');
      const submitContent = fs.readFileSync(submitRoutePath, 'utf8');

      expect(submitContent).toContain("const { context, errorResponse } = await resolveAuthenticatedOwner(req);");
      expect(submitContent).toContain("if (errorResponse) return errorResponse;");
      expect(submitContent).toContain("if (!context) {");
      expect(submitContent).toContain("return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });");
    });
  });

  // --------------------------------------------------------------------------
  // 4. Trigger Bypass via set_config('gorentls.in_sync_trigger')
  // --------------------------------------------------------------------------
  describe('Trigger Bypass Vulnerability (gorentls.in_sync_trigger)', () => {
    it('documents the session variable bypass in protect_profile_kyc_status_update (VULNERABILITY EVIDENCE)', () => {
      const migrationPath = path.resolve(
        __dirname,
        '../../../supabase/migrations/20261012120000_launch_equipment_marketplace.sql'
      );
      const content = fs.readFileSync(migrationPath, 'utf8');

      // The function allows update if gorentls.in_sync_trigger is 'on'
      expect(content).toContain("current_setting('gorentls.in_sync_trigger', true) = 'on'");
      expect(content).toContain("PERFORM set_config('gorentls.in_sync_trigger', 'on', true);");
    });
  });

  // --------------------------------------------------------------------------
  // 5. Cross-Tenant Storage Path & Traversal Protection
  // --------------------------------------------------------------------------
  describe('Cross-Tenant Storage Path & KYC URL Traversal Defense', () => {
    it('verifies kyc-documents-private bucket isolates uploads to auth.uid() folder', () => {
      const migrationPath = path.resolve(
        __dirname,
        '../../../supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql'
      );
      const content = fs.readFileSync(migrationPath, 'utf8');

      expect(content).toContain("bucket_id = 'kyc-documents-private'");
      expect(content).toContain("(storage.foldername(name))[1] = auth.uid()::text");
    });

    it('verifies /api/admin/kyc/document-url blocks path traversal attempts with 400', () => {
      const docUrlPath = path.resolve(__dirname, '../../src/app/api/admin/kyc/document-url/route.ts');
      const content = fs.readFileSync(docUrlPath, 'utf8');

      expect(content).toContain("objectPath.includes('..') || objectPath.startsWith('/') || objectPath.startsWith('\\\\')");
      expect(content).toContain("Invalid object_path: path traversal detected");
      expect(content).toContain("effectiveTtl = Math.min(900, Math.max(60, Math.round(rawTtl)))");
      expect(content).toContain("from('kyc_document_access_logs').insert");
    });
  });

  // --------------------------------------------------------------------------
  // 6. SQL Constraints on Plaintext PAN and Bank Account Numbers
  // --------------------------------------------------------------------------
  describe('Zero-Plaintext at Rest SQL Invariants', () => {
    it('verifies chk_pan_plaintext_or_ciphertext constraint in migration 20261024130000', () => {
      const migrationPath = path.resolve(
        __dirname,
        '../../../supabase/migrations/20261024130000_p1_onboarding_consolidation_and_audit.sql'
      );
      const content = fs.readFileSync(migrationPath, 'utf8');

      expect(content).toContain("ALTER TABLE public.store_onboarding_profiles ALTER COLUMN pan_number DROP NOT NULL;");
      expect(content).toContain("CONSTRAINT chk_pan_plaintext_or_ciphertext CHECK (");
      expect(content).toContain("pan_number IS NOT NULL OR (pan_ciphertext IS NOT NULL AND pan_hash IS NOT NULL AND pan_last4 IS NOT NULL)");
      expect(content).toContain("account_number_ciphertext TEXT");
    });
  });

  // --------------------------------------------------------------------------
  // 7. Real Onboarding Submit Writes to owner_consent_logs
  // --------------------------------------------------------------------------
  describe('Onboarding Consent Audit Trail', () => {
    it('verifies submit route inserts unbundled D1-D8 booleans into owner_consent_logs', () => {
      const submitRoutePath = path.resolve(__dirname, '../../src/app/api/owner/onboarding/submit/route.ts');
      const content = fs.readFileSync(submitRoutePath, 'utf8');

      expect(content).toContain("adminClient.from('owner_consent_logs').insert({");
      expect(content).toContain("d1_business_identity: Boolean(body.consents.d1BusinessIdentity),");
      expect(content).toContain("d8_dpdp_privacy_notice_unbundled: Boolean(body.consents.d8DpdpPrivacyNoticeUnbundled),");
      expect(content).toContain("consent_sha256_hash: consentHash,");
      expect(content).toContain("declaration_code: 'D1_TO_D8_BUNDLE'");
    });
  });

  // --------------------------------------------------------------------------
  // 8. Payouts Page Queries Valid Columns
  // --------------------------------------------------------------------------
  describe('Payouts Page Schema Contract', () => {
    it('verifies payouts page queries real columns on owner_payout_accounts and bookings', () => {
      const payoutsPath = path.resolve(__dirname, '../../src/app/(dashboard)/owner/payouts/page.tsx');
      const content = fs.readFileSync(payoutsPath, 'utf8');

      expect(content).toContain(".from('owner_payout_accounts')");
      expect(content).toContain(".select('id, owner_id, fund_account_id, bank_account_number_masked, ifsc, status, created_at')");
      expect(content).toContain(".from('bookings')");
      expect(content).toContain(".select('total_amount, security_deposit')");
      expect(content).toContain(".in('status', ['CONFIRMED', 'IN_USE'])");
    });
  });

  // --------------------------------------------------------------------------
  // 9. Invoice Cron Job Execution & PostgREST Alignment
  // --------------------------------------------------------------------------
  describe('Invoice Cron Job & Invoicing Service', () => {
    it('verifies generate-invoices cron checks cron secret and transitions job statuses', () => {
      const cronPath = path.resolve(__dirname, '../../src/app/api/jobs/generate-invoices/route.ts');
      const content = fs.readFileSync(cronPath, 'utf8');

      expect(content).toContain("if (!verifyCronSecret(req)) {");
      expect(content).toContain(".from('invoice_generation_jobs')");
      expect(content).toContain(".eq('status', 'PENDING')");
      expect(content).toContain("generateAndUploadInvoice(job.booking_id)");
      expect(content).toContain(".update({ status: 'COMPLETED'");
    });

    it('verifies invoicing service queries store_onboarding_profiles.gstin instead of users.gstin', () => {
      const invoicingPath = path.resolve(__dirname, '../../src/services/invoicing.ts');
      const content = fs.readFileSync(invoicingPath, 'utf8');

      expect(content).not.toContain("owner:users ( gstin )");
      expect(content).toContain(".from('store_onboarding_profiles')");
      expect(content).toContain(".select('gstin')");
    });
  });

});
