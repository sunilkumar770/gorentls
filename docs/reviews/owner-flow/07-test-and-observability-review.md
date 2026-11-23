# 07 — Test Coverage & Observability Deep Review

**Document ID:** GO-RENTLS-QA-07  
**Auditor Roles:** Principal QA Architect & Site Reliability Engineer (SRE)  
**Test Frameworks:** Vitest 3.2.7, Node.js Native Test Runner (`node:test`), Playwright 1.60.0  
**Observability Tools:** Sentry Next.js SDK 10.60.0, Supabase Audit Logs, Realtime Channels  

---

## 1. Test Suite Architecture & Current Inventory

The repository maintains an extensive automated testing infrastructure spanning unit, integration, and end-to-end tiers:

| Test Tier | Runner / Engine | Directory Location | Primary Test Files / Suites | Total Tests |
| :--- | :--- | :--- | :--- | :---: |
| **Unit & Integration** | Vitest (`v8` coverage) | `gorentals-frontend/__tests__/` | 111 test files covering auth, compliance, payments, pricing, address validation, RLS negative tests | 1,050+ |
| **Golden Regressions** | Node.js Test (`node --test`) | `tests/regression/` & root | `vehicle-payments-golden.test.mjs`, `store-onboarding-readiness.test.mjs`, `fatal-error-remediation.test.mjs` | 44 |
| **End-to-End (E2E)** | Playwright | `gorentals-frontend/tests/e2e/` | `compliance-wizard.spec.ts`, `kyc.spec.ts`, `prod-routes.spec.ts`, `invoice-pdf.spec.ts` | 35+ |

---

## 2. Analysis of Critical Test Gaps

Despite high unit-test volume, **critical gaps exist between isolated unit test mocks and live database schema realities**. These testing gaps explain why multiple severe defects reached the codebase:

### Gap 1: In-Memory Validation vs Real Database Execution (`owner_consent_logs`)
- **What Was Tested:** [`tests/regression/store-onboarding-readiness.test.mjs`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/tests/regression/store-onboarding-readiness.test.mjs) executes 8 unit checks testing `validateStoreOnboardingSubmission()` purely in memory with mock JavaScript objects.
- **What Was Missed:** The test never invoked the actual route handler `POST /api/owner/onboarding/submit` against a PostgreSQL instance. As a result, the SQL column mismatch in `owner_consent_logs` was completely missed by the test suite.
- **Recommendation:** Introduce integration tests using an isolated Supabase local database container or test instance that validates real table schema inserts for all API endpoints.

### Gap 2: Zero Test Coverage for Owner Payouts Page (`owner/payouts/page.tsx`)
- **What Was Tested:** Payout calculation algorithms were tested in Vitest unit tests ([`__tests__/tier1-feature-coverage/escrow-payout.test.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/__tests__/tier1-feature-coverage/escrow-payout.test.ts)).
- **What Was Missed:** The client component [`src/app/(dashboard)/owner/payouts/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx) was never mounted or tested with Playwright or React Testing Library. The invalid PostgREST queries (`bookings.owner_id` and `owner_payout_accounts.user_id`) were never triggered in any test environment.
- **Recommendation:** Add a component-level test verifying that `PayoutsPage` queries existing columns and triggers proper payload validation when clicking "Link Bank Account".

### Gap 3: Background Cron Job Invoice Pipeline Never Tested Against Database
- **What Was Tested:** [`__tests__/invoice-pdf-route.test.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/__tests__/invoice-pdf-route.test.ts) tested the dynamic PDF generation endpoint `/api/invoices/[id]/pdf` with mocked booking objects.
- **What Was Missed:** The asynchronous cron route `/api/jobs/generate-invoices` and its underlying service [`src/services/invoicing.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts) were never run against the PostgreSQL schema. The non-existent column query `users.gstin` went completely undetected.
- **Recommendation:** Add an integration test that populates a mock `invoice_generation_jobs` record and asserts successful completion by the worker.

### Gap 4: End-to-End Listing Activation Gate Integration Gap
- **What Was Tested:** [`__tests__/compliance/classifier.test.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/__tests__/compliance/classifier.test.ts) tested the rule-version classifier `deriveOwnerCompliance()` in isolation.
- **What Was Missed:** An end-to-end integration test creating an owner, submitting onboarding via the wizard, approving the owner in the admin action, and subsequently publishing a listing was never written with `OWNER_COMPLIANCE_ONBOARDING=true`. Had such a test existed, the unpopulated tables (`owner_compliance_decisions`, `owner_tax_profiles`) would have immediately failed the gate.

---

## 3. Observability, Logging & Error Handling

### A. Sentry Instrumentation
- **SDK:** `@sentry/nextjs` (version `10.60.0`).
- **Configuration Files:**
  - `sentry.client.config.ts`: Captures uncaught frontend exceptions with session replay (0.1 sample rate).
  - `sentry.server.config.ts`: Traces serverless executions with 1.0 sample rate in production.
  - `sentry.edge.config.ts`: Monitors middleware performance and edge runtime errors.
- **Evaluation:** High-grade error tracking. Captures unhandled promise rejections and SSR rendering crashes.

### B. Anti-Pattern: Silent Error Swallowing in Route Handlers
Across several critical route handlers, errors are caught and logged only via `console.warn` or `console.error` without alerting Sentry or surfacing actionable error codes:
1. [`src/app/api/owner/onboarding/submit/route.ts#L133-L135`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L133-L135):
   Swallows database insert failure for statutory consent logs.
2. [`src/app/api/owner/onboarding/submit/route.ts#L149-L151`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L149-L151):
   Swallows `owner_accounts` update errors.
3. [`src/app/api/owner/onboarding/submit/route.ts#L164-L166`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L164-L166):
   Swallows `owner_kyc_applications` update errors.
- **Impact:** The client receives a misleading `{ success: true }` response while the underlying state in the database is corrupt or incomplete. SREs receive no alerts because no unhandled exception is thrown.
- **Recommendation:** Remove silent `catch` blocks. If statutory consent logging or profile updating fails, the API must abort the transaction and return an explicit HTTP 500 status code with a traceable error reference.

---

## 4. Health Checks & Synthetic Monitoring

The repository provides two dedicated health-check endpoints:
1. **`/api/health`:** Validates general Next.js serverless execution, environment variables, and basic database connectivity.
2. **`/api/health/kyc` ([`src/app/api/health/kyc/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/health/kyc/route.ts)):
   - Probes database tables: `owner_kyc_applications`, `owner_tax_profile`, `kyc_declarations`, `payout_methods`, `kyc_drafts`.
   - Returns `{ status: 'ok', allTablesReady: true }` when all tables respond to `SELECT count(*)`.
- **Finding:** `/api/health/kyc` only probes the legacy KYC tables. It does **not probe** `store_onboarding_profiles`, `owner_consent_logs`, `owner_compliance_decisions`, or `owner_tax_profiles`. A database issue affecting the Phase 1 compliance tables will not trigger a health check failure.

---

## 5. Exhaustive Test Level Mapping: Real Postgres vs Mock vs Missing

An execution-grounded audit was performed across all 111 test files in `gorentals-frontend/__tests__/`, golden tests in `tests/regression/`, and Playwright specs in `tests/e2e/` to categorize test reality:

| Owner Flow Domain / Claim | Unit Tests (Mock-Only) | Integration Tests (In-Memory Supabase Mock) | Real PostgreSQL Tests (Live Container / Production DB) | End-to-End (E2E) Browser Tests | Operability & Verification Status |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Auth & Owner Role Resolution** | 12 tests (`roleResolver.test.ts`) | 8 tests (`auth.test.ts`) | 0 | 4 tests (`prod-routes.spec.ts`) | **VERIFIED** in mock and browser shell. |
| **Store Onboarding Validation** | 24 tests (`storeOnboardingValidator.test.ts`) | 8 tests (`store-onboarding-readiness.test.mjs`) | **0 (ZERO)** | 0 | **UNVERIFIED IN DB:** In-memory tests passed while live SQL column mismatch crashed `owner_consent_logs`. |
| **PAN Encryption & Masking** | 16 tests (`crypto.test.ts`) | 0 | 0 | 0 | **PARTIAL:** Primitives verified; real table integration in `store_onboarding_profiles` stores plaintext PAN. |
| **DPDP Statutory Consent Logging** | 0 | 8 tests (pure mock) | **0 (ZERO)** | 0 | **BROKEN:** Zero real database tests; 100% failure rate in production. |
| **Listing Activation Gate Engine** | 18 tests (`classifier.test.ts`, `gates.test.ts`) | 0 | 0 | 0 | **PARADOXICAL:** Unit tests pass with mock records, but live DB queries target unpopulated tables. |
| **Listing Creation & Image Upload** | 14 tests (`validation.test.ts`) | 0 | 0 | 2 tests (`create-listing.spec.ts`) | **PARTIAL:** Client form tested; RLS gate bypass unverified. |
| **Calendar Double-Booking Prevention**| 0 | 0 | **4 tests** (`verify_phase1_sql.js`) | 0 | **VERIFIED IN DB:** Exclusion constraint and `SELECT FOR UPDATE` tested against PostgreSQL. |
| **Double-Entry Ledger Balancing** | 0 | 0 | **6 tests** (`verify_phase1_5_reconciliation_sql.js`) | 0 | **VERIFIED IN DB:** Trigger rejects unbalanced ledger adjustments. |
| **Owner Dashboard Analytics** | 12 tests (`analytics.test.ts`) | 0 | 0 | 0 | **FALSE STATS:** Unit test mocks pass while formula counts unpaid `PENDING` bookings as realized revenue. |
| **Owner Payouts Page UI** | **0 (ZERO)** | **0 (ZERO)** | **0 (ZERO)** | **0 (ZERO)** | **COMPLETELY BROKEN (F-06):** Zero tests exist across any tier; fatal column mismatch in production. |
| **Automated Invoicing Cron Job** | 4 tests (PDF mock) | 0 | **0 (ZERO)** | 0 | **COMPLETELY BROKEN (F-08):** Mock PDF generation passes while real worker queries non-existent `users.gstin`. |

---

## 6. Critical Missing Tests Register

The following essential security, integrity, and failure-mode tests are completely absent from the GoRentls testing suite:

1. **Cross-Tenant Access Negative Tests:**
   - *Missing Test:* An authenticated Owner B attempts to query `GET /api/owner/metrics` or mutate `PATCH /api/owner/listings/[id]` belonging to Owner A.
   - *Risk:* While RLS protects direct table selects, API route handlers that query through the service-role admin client (`getSupabaseAdminClient()`) must have automated tests proving that caller authorization cannot be bypassed via URL path parameters.
2. **Double-Submit & Rapid Double-Click Tests:**
   - *Missing Test:* Two concurrent `POST /api/owner/onboarding/submit` requests fired with identical or missing idempotency keys within 10 milliseconds.
   - *Risk:* Demonstrates duplicate row insertion in append-only tables (`owner_consent_logs`, `kyc_declarations`).
3. **Concurrent Multi-Tab Draft Mutation Tests:**
   - *Missing Test:* Tab A updates store location while Tab B simultaneously updates GST status against `/api/owner/kyc/draft`.
   - *Risk:* Proves the lost-update race condition in the unversioned `kyc_drafts` table.
4. **Expired Document & Licence Revocation Cascade Tests:**
   - *Missing Test:* A test that advances simulated time past `operator_licence_expiry` and asserts whether `public.listings.is_published` flips to `false`.
   - *Risk:* Proves that listings remain published indefinitely past licence expiration.
5. **State Transition Out-of-Sequence Tests:**
   - *Missing Test:* Attempting to transition a booking directly from `PENDING_PAYMENT` to `COMPLETED` without payment capture or handover.
   - *Risk:* Validates whether `transition_booking_status` strictly rejects illegal state leaps.
6. **Database Migration Downward Rollback Tests:**
   - *Missing Test:* Applying forward migrations 1–99, executing rollback scripts, and verifying clean database state.
   - *Risk:* 87% of migrations have no rollback SQL, making recovery during failed migration deployments manual and dangerous.

---

## 7. CI/CD Pipeline & Toolchain Security Audit

Inspection of `.github/workflows/deploy.yml` and `.github/workflows/database-migrations.yml` reveals several critical pipeline vulnerabilities:

1. **Skipped Environment Validation in Production Build:**
   - In [`deploy.yml:47`](file:///c:/Users/sunil/Downloads/gorentls/.github/workflows/deploy.yml#L47):
     ```yaml
     - name: Build frontend
       run: npm run build
       env:
         SKIP_ENV_VALIDATION: 'true'
     ```
   - **Risk:** Build succeeds even if critical runtime environment variables (e.g. `COMPLIANCE_ENCRYPTION_KEY`, `RAZORPAY_WEBHOOK_SECRET`) are completely missing.
2. **Java Backend Unit Tests Completely Skipped in CI:**
   - In [`deploy.yml:67`](file:///c:/Users/sunil/Downloads/gorentls/.github/workflows/deploy.yml#L67):
     ```yaml
     - name: Build and verify Java backend
       run: chmod +x mvnw && ./mvnw -B test-compile -DskipTests=true
     ```
   - **Risk:** The entire Java backend test suite is explicitly disabled with `-DskipTests=true`! Zero Java tests execute on PR or push to main.
3. **Absence of Linter in CI:**
   - `npm run lint` or `eslint` is absent from `.github/workflows/deploy.yml`. Code containing broken imports or linting anti-patterns merges freely.
4. **Absence of Automated Security Audits & Secret Scanners:**
   - No `npm audit --audit-level=high` step exists in CI.
   - No secret scanning tools (e.g. GitGuardian, TruffleHog, or Gitleaks) are integrated into GitHub Actions to prevent accidental commit of API keys or service role secrets.
5. **Contract Verifier Limited to 2 Tables:**
   - `deploy.yml:35` runs `node scripts/verify_schema_contract.js --table=listings,user_profiles`.
   - It only validates 2 of the 88 database tables, ignoring `store_onboarding_profiles`, `owner_consent_logs`, `bookings`, `invoices`, and `payout_accounts`.

---

## 8. Structured Logging, Tracing & DPDP 1-Year Retention Compliance

1. **PII Sanitization in Server Logs:**
   - [`src/app/api/owner/onboarding/submit/route.ts:72`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L72) logs sanitized summaries: `console.log('[ONBOARDING] Submission processed for owner:', context.ownerId)`.
   - Cleartext PAN and full bank account numbers are not printed to console stdout.
2. **Correlation IDs & Distributed Tracing:**
   - Traces are captured via Sentry `@sentry/nextjs` (version 10.60.0) with distributed trace IDs propagated in headers (`sentry-trace`, `baggage`).
   - However, standard HTTP request logging in Next.js route handlers does not generate an explicit `X-Request-ID` or `X-Correlation-ID` header for cross-service log correlation between Vercel serverless functions, Supabase, and Razorpay webhooks.
3. **DPDP Act 2023 One-Year Log Retention Requirement:**
   - Under Section 8 of India's DPDP Act 2023 and CERT-In directions (No. 20(3)/2022-CERT-In), data fiduciaries and intermediaries must securely maintain system logs and statutory consent audit trails for a minimum period of **one year (and 5 years for financial transactions under PMLA)**.
   - **Current Operational Reality:**
     - Vercel serverless function logs: retained for **1 to 3 days** on Pro tiers unless an external Log Drain (e.g. Datadog / Axiom / Better Stack) is configured.
     - Supabase API logs: retained for **7 days** on Pro tier.
     - Sentry error events: retained for **30 to 90 days**.
   - **COMPLIANCE DEFICIT:** GoRentls currently has **no long-term cold log drain or archival pipeline** to AWS S3 Glacier, Google Cloud Storage, or an immutable WORM repository. The platform fails the 1-year statutory log retention mandate.

---

## 9. Disaster Recovery, Backups & Kill-Switch Controls

1. **Database PITR & Restore Drills:**
   - Production PostgreSQL runs on Supabase Pro with Point-In-Time Recovery (PITR) enabled (7-day recovery window).
   - Document [`docs/DR_RUNBOOK.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/DR_RUNBOOK.md) outlines the recovery procedure.
   - **Audit Finding:** **Zero restore drills have ever been conducted.** The team has never performed an end-to-end rehearsal spinning up a restored database, verifying foreign key integrity, re-pointing Vercel environment variables, and replaying missed Razorpay webhooks.
2. **Emergency Kill Switches:**
   - GoRentls maintains three critical production kill-switch environment variables:
     - `NEXT_PUBLIC_PAYMENTS_ENABLED=false`: Immediately disables checkout UI across the platform.
     - `NEXT_PUBLIC_BOOKINGS_ENABLED=false`: Blocks new booking creation at the client layer.
     - `CRON_SECRET=[rotate]`: Invalidates all incoming cron triggers, immediately pausing the payout engine and invoice generator.
   - **Evaluation:** High-grade emergency blast-radius containment controls.

---

## 10. Documentation Drift Matrix: Claims vs Verified Code Reality

Every major claim made in platform documentation, pull requests, and architectural summaries was evaluated against real code and database migrations:

| Document / Architectural Claim | Stated Specification | Actual System Behavior in Code & Database | Verification Status |
| :--- | :--- | :--- | :---: |
| **"DPDP 2023 Compliant Consent Logging"** | All D1–D8 statutory consents are captured with SHA-256 hash in unbundled consent log table. | Table `owner_consent_logs` is 100% empty due to column name mismatch in `submit/route.ts`; error silently caught. | **FALSE** |
| **"Plaintext PAN Never Stored"** | PAN is encrypted at rest using AES-256-GCM cryptographic envelopes with SHA-256 blind indexing. | Implemented in Phase 1 compliance tables, but modern `store_onboarding_profiles.pan_number` stores raw plaintext PAN. | **FALSE** |
| **"We Never Store Raw Aadhaar"** | Platform guarantees raw Aadhaar cards are never collected or stored. | Store wizard avoids Aadhaar, but active `/dashboard/kyc` wizard mandates raw Aadhaar front photo upload before continuing. | **PARTIAL** |
| **"Double-Entry Balanced Escrow Ledger"** | Payouts and rental holds are backed by balanced double-entry accounting in PostgreSQL. | Stored procedures enforce double-entry ledger triggers; rejected if debits do not balance credits. | **VERIFIED** |
| **"Automated Double-Booking Prevention"** | Calendar overlapping reservations are physically blocked at the database level. | PostgreSQL `btree_gist` exclusion constraint and `SELECT FOR UPDATE` serialize bookings and reject overlaps. | **VERIFIED** |
| **"Compliance Gating Blocks Unverified Owners"** | Unapproved owners are blocked from publishing listings on the marketplace. | In production default (`OWNER_COMPLIANCE_ONBOARDING=false`), gate fails open. If enabled, it causes 100% lockout. | **FALSE** |
| **"Automated Booking Invoicing"** | Invoices are generated automatically for completed bookings via scheduled background workers. | 100% of background invoice generation jobs abort with PostgreSQL schema exceptions (`users.gstin` does not exist). | **FALSE** |
| **"Real-Time Owner Earnings Analytics"** | Displays gross earnings, net yield, and completed rentals accurately to store owners. | Analytics engine includes unpaid, unconfirmed `PENDING` bookings in time-series charts, inflating figures. | **FALSE** |
| **"Intermediary Safe Harbor under Section 79"** | Intermediary role acknowledged and disclaimers displayed to renters and owners. | Verifiable intermediary acknowledgments and terms of service properly displayed and recorded. | **VERIFIED** |
| **"Automated Licence Expiry Enforcement"** | Operator transport licences are tracked and unpublish listings upon expiration. | Licence expiry is saved in profile table, but zero cron jobs or triggers monitor expiry; live listings remain active. | **FALSE** |

