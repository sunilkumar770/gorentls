# Remediation Plan: GoRentls Owner Flow & Operations

**Document ID:** GO-RENTLS-REM-PLAN-2026  
**Author:** Staff Lead Architect, Principal Security Engineer & Delivery Owner  
**Target:** Owner Onboarding, Compliance, Listings, Payouts, Security, Observability  
**Baseline Date:** October 2026  

---

## 1. Remediation Matrix & Execution Sequence

| Phase | Finding ID | Severity | Area | Issue Summary | Canonical Remediation Action | Files / Migrations Affected |
| :---: | :---: | :---: | :---: | :--- | :--- | :--- |
| **Phase 1 (P0)** | **F-01** | CRITICAL | S3 | Plaintext PAN in `store_onboarding_profiles` | Replace `pan_number` with `pan_ciphertext`, `pan_hash`, `pan_last4`. Call `encryptSensitiveField()` before insert. | Migration: `20261022160000_p0_pan_encryption_and_consent.sql`; `submit/route.ts` |
| **Phase 1 (P0)** | **F-02** | CRITICAL | S5 | Plaintext Bank Account in `owner_payout_accounts` | Drop raw `account_number`. Store only `bank_account_number_masked` and gateway `fund_account_id`. | Migration: `20261022160000_p0_pan_encryption_and_consent.sql`; `setup-fund-account/route.ts` |
| **Phase 1 (P0)** | **F-03** | CRITICAL | S3 | Silent failure of statutory consent logging | Refactor insert to write to 8 unbundled boolean columns (`d1_business_identity`..`d8`). Fail closed on error. | `src/app/api/owner/onboarding/submit/route.ts` |
| **Phase 1 (P0)** | **F-04** | CRITICAL | S3/S6 | Listing Activation Gate Paradox | Update `evaluateListingActivationGate()` to evaluate `store_onboarding_profiles`. Update admin approval action. Default fail closed. | `src/lib/compliance/gates.ts`; `src/app/actions/admin.ts`; `src/lib/compliance/featureFlags.ts` |
| **Phase 1 (P0)** | **F-06** | HIGH | S8 | Complete failure of Owner Payouts Page | Fix queries on `owner_payout_accounts.owner_id`, compute booking escrow via listing IDs, bind modal form. | `src/app/(dashboard)/owner/payouts/page.tsx` |
| **Phase 1 (P0)** | **F-08** | HIGH | S7 | Invoicing cron crashes on non-existent `users.gstin` | Fix select to query `user_profiles(gst_number)` or join `store_onboarding_profiles(gstin)`. | `src/services/invoicing.ts`; `src/app/api/jobs/generate-invoices/route.ts` |
| **Phase 1 (P0)** | **F-10** | HIGH | S1/S10 | Middleware early exit leaves `/api/*` unprotected | Add edge JWT authentication matcher for `/api/owner/*` and `/api/admin/*`. | `src/middleware.ts` |
| **Phase 2 (P1)** | **F-05** | HIGH | S4 | Aadhaar collection vs public DPDP guarantees | Remove Aadhaar upload requirement in KYC. Rely on PAN, bank proof, and Google Maps address. | `src/app/(dashboard)/owner/kyc/page.tsx` |
| **Phase 2 (P1)** | **F-07** | HIGH | S8 | Analytics charts inflated by unpaid `PENDING` bookings | Remove `PENDING` and `PENDING_PAYMENT` from `isRevenueState` in `getOwnerAnalytics()`. | `src/app/actions/analytics.ts` |
| **Phase 2 (P1)** | **F-09** | HIGH | S6 | Vehicle moratorium vs UI constants dissonance | Deprecate commercial vehicle categories from UI constants and wizard selectors until licence obtained. | `src/constants/index.ts`; `StoreOnboardingWizard.tsx` |
| **Phase 2 (P1)** | **F-12** | MEDIUM | S2 | Parallel wizard navigation fragmentation | Redirect all legacy KYC routes (`/dashboard/kyc`, `/owner/kyc`, `/owner/onboarding`) to canonical `/owner/verification`. | `src/app/(dashboard)/dashboard/kyc/page.tsx`; `src/app/(public)/owner-verification/page.tsx` |
| **Phase 2 (P1)** | **F-15** | MEDIUM | S10 | Silent error swallowing in route handlers | Replace silent `console.warn` catch blocks with structured transaction rollbacks and HTTP 500 responses. | `src/app/api/owner/onboarding/submit/route.ts` |
| **Phase 2 (P1)** | **F-23** | MEDIUM | S6 | EXIF geolocation metadata leak on images < 150KB | Remove file-size compression bypass; force all uploaded images through canvas rasterization. | `src/lib/image-compressor.ts` |
| **Phase 3 (P2)** | **F-11** | MEDIUM | S3/S4 | Multi-table schema split-brain & redundancy | Consolidate duplicate tables into single canonical sources of truth. | Database consolidation migration |
| **Phase 3 (P2)** | **F-14** | MEDIUM | S10 | Absence of real-database integration tests | Add automated PostgreSQL test container runner for API route integration testing. | `gorentals-frontend/__tests__/integration/` |
| **Phase 3 (P2)** | **F-16** | LOW | S9 | Missing composite index on bookings table | Add `idx_bookings_listing_status_end_date` on `public.bookings(listing_id, status, end_date)`. | Migration SQL |

---

## 2. Canonical Identity & Architecture Choices

1. **Canonical Onboarding Profile Table:**  
   `public.store_onboarding_profiles` is the sole canonical store profile. Legacy `public.owner_kyc_applications` and `public.business_owners` are deprecated.
2. **Canonical Consent Table:**  
   `public.owner_consent_logs` is the sole canonical statutory consent journal. It tracks unbundled D1–D8 consent records with SHA-256 agreement digests, IP addresses, and user-agent strings.
3. **Canonical Payout Account Table:**  
   `public.owner_payout_accounts` is the sole canonical payout metadata table. Raw account numbers are completely removed; only masked account numbers and gateway `fund_account_id` tokens are stored.
4. **Canonical Onboarding User Interface:**  
   `/owner/verification` (mounting `StoreOnboardingWizard.tsx`) is the single canonical onboarding UI. All other KYC entry points redirect here.
5. **Canonical Publication Gate:**  
   `evaluateListingActivationGate()` strictly fails closed. A listing can only be published if:
   - `store_onboarding_profiles.onboarding_status === 'APPROVED'`
   - The listing category is whitelisted.
   - Database-level RLS trigger `guard_listing_status_update()` physically rejects unverified status updates.

---

## 3. Phased Execution Roadmap

- **Phase 1: P0 Core Security, Financial & Compliance Remediation (Immediate)**
  - Implement Migration `20261022160000_p0_pan_encryption_and_consent.sql`.
  - Fix `submit/route.ts` for encrypted PAN and unbundled `owner_consent_logs`.
  - Fix `setup-fund-account/route.ts` to tokenize bank accounts.
  - Fix `gates.ts`, `featureFlags.ts`, and `admin.ts` to fail closed and inspect `store_onboarding_profiles`.
  - Fix `owner/payouts/page.tsx` and `invoicing.ts`.
  - Add edge JWT verification for `/api/owner/*` in `middleware.ts`.
  - Add regression tests proving exploits and crashes are closed.
- **Phase 2: P1 UX, Navigation, Analytics & Privacy Alignment**
  - Fix `analytics.ts` revenue formula (`isRevenueState`).
  - Purge Aadhaar upload requirement in KYC.
  - Redirect all KYC entry points to `/owner/verification`.
  - Remove file size bypass in `image-compressor.ts` (EXIF stripping).
  - Add integration tests.
- **Phase 3: P2 Long-Term Hardening & Cleanup**
  - Database schema cleanup.
  - Add missing composite index on bookings.
  - Complete rollback scripts.
