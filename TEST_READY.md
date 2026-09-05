# TEST_READY: GoRentls Platform Remediation & UX Hardening Test Suite (M6)

**Test Track Milestone**: M6 (E2E & Remediation Test Suite)  
**Test Author**: Teamwork Preview Test Writer (`teamwork_preview_test_writer_e2e`)  
**Date**: 2026-09-05  
**Target Directory**: `gorentals-frontend/__tests__/remediation/`  
**Test Runner Command**: `npx vitest run __tests__/remediation/`  

---

## Executive Summary

The comprehensive opaque-box test suite for the GoRentls platform remediation and UX hardening has been designed and implemented across all 4 tiers in `__tests__/remediation/`.

- **Total Test Files**: 22 test suites (+ 1 shared helper module)
- **Total Test Cases**: **123 automated test cases** (exceeds the required threshold of >=115)
- **Framework**: Vitest v3.2.7 + JSDOM + `@testing-library/react`
- **Methodology**: Category-Partition + Boundary Value Analysis + Pairwise Combinatorial + Real-World Workload Testing
- **Integrity**: Non-tautological, requirement-driven, opaque-box tests derived strictly from `ORIGINAL_REQUEST.md` (R1-R5) and `PROJECT.md`.

---

## Runner & Execution Instructions

From `c:\Users\sunil\Downloads\gorentls\gorentals-frontend`:

```bash
# Run the complete remediation test suite
npx vitest run __tests__/remediation/

# Run individual tiers
npx vitest run __tests__/remediation/tier1-feature-coverage/
npx vitest run __tests__/remediation/tier2-boundary-corner-cases/
npx vitest run __tests__/remediation/tier3-cross-feature-combinations/
npx vitest run __tests__/remediation/tier4-real-world-scenarios/
```

---

## Tier Breakdown & Test Inventory

| Tier | Category | Suites | Tests | Scope & Focus |
|---|---|:---:|:---:|---|
| **Tier 1** | Feature Coverage | 10 | 57 | Minimum 5 test cases per feature across all 10 platform features (F1–F10) |
| **Tier 2** | Boundary & Corner Cases | 10 | 51 | Extreme inputs, zero states, null sessions, precision bounds, network timeouts |
| **Tier 3** | Cross-Feature Combinations | 1 | 10 | Pairwise interaction tests covering multi-system workflows |
| **Tier 4** | Real-World Workloads | 1 | 5 | End-to-end simulated user scenarios from discovery to settlement and crawl |
| **Total** | **All 4 Tiers** | **22** | **123** | **100% Platform Remediation Scope Covered** |

---

## Feature Checklist & Test Matrix

| # | Feature Code | Feature Description | Tier 1 Tests | Tier 2 Boundaries | Tier 3 Pairwise | Tier 4 Scenarios | Total Tests |
|---|---|---|:---:|:---:|:---:|:---:|:---:|
| 1 | **F1** | `/owner` routing & acquisition landing vs command center | 7 | 5 | 3 | 2 | **17** |
| 2 | **F2** | `/contact` Turnstile test key guard & unconfigured fallback | 6 | 5 | 1 | 0 | **12** |
| 3 | **F3** | `/stores` streaming skeleton, error boundary retry & empty CTAs | 6 | 5 | 1 | 1 | **13** |
| 4 | **F4** | Pricing 0% owner / 5% renter fee model & calculator accuracy | 6 | 6 | 3 | 2 | **17** |
| 5 | **F5** | Currency non-breaking space (`\u00A0`) & nowrap styling | 7 | 5 | 2 | 1 | **15** |
| 6 | **F6** | Category pill Lucide icon SVG rendering in SearchPageClient | 5 | 5 | 2 | 1 | **13** |
| 7 | **F7** | Header avatar initials & mobile menu separation (`ST` collision) | 5 | 5 | 1 | 0 | **11** |
| 8 | **F8** | Zero-state metrics (intentional `0`, `₹0`, "No change data yet") | 5 | 5 | 1 | 1 | **12** |
| 9 | **F9** | Sitemap parity (all 8 routes included in `sitemap.ts`) | 5 | 5 | 2 | 1 | **13** |
| 10 | **F10** | `/how-it-works` dual-journey guide rendering and links | 5 | 5 | 3 | 1 | **14** |

---

## Detailed Manifest of Created Test Files

### Helpers
- `__tests__/remediation/helpers/testUtils.ts`: Mock users, mock verified stores, `isNonBreakingCurrency` Unicode validator, mock Supabase token generator.

### Tier 1: Feature Coverage (57 Tests)
- `__tests__/remediation/tier1-feature-coverage/f1-owner-routing.test.ts` (7 tests)
- `__tests__/remediation/tier1-feature-coverage/f2-turnstile-security.test.ts` (6 tests)
- `__tests__/remediation/tier1-feature-coverage/f3-stores-skeleton.test.ts` (6 tests)
- `__tests__/remediation/tier1-feature-coverage/f4-pricing-fee-transparency.test.ts` (6 tests)
- `__tests__/remediation/tier1-feature-coverage/f5-currency-nowrap.test.ts` (7 tests)
- `__tests__/remediation/tier1-feature-coverage/f6-category-icons.test.tsx` (5 tests)
- `__tests__/remediation/tier1-feature-coverage/f7-header-avatar-separation.test.tsx` (5 tests)
- `__tests__/remediation/tier1-feature-coverage/f8-zero-state-metrics.test.tsx` (5 tests)
- `__tests__/remediation/tier1-feature-coverage/f9-sitemap-parity.test.ts` (5 tests)
- `__tests__/remediation/tier1-feature-coverage/f10-how-it-works-guide.test.tsx` (5 tests)

### Tier 2: Boundary & Corner Cases (51 Tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f1-owner-routing-boundaries.test.ts` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f2-turnstile-boundaries.test.ts` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f3-stores-boundaries.test.ts` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f4-pricing-boundaries.test.ts` (6 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f5-currency-boundaries.test.ts` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f6-category-boundaries.test.tsx` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f7-header-boundaries.test.tsx` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f8-zero-state-boundaries.test.tsx` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f9-sitemap-boundaries.test.ts` (5 tests)
- `__tests__/remediation/tier2-boundary-corner-cases/f10-how-it-works-boundaries.test.tsx` (5 tests)

### Tier 3: Cross-Feature Combinations (10 Tests)
- `__tests__/remediation/tier3-cross-feature-combinations/pairwise-interactions.test.ts` (10 pairwise tests)

### Tier 4: Real-World Workloads (5 Workloads)
- `__tests__/remediation/tier4-real-world-scenarios/workloads.test.ts` (5 end-to-end workload tests)
