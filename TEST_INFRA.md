# GoRentls End-to-End (E2E) Test Infrastructure & Architecture (R1–R4 Remediation)

## 1. Overview & Testing Philosophy
GoRentls is a full-stack peer-to-peer equipment and vehicle rental marketplace architected across:
1. **Frontend Application Layer (`gorentals-frontend/`)**: Next.js 14/16 App Router, React 19, TypeScript, Tailwind CSS v4, Lucide Icons, React Hook Form, and Zod validation boundaries.
2. **Data & Backend Services Layer (`gorentals-frontend/src/`)**: Supabase Client & Admin SDKs, Server Actions (`src/app/actions/`), API route handlers (`src/app/api/`), Domain Services (`src/services/`), and Payment Engine (Razorpay).
3. **Database & Persistence Layer (`supabase/migrations/`)**: PostgreSQL 15, PostGIS spatial indexing, Row Level Security (RLS) policies, Stored Procedures (`SECURITY DEFINER` transactional functions), and append-only audit ledgers.

To verify system correctness, prevent silent user traps, guarantee schema contract integrity, and eliminate UI stacking collisions, GoRentls enforces a **4-Tier Opaque-Box Automated Testing Strategy**. The opaque-box approach tests all modules from the perspective of real external consumers (renters, owners, admins, mobile viewports, and database clients) without coupling to internal volatile implementation details.

---

## 2. 4-Tier Test Classification Matrix

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                      GoRentls R1-R4 Remediation Test Architecture                      │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ Tier 4: Real-World Scenarios (End-to-End User Journeys)                                │
│   • Complete Renter Reservation Journey (Search → Calendar → Checkout CTA → Booked)  │
│   • Complete Owner Listing Edit Journey (Edit Form → Validation Scroll → Save)        │
│   • Complete Return & Dispute Journey (Return → Handover Log → 24h Window → Dispute)   │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ Tier 3: Cross-Feature Combinations (Pairwise & Multi-System Pipelines)                 │
│   • Date Selection → Desktop/Mobile Checkout CTA → Mobile Safe-Area Insets (`pb-safe`)│
│   • KYC Wizard Submission → Turnover Calculation (`gross_amount`) → Compliance Gate   │
│   • Booking State Transition (`RETURNED`) → Handover Log Creation → Escrow Freezing    │
│   • Listing Creation → Address Autocomplete (Card unclipped) → PostGIS Discovery      │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ Tier 2: Boundary & Corner Cases                                                        │
│   • Empty & Whitespace-Only Descriptions in Dispute & Review Forms                     │
│   • Zero Days, Negative Durations & Identical Start/End Dates in Date Selection        │
│   • Extreme Viewport Dimensions (320px narrow mobile to 2560px 4K) & Zero Insets       │
│   • Undefined & Null Address Coordinates in Spatial Geocoding & Verification           │
│   • Extreme Financial Amounts, 0 Paise, & Security Deposit Upper/Lower Ceilings        │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ Tier 1: Feature Coverage (Core Functional Specifications >=5 tests per area)           │
│   • R1: Database Migrations & Schema Contract Integrity (`r1-database-contracts`)     │
│   • R2: Frontend UI/UX, Stacking Contexts & Viewports (`r2-viewport-stacking`)        │
│   • R3: Form Progression & Silent Failure Remediation (`r3-form-resilience`)          │
│   • R4: Test-Driven Verification & Build Health (`r4-build-health`)                    │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Requirement Test Inventory & Coverage Targets

### R1. Database Migrations & Schema Contract Integrity (`r1-database-contracts.test.ts`)
- **SQL Syntax & Migration Sequencing**: Validates table declaration ordering and idempotent replay.
- **`public.trust_scores` Collision Prevention**: Ensures `DROP VIEW IF EXISTS public.trust_scores CASCADE;` executes before `CREATE TABLE public.trust_scores` to prevent fatal migration aborts.
- **Idempotent Constraints (`to_regclass`)**: Ensures table and constraint alterations use safe `to_regclass('public.tablename')` rather than fatal `::regclass` casts.
- **`bookings.status` Check Values**: Ensures check constraint `bookings_status_check` includes `'RETURNED'` alongside all canonical booking statuses (`PENDING`, `PENDING_OWNER_REVIEW`, `PENDING_PAYMENT`, `CONFIRMED`, `IN_USE`, `IN_PROGRESS`, `RETURNED`, `COMPLETED`, `CANCELLED`, `REJECTED`, `PAYMENT_FAILED`, `NO_SHOW`, `DISPUTED`, `EXPIRED`, `ACTIVE`).
- **`handover_logs` Table Contract**: Validates schema declaration for `handover_logs` (`id`, `booking_id`, `log_type`, `logged_by`, `item_condition`, `evidence_images`, `notes`, `created_at`) and RLS policies.
- **Client Column Mapping Alignment**:
  - `src/app/actions/bookings.ts`: Verifies `.select()` queries do NOT request non-existent `payment_model` on `listings`.
  - `src/app/api/owner/kyc/turnover/route.ts`: Verifies query selects `gross_amount` on `payouts` (not `amount`).
  - `src/services/reviews.ts`: Verifies review queries and insertions match schema (`review_text`, `rating`, `reviewee_id`, etc.) and do not refer to non-existent `owner_id`, `listing_id`, or `comment`.
  - `src/services/auth.ts`: Verifies `users` table queries do NOT use `.select('*')` transmitting `password_hash` to browser clients.
- **Secure Search Paths**: Verifies `SECURITY DEFINER` functions specify `SET search_path = public, pg_temp;`.

### R2. Frontend UI/UX, Stacking & Mobile Viewport Audit (`r2-viewport-stacking.test.tsx`)
- **Root Viewport Safe-Area Configuration**: Verifies `src/app/layout.tsx` exports `viewportFit: "cover"` in `viewport` metadata to activate `env(safe-area-inset-*)` in iOS Safari.
- **WCAG 1.4.4 Text Zoom**: Verifies `viewport` does not restrict user scaling (`maximumScale: 1` omitted).
- **Safe-Area Utility Classes**: Verifies `@utility pb-safe` and `@utility pt-safe` are defined in `globals.css` using `env(safe-area-inset-bottom)` and `env(safe-area-inset-top)`.
- **Stacking Context Hierarchy**:
  - Semantic Z-Index tokens: `--z-sticky: 200`, `--z-modal: 300`, `--z-toast: 400`.
  - Public Navbar: `z-[200]` (or `z-sticky`).
  - Modal backdrops, Sheets, and Dialogs: `z-[300]` (or `z-modal`), strictly greater than Navbar.
  - Global Toaster: `zIndex: 400` (or `z-toast`), strictly highest visual element.
- **Sticky Navigation Clearance**: Sticky search filter header on `/search` has proper top offset below fixed Navbar without sliding underneath.
- **Header Collisions**: `/checkout/[id]` does not render duplicate sticky back/top headers on mobile.
- **Container Overflow & Opaque Dropdowns**: `Card.tsx` does not force `overflow-hidden` by default, and address autocomplete suggestions use opaque `--surface` tokens.
- **WCAG 2.1 AA Touch Targets (>=44x44px)**: All interactive buttons, chips, calendar cells, theme toggles, close buttons, and pagination controls meet minimum 44x44px touch targets.

### R3. Form Progression & Silent Failure Remediation (`r3-form-resilience.test.tsx`)
- **Desktop Checkout Submission CTA**: Verifies `src/app/checkout/page.tsx` renders a primary submission button calling `handleBookingSubmit` directly inside the desktop invoice summary card, and hides the fixed bottom bar on desktop screens (`lg:hidden`).
- **Interactive Booking Feedback on `/book`**: Verifies button does NOT use `pointer-events-none` when `days === 0`. Clicking with unselected dates fires `toast.error` with actionable guidance and smoothly scrolls to `#date-selection-card`.
- **Item Detail Feedback (`/listings/[id]`)**: Verifies clicking "Book Now" without selecting dates triggers `toast.error` notification in addition to scroll.
- **KYC Review Submission Transparency**: Verifies submit button is not hard-disabled; clicking when consent is missing or steps incomplete fires `toast.error` and scrolls to `#final-consent-card`.
- **Smooth Scrolling on Validation Errors**:
  - `owner/listings/[id]/edit`: Validation errors (title, price, driving options) trigger `toast.error` and call `scrollIntoView` to the first invalid field.
  - `dashboard/profile`: Invalid fields trigger `toast.error` and call `scrollIntoView`.
- **Dispute & Contact Forms Resilience**:
  - `my-rentals/[id]/dispute`: Empty description triggers `toast.error` and focuses `#dispute-description`; replaces native `alert()` with toast.
  - `contact/ContactForm.tsx`: Missing fields or uncompleted Turnstile verification triggers explicit toast/banner errors, not silent returns.

### R4. Test-Driven Verification & Build Health (`r4-build-health.test.ts`)
- **Route Configuration Parity**: Verifies all primary App Router page routes exist, export default React components, and adhere to layout contracts.
- **Client Bundle Isolation**: Verifies `SUPABASE_SERVICE_ROLE_KEY` is never prefixed with `NEXT_PUBLIC_` and never referenced in client `"use client"` components.
- **Runtime Environment Validation**: Verifies `src/lib/validateEnv.ts` validates required keys while gracefully handling preview/test compilation contexts.
- **TypeScript & Lint Baseline**: Verifies zero TypeScript errors (`tsc --noEmit`) and zero syntax errors.

---

## 4. Test Directory Layout

```
gorentals-frontend/
└── __tests__/
    ├── helpers/
    │   ├── mockHarness.ts                              # Auth tokens, crypto signatures, mock DB
    │   └── fixtures.ts                                 # Standard test users, listings, bookings
    └── remediation/
        ├── r1-database-contracts.test.ts               # Tier 1: Database & Migrations
        ├── r2-viewport-stacking.test.tsx               # Tier 1: Viewport, Safe-Area & Stacking
        ├── r3-form-resilience.test.tsx                 # Tier 1: Form CTAs, Feedback & Scroll
        ├── r4-build-health.test.ts                     # Tier 1: Build Health & Credential Isolation
        ├── tier2-remediation-boundaries.test.ts        # Tier 2: Boundary & Corner Cases
        ├── tier3-remediation-combinations.test.ts      # Tier 3: Cross-Feature Combinations
        └── tier4-remediation-scenarios.test.ts         # Tier 4: Real-World User Journeys
```

---

## 5. Test Execution Commands

From the workspace root (`c:\Users\sunil\Downloads\gorentls`):

```bash
# Run all remediation test suites via Vitest
node gorentals-frontend/node_modules/vitest/vitest.mjs run --root gorentals-frontend __tests__/remediation/

# Or change to the frontend directory
cd gorentals-frontend
npx vitest run __tests__/remediation/

# Run individual requirement test suites
npx vitest run __tests__/remediation/r1-database-contracts.test.ts
npx vitest run __tests__/remediation/r2-viewport-stacking.test.tsx
npx vitest run __tests__/remediation/r3-form-resilience.test.tsx
npx vitest run __tests__/remediation/r4-build-health.test.ts

# Run higher tiers
npx vitest run __tests__/remediation/tier2-remediation-boundaries.test.ts
npx vitest run __tests__/remediation/tier3-remediation-combinations.test.ts
npx vitest run __tests__/remediation/tier4-remediation-scenarios.test.ts
```

---

## 6. Coverage Thresholds & Quality Gates

| Metric | Target Threshold | Scope |
|---|---|---|
| **Tier 1 Feature Coverage** | >= 5 test cases per requirement | R1, R2, R3, R4 |
| **Tier 2 Boundary Tests** | >= 6 test cases | Edge cases, zero values, extreme dimensions |
| **Tier 3 Combination Tests** | >= 5 test cases | Cross-module pipelines & safe area interactions |
| **Tier 4 Real-World Journeys** | >= 3 complete scenarios | End-to-end renter, owner, and dispute journeys |
| **Total Automated Tests** | >= 35 tests in remediation suite | `__tests__/remediation/` |
| **TypeScript Health** | 0 errors | `npx tsc --noEmit` |
| **Production Build** | 0 errors across 85+ routes | `npx next build --webpack` |

---

## 7. Escalation Protocol for Test Writer

1. **Role Boundary**: Test writers write and modify **test code only** (`__tests__/remediation/`). Never modify application source code (`src/` or `supabase/migrations/`).
2. **Defect Detection**: When a test fails because the underlying implementation contains a bug (e.g. missing `RETURNED` in constraint, missing desktop submit CTA, or missing `viewportFit: "cover"`), document:
   - Failing test name and assertion
   - Exact source file and line number
   - Observed behavior vs. specified behavior
   - Severity and milestone owner (M1, M2, or M3)
3. **Escalation Channel**: Log discovered defects in `handoff.md` and notify the orchestrator agent via `send_message`.
