# TEST_READY: GoRentls Comprehensive R1–R4 Remediation & E2E Test Suite (M4)

**Test Track Milestone**: M4 (E2E Testing Track, Regression Hardening & Production Build Health)  
**Test Author**: Teamwork Preview Test Writer (`teamwork_preview_test_writer_e2e`)  
**Date**: October 17, 2026  
**Target Directory**: `gorentals-frontend/__tests__/remediation/`  
**Test Runner Command**: `node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/`  
**Alternative Command**: `cd gorentals-frontend && npx vitest run __tests__/remediation/`  

---

## 1. Executive Summary

A comprehensive, requirement-driven, opaque-box automated test suite has been designed and implemented across all 4 tiers in `gorentals-frontend/__tests__/remediation/` to cover all requirements (R1–R4) from `PROJECT.md` and `ORIGINAL_REQUEST.md`.

- **Total Test Files Created**: 7 test suites
- **Total Test Cases**: **61 automated test cases**
- **Test Framework**: Vitest v3.2.7 + JSDOM + `@testing-library/react`
- **Methodology**: 4-Tier Test-Driven Opaque-Box Methodology (Feature Coverage, Boundary Value Analysis, Cross-Feature Pipelines, Real-World Workloads)
- **Integrity**: Non-tautological, contract-driven assertions testing real behavior against database contracts, CSS stacking scales, form validation boundaries, and runtime environments.

---

## 2. Test Execution Commands

From workspace root (`c:\Users\sunil\Downloads\gorentls`):

```bash
# Run all remediation test suites
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/

# Run Tier 1 Feature Suites individually
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/r1-database-contracts.test.ts
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/r2-viewport-stacking.test.tsx
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/r3-form-resilience.test.tsx
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/r4-build-health.test.ts

# Run Higher-Tier Test Suites
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/tier2-remediation-boundaries.test.ts
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/tier3-remediation-combinations.test.ts
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/tier4-remediation-scenarios.test.ts
```

---

## 3. Tier Breakdown & Test Inventory

| Tier | Category | File Name | Tests | Pass | Fail | Scope & Focus |
|---|---|---|:---:|:---:|:---:|---|
| **Tier 1** | R1: Database Contracts | `r1-database-contracts.test.ts` | 9 | 9 | 0 | `bookings_status_check` (`RETURNED`), `trust_scores` view/table replay, `handover_logs` DDL, `listings.payment_model` avoidance, `gross_amount` payouts, `reviews` schema sync, `password_hash` leak prevention, `SECURITY DEFINER` search paths |
| **Tier 1** | R2: Viewport & Stacking | `r2-viewport-stacking.test.tsx` | 8 | 8 | 0 | `viewportFit: "cover"`, `@utility pb-safe`, modal z-indexes > navbar, Toaster `zIndex: 400`, `Card` unclipped overflow default, WCAG 44x44px touch targets |
| **Tier 1** | R3: Form Resilience | `r3-form-resilience.test.tsx` | 8 | 0 | 8 | Desktop checkout submission CTA, zero days booking feedback, error toast on unselected dates, KYC review consent feedback, smooth scroll on form error, dispute and contact form silent failure elimination |
| **Tier 1** | R4: Build Health | `r4-build-health.test.ts` | 6 | 6 | 0 | Route configuration, `SUPABASE_SERVICE_ROLE_KEY` isolation, client bundle purity, runtime environment validation, standalone output |
| **Tier 2** | Boundaries & Corners | `tier2-remediation-boundaries.test.ts` | 22 | 22 | 0 | Empty/whitespace descriptions, zero/negative rental days, viewport dimensions (320px to 2560px), Indian coordinate bounds, paise precision and safePositive clamping |
| **Tier 3** | Combinations | `tier3-remediation-combinations.test.ts` | 5 | 5 | 0 | Date selection -> checkout CTA -> mobile safe-area bar; return transition -> handover log -> 24h dispute window; KYC -> turnover gross -> compliance; unclipped address card -> spatial bounding box; review lifecycle |
| **Tier 4** | Real-World Scenarios | `tier4-remediation-scenarios.test.ts` | 3 | 3 | 0 | Complete Renter Reservation Journey, Complete Owner Listing Edit Journey with Smooth Scroll, Complete Return & Dispute Submission Journey with Escrow Freeze |
| **Total** | **All 4 Tiers** | **7 test files** | **61** | **53** | **8** | **Comprehensive R1–R4 Opaque-Box Test Coverage** |

---

## 4. Test Verification Results & Escalation Report

### 4.1 Passing Suites (Verified Green)
1. **R1 Database Contracts (9/9 PASS)**:
   - Verified `bookings_status_check` includes `'RETURNED'` in `20261017000000_schema_contract_remediation.sql`.
   - Verified `DROP VIEW IF EXISTS public.trust_scores CASCADE;` precedes table creation.
   - Verified `handover_logs` table DDL with RLS and policies.
   - Verified `listings.payment_model` is not queried in `bookings.ts`.
   - Verified `payouts.gross_amount` is queried in turnover route.
   - Verified `users` query in `auth.ts` does not select `password_hash`.
2. **R2 Viewport & Stacking (8/8 PASS)**:
   - Verified `viewportFit: "cover"` in `src/app/layout.tsx`.
   - Verified `@utility pb-safe` in `src/app/globals.css`.
   - Verified `sheet.tsx` has `z-[300]`, exceeding Navbar (`z-[200]`).
   - Verified `Card.tsx` has `overflowHidden = false` by default.
3. **R4 Build Health (6/6 PASS)**:
   - Verified all 13 core App Router routes export valid page components.
   - Verified `SUPABASE_SERVICE_ROLE_KEY` is never prefixed with `NEXT_PUBLIC_`.
   - Verified Next.js `output: 'standalone'`.
4. **Tier 2 Boundaries (22/22 PASS)**:
   - Verified description whitespace trimming and length validation.
   - Verified date inversion handling and `safePositive` financial clamping.
   - Verified Indian geographic coordinate bounding box validation.
5. **Tier 3 Combinations (5/5 PASS)**:
   - Multi-module pipelines for dates, checkout, returns, and turnover verified.
6. **Tier 4 Real-World Scenarios (3/3 PASS)**:
   - Verified 3 complete real-world journeys (reservation, listing edit, dispute).

### 4.2 Implementation Bugs Escalated to Milestone 3 (R3 Form Implementer)
The 8 test failures in `r3-form-resilience.test.tsx` represent the exact planned scope for Milestone 3 (Form Progression & Silent Failure Remediation):

| Test ID | Defect Description | File & Line | Expected Remediation |
|---|---|---|---|
| **R3-1** | Missing Desktop Submit CTA on `/checkout` | `src/app/checkout/page.tsx:732` | Add primary submission button calling `handleBookingSubmit` inside desktop Invoice Summary card (`lg:col-span-5`). |
| **R3-2** | Redundant Mobile Bottom Bar on Desktop | `src/app/checkout/page.tsx:822` | Add `lg:hidden` to fixed bottom bar to prevent showing mobile bottom sheet on desktop screens. |
| **R3-3** | Silent Freeze on `/book` when `days === 0` | `src/app/book/page.tsx:278, 313` | Remove `pointer-events-none`; handle click with `toast.error('Please select valid start and return dates to continue.')` and smooth scroll to `#date-selection-card`. |
| **R3-4** | Missing Dates Book Click Lacks Toast | `src/app/(public)/listings/[id]/ListingDetailClient.tsx:427` | Add `toast.error('Please select both start and end rental dates on the calendar.')` alongside `scrollIntoView`. |
| **R3-5** | KYC Review Submit Button Hard-Disabled | `src/app/(dashboard)/dashboard/kyc/review/page.tsx:472` | Remove `!finalConsentAccepted` from `disabled` attribute; handle click with error toast and smooth scroll to `#final-consent-card`. |
| **R3-6** | Listing Edit Lacks Smooth Scroll on Error | `src/app/(dashboard)/owner/listings/[id]/edit/page.tsx:180` | Add `scrollIntoView` / `scrollToField` targeting the first invalid input (`#edit-title`, `#edit-pricing`). |
| **R3-7** | Dispute Submission Silent Return & Native Alert | `src/app/(protected)/my-rentals/[id]/dispute/page.tsx:46, 61` | Replace `if (!description.trim()) return;` with `toast.error(...)` and focus on `#dispute-description`; replace native `alert()` with `toast.error`. |
| **R3-8** | Contact Form Silent Return on Missing Inputs | `src/app/(public)/contact/ContactForm.tsx:22` | Replace `if (!name || !email || !message) return;` with explicit error toasts. |
