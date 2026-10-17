# Project: GoRentls Full-Stack Codebase Audit & Auto-Remediation

## Architecture
GoRentls is a full-stack peer-to-peer equipment and vehicle rental platform composed of:
1. **Backend Database & Migrations (`supabase/migrations/`)**: PostgreSQL schema, Row Level Security (RLS) policies, database triggers, security definer functions, and migration replay sequencing.
2. **Frontend Application (`gorentals-frontend/`)**: Next.js 14 App Router, TypeScript, Tailwind CSS v4, Radix UI primitives, Lucide icons, React Hook Form, and Zod validation boundaries.
3. **Data Layer & Services (`gorentals-frontend/src/`)**: Supabase client (`src/lib/supabase/`), server actions (`src/app/actions/`), API route handlers (`src/app/api/`), and domain services (`src/services/`).
4. **Verification & Testing Harness (`gorentals-frontend/__tests__/`)**: Vitest unit/integration test suite (938+ tests), Playwright/E2E configs, and Next.js Webpack production build.

---

## Feature Inventory
Every feature and defect identified during the Survey Phase is inventoried below with its assigned milestone.

| # | Feature / Hazard | Description | Milestone | Source |
|---|------------------|-------------|-----------|--------|
| 1 | Idempotent Replay on `trust_scores` | Fix view vs table collision between `20260603120000` and `20260603120001` via `DROP VIEW IF EXISTS public.trust_scores CASCADE;` | M1 | survey (explorer_1) |
| 2 | Check Constraint on `bookings_status_check` | Add `'RETURNED'` to `bookings_status_check` in migration to allow renter returns without unhandled SQL exceptions | M1 | survey (explorer_1) |
| 3 | Relation Creation for `handover_logs` | Create missing PostgreSQL table `handover_logs` with proper RLS policies, indexes, and foreign keys | M1 | survey (explorer_1) |
| 4 | Fix Non-Existent Column in `createBookingAction` | Remove `payment_model` from `.select()` query on `listings` in `src/app/actions/bookings.ts` | M1 | survey (explorer_1) |
| 5 | Fix Column in Owner KYC Turnover Calculation | Update `src/app/api/owner/kyc/turnover/route.ts` to query `gross_amount` instead of `amount` on `payouts` | M1 | survey (explorer_1) |
| 6 | Align Reviews Schema Contract | Correct mismatched columns (`owner_id`, `comment`, `dispute_reason`) and status values in `src/services/reviews.ts` | M1 | survey (explorer_1) |
| 7 | Secure Search Path on DB Functions | Add explicit `SET search_path = public, pg_temp;` on all `SECURITY DEFINER` functions in migrations | M1 | survey (explorer_1) |
| 8 | Prevent Sensitive Data Leakage in Auth Service | Remove `.select('*')` on `users` table in `src/services/auth.ts` to prevent transmitting `password_hash` to browser client | M1 | survey (explorer_1) |
| 9 | Resolve Schema Drift | Apply missing columns (`recovery_sent_at`, `invoice_url`, `tax_amount`) and verify sync via `verify_schema_contract.js` | M1 | survey (explorer_1) |
| 10 | Root Viewport Safe Area Support | Add `viewportFit: "cover"` to `viewport` export in `src/app/layout.tsx` for iOS Safari notch/home indicator compatibility | M2 | survey (explorer_2) |
| 11 | Define Safe Area Utility Classes | Declare `@utility pb-safe` and `@utility pt-safe` in `src/app/globals.css` using `env(safe-area-inset-*)` | M2 | survey (explorer_2) |
| 12 | Standardize Stacking Context & Z-Index Tokens | Map `--z-modal: 300`, `--z-sticky: 200`, `--z-toast: 400` in globals/tokens; adjust `Navbar` to `z-[200]`, modals/sheets to `z-[300]`, and `Toaster` to `zIndex: 400` | M2 | survey (explorer_2) |
| 13 | Resolve In-Page Sticky Header Collisions | Fix `/search` sticky filter top offset below fixed `Navbar`, and eliminate duplicate sticky headers in `checkout/[id]/page.tsx` | M2 | survey (explorer_2) |
| 14 | Fix Address Autocomplete Menu Clipping & Background | Make `overflow-hidden` optional on `Card.tsx`; define `--surface` and `--surface-hover` tokens so autocomplete dropdowns render opaque | M2 | survey (explorer_2) |
| 15 | WCAG 2.1 AA Touch Target Compliance | Standardize all interactive buttons, chips, calendar cells, theme toggles, and modal close buttons to minimum 44x44px touch targets | M2 | survey (explorer_2) |
| 16 | Prevent Keyboard Auto-Zoom & Viewport Glitches | Ensure input font sizes are at least 16px (`text-base md:text-sm`); update `MobileChat.tsx` to `h-[100dvh]`; expand `BottomNav.tsx` focus listeners | M2 | survey (explorer_2) |
| 17 | Desktop Checkout Submission CTA | Add primary submission button to Desktop Invoice Summary column in `src/app/checkout/page.tsx` | M3 | survey (explorer_3) |
| 18 | Interactive Feedback on `/book/page.tsx` | Remove silent `pointer-events-none` on booking CTAs; show informative toast/alert when dates are unselected | M3 | survey (explorer_3) |
| 19 | Error Toast Feedback on `/listings/[id]` | Display error toast notification when user attempts to book without selecting start/end dates | M3 | survey (explorer_3) |
| 20 | KYC Review Validation Transparency | Explain required statutory consent when submit button is disabled; add smooth scroll to consent checkbox | M3 | survey (explorer_3) |
| 21 | Smooth Scrolling on Validation Errors in Forms | Implement automatic smooth scrolling to the first invalid field in `owner/listings/[id]/edit` and `dashboard/profile` | M3 | survey (explorer_3) |
| 22 | Eliminate Silent Returns in Dispute & Contact Forms | Replace silent early `return;` statements with error toasts in `my-rentals/[id]/dispute` and `contact/ContactForm.tsx` | M3 | survey (explorer_3) |
| 23 | Comprehensive Automated E2E Regression Suite | Author automated Vitest suites covering R1-R4 remediation in `gorentals-frontend/__tests__/remediation/` | M4 | survey (explorer_3) |
| 24 | Zero Error Next.js Webpack Production Build | Validate that `npx next build --webpack` compiles with 0 TypeScript errors, 0 ESLint errors, across all 85+ routes | M4 | survey (explorer_3) |

---

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Database Migrations & Schema Contract Remediation | Items 1-9: SQL migrations, `handover_logs` DDL, `bookings_status_check`, column corrections in bookings/payouts/reviews, secure search paths, auth leak prevention | none | DONE |
| M2 | Frontend UI Stacking & Viewport Polish | Items 10-16: `viewportFit`, `pb-safe`, z-index hierarchy, sticky headers, `Card` overflow clipping, 44x44px touch targets, mobile keyboard handling | none | DONE |
| M3 | Form Progression & Silent Failure Elimination | Items 17-22: Desktop checkout CTA, interactive feedback on booking buttons, error toasts, KYC review feedback, smooth scroll on form error, dispute/contact forms | M1, M2 | DONE |
| M4 | E2E Testing Track, Regression Hardening & Production Build Health | Items 23-24: TDD automated test suites in `__tests__/remediation/`, 100% pass of existing 938 tests, clean Next.js Webpack build across 85+ routes | M1, M2, M3 | DONE |

---

## Interface Contracts

### Database ↔ Backend Services & Server Actions
- Relation `handover_logs`:
  ```sql
  CREATE TABLE IF NOT EXISTS public.handover_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    log_type TEXT NOT NULL CHECK (log_type IN ('PICKUP', 'RETURN')),
    logged_by UUID NOT NULL REFERENCES auth.users(id),
    item_condition TEXT,
    evidence_images TEXT[] DEFAULT '{}',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE public.handover_logs ENABLE ROW LEVEL SECURITY;
  ```
- `bookings.status`: Must include `'RETURNED'` in `bookings_status_check`.
- `listings`: Does NOT have column `payment_model`. Client queries must only request valid columns (`owner_id, status, is_bookable, is_published, is_available, state, location`).
- `payouts`: Queries must request `gross_amount, net_amount, status, created_at` (never `amount`).
- `reviews`: Queries must match `booking_id, reviewer_id, rating, review_text, created_at`.

### Frontend Layout & Stacking Contracts
- `globals.css`:
  - `@utility pb-safe { padding-bottom: env(safe-area-inset-bottom); }`
  - `@utility pt-safe { padding-top: env(safe-area-inset-top); }`
- Z-Index Scale:
  - Base / Content: `z-0` to `z-30`
  - Sticky Headers / In-page Bars: `z-[40]` (or `z-sticky: 200` mapped)
  - Public Fixed Navbar: `z-[200]`
  - Modal Backdrops / Sheets / Drawers: `z-[300]` (must be > Navbar)
  - Toast Notifications: `z-[400]` (must be highest on screen)
- Touch Targets:
  - All interactive buttons, chips, icons must have `min-h-[44px] min-w-[44px]` (or accessible touch target wrapper).

---

## Code Layout

- `supabase/migrations/`: Database schema definitions, idempotent migrations, DDL, RLS policies.
- `gorentals-frontend/src/app/`: Next.js 14 App Router routes and pages.
- `gorentals-frontend/src/components/`: Reusable React components (UI primitives, layout, booking, forms).
- `gorentals-frontend/src/services/`: Client-side data services (auth, reviews, bookings).
- `gorentals-frontend/src/styles/`: Global CSS and design tokens.
- `gorentals-frontend/__tests__/`: Vitest test suites. New audit and regression suites located in `__tests__/remediation/`.
