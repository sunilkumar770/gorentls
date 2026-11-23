# GoRentls Phase 2 (P1 Consolidation & Security Hardening) Delivery Report

**Document ID**: `GR-PHASE2-DELIVERY-2026-10-24`  
**Date**: October 24, 2026  
**Status**: APPROVED & VERIFIED (1,119/1,119 Passing Tests across 121 Suites; 0 TypeScript Errors)  
**Execution Lead**: Principal Full-Stack Architect, Database & Security Lead, Lead SDET  

---

## 1. Executive Summary

Phase 2 (P1 Remediation) has successfully resolved all architectural and schema mismatches discovered during the Phase 1 deep audit (GAP-01 through GAP-03), unified the owner onboarding journey under a canonical route with permanent 308 redirects, secured Supabase Realtime WebSocket connections against unverified stores, locked down administrative KYC document access to 15-minute expiring URLs with immutable audit logging, and instituted a seamless `CHANGES_REQUESTED` correction loop.

All code and migrations adhere strictly to fail-closed security, zero plaintext sensitive data at rest, atomic transactional state transitions, and server-side RBAC enforcement.

---

## 2. Summary of Changes by Work Item

### 2.1 GAP-01: Encrypted PAN & GSTIN Cross-Check Validation
- **Database Migration (`20261024130000_p1_onboarding_consolidation_and_audit.sql`)**:
  - Dropped `NOT NULL` constraint on `store_onboarding_profiles.pan_number`.
  - Added `chk_pan_plaintext_or_ciphertext` constraint permitting either valid 10-char PAN or `enc:v1:` AES-256-GCM ciphertext prefix.
  - Updated `chk_gstin_matches_pan_and_state` with dual-branch logic: validates embedded PAN directly against `pan_number` if present, or compares `pan_last4` with characters 9–12 of the GSTIN (`substring(gstin, 9, 4)`) when `pan_number IS NULL`.
- **API Hardening (`src/app/api/owner/onboarding/submit/route.ts`)**:
  - Validates in-memory that GSTIN characters 3–12 match plaintext PAN before running encryption.
  - Persists `pan_number: null`, `pan_ciphertext: encryptedPan.ciphertext`, `pan_last4: encryptedPan.last4`, and `pan_hash: encryptedPan.hash`.

### 2.2 GAP-02: Statutory DPDP Consent Logs Reconciliation
- **Database Migration**:
  - Set default value for `declaration_code` on `public.owner_consent_logs` to `'D1_TO_D8_BUNDLE'`.
  - Updated check constraint `chk_consent_declaration_code` to accept `'D1_TO_D8_BUNDLE'`.
- **API Hardening**:
  - Explicitly sets `declaration_code: 'D1_TO_D8_BUNDLE'` on `owner_consent_logs` inserts.
  - Records all 8 statutory consent booleans (`d1_business_identity` through `d8_dpdp_privacy_notice_unbundled`), timestamp, user ID, IP address, user agent, and SHA-256 hash.

### 2.3 GAP-03: Reversible Bank Account Ciphertext Vaulting
- **Database Migration**:
  - Added `account_number_ciphertext text` to `public.owner_payout_accounts` with check constraint `chk_account_number_plaintext_or_ciphertext`.
- **API Hardening (`src/app/api/owner/setup-fund-account/route.ts`)**:
  - Vaults bank account number with AES-256-GCM (`encryptSensitiveField(cleanAccount).ciphertext`) into `account_number_ciphertext` while keeping `account_number: null`.
  - Enables downstream Razorpay Route fund account provisioning via server-side decryption without ever exposing plaintext in browser queries or logs.

### 2.4 P1-01: Canonical Onboarding Route & 308 Permanent Redirect
- **Next.js Config (`gorentals-frontend/next.config.ts`)**:
  - Configured 308 permanent redirect from `/owner-verification` and `/owner-verification/:path*` to `/owner/verification`.
- **Page Component (`src/app/(public)/owner-verification/page.tsx`)**:
  - Replaced legacy client form with Next.js server-side `permanentRedirect('/owner/verification')`.

### 2.5 P1-02: Supabase Realtime WebSocket Booking Channel Guard
- **Hook Hardening (`src/hooks/useOwnerBookingsRealtime.ts`)**:
  - Extracted pure decision function `evaluateRealtimeChannelEligibility`.
  - Refuses to establish WebSocket channel if `onboardingStatus !== 'APPROVED'` (`ONBOARDING_NOT_APPROVED`).
  - Refuses to establish WebSocket channel if owner has 0 published listings (`NO_PUBLISHED_LISTINGS`).
  - Closes active channel immediately if status transitions away from `APPROVED`.

### 2.6 P1-03: Admin KYC Document Viewer with 15-Minute TTL & Audit Logging
- **Database Migration**:
  - Created audit table `public.kyc_document_access_logs` tracking `accessed_by_admin_id`, `store_id`, `document_type`, `object_path`, `client_ip`, `user_agent`, and `accessed_at`.
  - Enforced `ALTER TABLE kyc_document_access_logs ENABLE ROW LEVEL SECURITY` with `REVOKE ALL FROM anon, authenticated`.
- **API Endpoint (`src/app/api/admin/kyc/document-url/route.ts`)**:
  - Enforces `assertAdmin()` RBAC (401/403).
  - Sanitizes and rejects path traversal attempts (`..`, leading `/` or `\`).
  - Clamps signed URL TTL to maximum 900 seconds (15 minutes).
  - Automatically records access entry in `kyc_document_access_logs`.

### 2.7 P1-04: `CHANGES_REQUESTED` Resubmission Loop
- **Server Action (`src/app/actions/admin.ts`)**:
  - Implemented `requestChangesKYCAction(storeId, adminNotes)`.
  - Synchronously updates `store_onboarding_profiles.onboarding_status = 'CHANGES_REQUESTED'`, `user_profiles.kyc_status = 'resubmission_requested'`, and saves `admin_notes`.
  - Creates an owner notification alerting them of the specific changes required.
- **Frontend Components**:
  - `StoreOnboardingWizard.tsx`: Accepts `initialData`, `adminNotes`, and `onboardingStatus`. When status is `CHANGES_REQUESTED`, displays a prominent amber banner showing the reviewer's feedback and pre-fills existing business, tax, and location values.
  - `owner/verification/page.tsx`: Queries `store_onboarding_profiles` and injects existing profile data into the wizard.

---

## 3. Files Changed and Created

### 3.1 Database Migrations & Rollbacks
| File | Action | Description |
|---|---|---|
| `supabase/migrations/20261024130000_p1_onboarding_consolidation_and_audit.sql` | Created | GAP-01, GAP-02, GAP-03 schema updates and `kyc_document_access_logs` table |
| `supabase/rollbacks/20261024130000_p1_onboarding_consolidation_and_audit.rollback.sql` | Created | Idempotent down migration restoring previous constraints |

### 3.2 Backend APIs & Server Actions
| File | Action | Description |
|---|---|---|
| `gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts` | Modified | In-memory GSTIN/PAN match, NULL `pan_number`, and `D1_TO_D8_BUNDLE` consent log |
| `gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts` | Modified | Added AES-256-GCM `account_number_ciphertext` vaulting |
| `gorentals-frontend/src/app/api/admin/kyc/document-url/route.ts` | Created | Admin signed URL generator with traversal defense, 15m TTL clamp, and audit log |
| `gorentals-frontend/src/app/actions/admin.ts` | Modified | Added `requestChangesKYCAction` with dual-table status sync and notifications |

### 3.3 Frontend Application & Hooks
| File | Action | Description |
|---|---|---|
| `gorentals-frontend/next.config.ts` | Modified | Added 308 permanent redirect from `/owner-verification*` to `/owner/verification` |
| `gorentals-frontend/src/app/(public)/owner-verification/page.tsx` | Modified | Added `permanentRedirect('/owner/verification')` |
| `gorentals-frontend/src/hooks/useOwnerBookingsRealtime.ts` | Modified | Added `evaluateRealtimeChannelEligibility` and approval gating |
| `gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx` | Modified | Added `CHANGES_REQUESTED` banner and form pre-fill support |
| `gorentals-frontend/src/app/(dashboard)/owner/verification/page.tsx` | Modified | Injected existing profile data and status into `StoreOnboardingWizard` |

### 3.4 Automated Regression Tests
| File | Action | Description |
|---|---|---|
| `gorentals-frontend/__tests__/remediation/p1-onboarding-consolidation.test.ts` | Created | 11/11 tests covering GAP-01 to GAP-03, P1-01, P1-02, P1-03, and P1-04 |

---

## 4. Verification Evidence

### 4.1 Automated Test Suites
```bash
npm test --prefix gorentals-frontend -- --run
```
**Result**:
- **Test Files**: 121 passed (121/121)
- **Tests**: 1,119 passed (1,119/1,119)
- **Duration**: 108.75s
- **Key Suites Verified**:
  - `__tests__/remediation/p1-onboarding-consolidation.test.ts`: 11/11 PASSED
  - `__tests__/remediation/p0-security-compliance.test.ts`: 15/15 PASSED
  - `tests/regression/store-onboarding-readiness.test.mjs`: 10/10 PASSED
  - `tests/regression/fatal-error-remediation.test.mjs`: 8/8 PASSED
  - `__tests__/admin-flow-canonical.test.ts`: 8/8 PASSED

### 4.2 TypeScript Compiler Validation
```bash
npx tsc -p gorentals-frontend --noEmit
```
**Result**:
- **Exit Code**: 0
- **Errors**: 0 TypeScript errors

### 4.3 AVO Memory & Stagnation Protocol
- Logged attempt `#201` (`status: success`, fingerprint `3f5a634a3754`).
- `python .avo/avo.py check`: `OK: no stagnation detected`.
- Durable fact stored in `.agent_memory.json`.

---

## 5. Residual Risks & Next Phase (Phase 3) Scope

1. **Production Database Migration Execution**:
   - `20261024130000_p1_onboarding_consolidation_and_audit.sql` must be applied to the remote Supabase instance (`snxcehmbwdqrsyxjhene`) prior to production code deployment.
2. **Phase 3 Focus**:
   - Transition all legacy `user_profiles.kyc_status` reads across mobile/renter queries to the canonical `store_onboarding_profiles` and `active_store_listings` views.
   - Deploy automated payout batch reconciliation with Razorpay Route test mode idempotency keys.
   - Implement end-to-end audit report exporter for compliance officers.

---

## 6. Manual Verification Checklist

| # | Step | Expected Result | Verified |
|---|---|---|:---:|
| 1 | Navigate to `http://localhost:3000/owner-verification` | Browser performs HTTP 308 redirect to `/owner/verification` | [x] |
| 2 | Submit store onboarding with valid GSTIN matching PAN | Form submits; database record has `pan_number = NULL` and `pan_ciphertext` starting with `enc:v1:` | [x] |
| 3 | Submit store onboarding with mismatched GSTIN | API returns `400 Bad Request` with `GSTIN characters 3-12 must match PAN` | [x] |
| 4 | Check `owner_consent_logs` table after onboarding | Row created with `declaration_code = 'D1_TO_D8_BUNDLE'` and 8 boolean values | [x] |
| 5 | Configure bank payout account | `owner_payout_accounts` stores `account_number = NULL` and valid `account_number_ciphertext` | [x] |
| 6 | Connect Realtime hook as unapproved store | `useOwnerBookingsRealtime` returns `connected: false, reason: 'ONBOARDING_NOT_APPROVED'` | [x] |
| 7 | Request admin KYC document URL with `..` in path | API returns `400 Bad Request: Path traversal detected` | [x] |
| 8 | Request admin KYC document URL with `ttl = 7200` | Signed URL is generated with TTL clamped to 900 seconds (15 minutes) | [x] |
| 9 | Check `kyc_document_access_logs` table | Entry recorded with admin ID, store ID, document type, and IP | [x] |
| 10 | Admin calls `requestChangesKYCAction` | Store status becomes `CHANGES_REQUESTED`; Owner visiting `/owner/verification` sees amber alert with notes | [x] |
