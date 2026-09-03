# Original User Request

## Initial Request — 2026-09-02T12:31:01Z

You are the Project Orchestrator for the GoRentls Frontend Code Audit.

Your working directory is: `c:\Users\sunil\Downloads\gorentls\.agents\project_orchestrator_audit`
Workspace root: `c:\Users\sunil\Downloads\gorentls`
Target directory to audit: `c:\Users\sunil\Downloads\gorentls\gorentals-frontend`
Authoritative original request: `c:\Users\sunil\Downloads\gorentls\.agents\ORIGINAL_REQUEST.md`

## Mission
Conduct an exhaustive, evidence-backed production frontend code audit across the GoRentls Next.js App Router repository (`c:\Users\sunil\Downloads\gorentls\gorentals-frontend`). This is a STRICTLY READ-ONLY audit: do not modify source code, do not write code patches, and do not execute fixes. Deliver a single comprehensive `AUDIT_REPORT.md` report at `c:\Users\sunil\Downloads\gorentls\AUDIT_REPORT.md` and `c:\Users\sunil\Downloads\gorentls\gorentals-frontend\AUDIT_REPORT.md`.

## Core Requirements
### R1. Comprehensive Multi-Specialist Frontend Audit
Decompose and orchestrate specialized analysis across:
1. **All Routes & Layouts**: 57 pages (`page.tsx`), 7 layouts (`layout.tsx`), 20 API/Webhook routes (`route.ts`), and middleware.
2. **Critical Persona Flows**:
   - Owner Lifecycle: Signup → Role Assignment → KYC Verification → Create Listing → Manage Bookings → Payouts.
   - Renter Lifecycle: Discovery → Search & Filter → Item Detail → Booking → Razorpay Checkout → Rentals & Returns.
3. **Cross-Cutting Systems**:
   - React effect loops & dependencies
   - JWT verification patterns in Server Actions
   - PostgREST query injection safety
   - Sentry error monitoring coverage
   - Image optimization
   - Design system consistency

### R2. Strict Read-Only Execution & Evidence Backing
- Zero code modifications to the `src/` codebase (`git status --porcelain` must remain clean).
- Every identified bug, UX issue, accessibility flaw, security vulnerability, or inconsistent pattern must include:
  - Exact file path and line number reference (`file:///...#Lxx`)
  - Problem description and root-cause analysis
  - Concrete proof/reproduction explanation
  - Severity classification (P0 Blocker, P1 High, P2 Medium, P3 Polish)
  - Recommended fix blueprint

### R3. Definitive Production Audit Deliverable
Generate `AUDIT_REPORT.md` with:
1. Executive Summary & Quality Scorecard
2. Critical Findings Matrix (P0 / P1 / P2 / P3)
3. Owner Flow Deep Dive (Root cause of owner onboarding/navigation loops & KYC split)
4. Renter Flow Deep Dive (Self-booking guards, checkout compliance, duration validation)
5. SEO, Content & Accessibility Matrix (Duplicate title brandings, missing headings, contradictory deposit/fee marketing claims)
6. Cross-Cutting Systems Analysis (Hook health, unverified JWTs in Server Actions, API status codes)
7. Consistency Matrix (Date/currency formatting, duplicate card/empty-state components)
8. Prioritized 4-Phase Remediation Roadmap

### Acceptance Criteria
- [ ] 100% of all 57 `page.tsx` routes, 7 layouts, and 20 API routes cataloged and reviewed.
- [ ] Root causes for Owner onboarding redirect loop and KYC fragmentation fully documented with line-level evidence.
- [ ] Automated tooling baseline captured (`tsc --noEmit` exit code, ESLint warning categorization, console.log inventory).
- [ ] Every finding has an exact file path and line number reference.
- [ ] Zero source code files modified in the project directory.

Maintain your `plan.md`, `progress.md`, and `BRIEFING.md` in your working directory `.agents/project_orchestrator_audit/`. When complete, write `handoff.md` and report completion.

## Follow-up — 2026-09-03T11:35:06Z

GoRentls is a production P2P rental marketplace (Next.js 16 App Router + Tailwind CSS v4 + Supabase). Perform a comprehensive senior-level frontend engineering audit of the **Owner Dashboard flow** — every page an owner interacts with from login through KYC, listing management, booking management, analytics, calendar date blocking, and payouts. Identify bugs, UX issues, accessibility violations, performance problems, and broken real-time features.

Working directory: c:\Users\sunil\Downloads\gorentls\gorentals-frontend
Integrity mode: development

## Requirements

### R1. End-to-End Owner Flow Audit
Trace the complete owner journey through every page and component: `/owner` (command center with AutoApproveToggle, KPI metrics, RealtimeAnalytics charts, CalendarManager), `/owner/listings` (inventory with onboarding checklist), `/owner/listings/[id]/edit` (edit listing with CalendarManager), `/owner/bookings` (manage requests with approve/decline/handover), `/owner/kyc` (KYC verification), `/owner/payouts` (payout management), `/owner/profile` (profile settings). Report any redirect loops, broken navigation, dead links, or unreachable states.

### R2. Real-Time Feature Verification
Verify that the Supabase Realtime integration works correctly: the `useOwnerBookingsRealtime` hook subscribes to `postgres_changes` on the `bookings` table filtered by `listingIds`, the `RealtimeAnalytics` component renders live data points from the socket feed, the `AutoApproveToggle` optimistic UI correctly rolls back on failure, and the `CalendarManager` correctly blocks/unblocks dates via `blockDatesAction`/`unblockDatesAction` server actions.

### R3. Design System Compliance & Accessibility
Audit all owner pages for: sub-12px text violations (`text-[9px]`, `text-[10px]`, `text-[11px]` are banned — minimum is `text-xs` / 12px), emoji icons that should be Lucide React components, hardcoded hex colors that should use semantic design tokens (e.g., `text-gray-900` → `text-text-primary`), missing dark mode support, form labels not linked to inputs via `htmlFor`/`id`, missing `aria-label` on interactive elements, and touch targets smaller than 44x44px on mobile.

### R4. Component Architecture & Performance
Review component architecture for: unnecessary re-renders (missing `useCallback`/`useMemo` where needed), proper loading/error/empty states on every data-fetching component, proper Suspense boundaries, correct use of `'use client'` vs server components, bundle size concerns from large imports, and image optimization (raw `<img>` tags that should use `next/image`).

## Acceptance Criteria

### Owner Flow Integrity
- [ ] Every owner page (`/owner`, `/owner/listings`, `/owner/listings/[id]/edit`, `/owner/bookings`, `/owner/kyc`, `/owner/payouts`, `/owner/profile`) loads without errors
- [ ] No redirect loops between dashboard <-> onboarding <-> KYC
- [ ] CalendarManager is accessible from the main `/owner` dashboard (not just listing edit)
- [ ] AutoApproveToggle correctly persists state to `user_settings` table
- [ ] RealtimeAnalytics charts render for owners with bookings (no blank chart states)
- [ ] KPI metric cards show correct data from `/api/owner/metrics`

### Design System
- [ ] Zero instances of `text-[9px]`, `text-[10px]`, or `text-[11px]` across all owner pages
- [ ] Zero emoji icons used as UI elements (all replaced with Lucide React)
- [ ] All interactive elements have proper focus rings and aria labels
- [ ] Dark mode renders correctly on every owner page

### Verification
- [ ] `npx tsc --noEmit` exits with 0 errors
- [ ] `npm test -- --run` passes all 168 tests
- [ ] `SKIP_ENV_VALIDATION=true npm run build` compiles all 75 routes

## Follow-up — 2026-09-03T14:48:16Z

This is a single self-contained fix; keep it small and focused.
Fix the GoRentls top navigation shell badge so /owner resolves to Owner instead of getting stuck on Loading mode..., and remediate updateAutoApproveAction to eliminate the PostgreSQL schema mismatch (updated_at on public.user_settings) so Instant Booking toggles and persists reliably.

Working directory: c:\Users\sunil\Downloads\gorentls\gorentals-frontend  
Integrity mode: development  

## Requirements

### R1. Top Navigation Shell Badge Resolution
Audit DashboardNav.tsx, src/lib/roleResolver.ts, and layout.tsx. Remove or refine any client hydration or mode guards that leave roleBadge stuck on Loading mode... when the authenticated owner workspace is already fully rendered on /owner. When pathname.startsWith('/owner') and the user is an authenticated owner, the shell badge must resolve to Owner without requiring client localStorage resolution.

### R2. Instant Booking Persistence & Schema Alignment
Audit src/app/actions/settings.ts and public.user_settings schema. Remove the non-existent updated_at column from the upsert payload so PostgREST does not reject mutations. Provide fallback resilience via getSupabaseAdminClient() if user-scoped RLS restricts the upsert. Return structured error codes (SESSION_EXPIRED, UPDATE_FAILED). Ensure AutoApproveToggle.tsx reliably toggles between true (Instant Auto) and false (Manual Review), persists to the database, and preserves state on page refresh.

### R3. Automated Test Coverage
Add regression tests to the test suite covering:
- Shell badge resolution on /owner (Owner badge rendered immediately for authenticated owners).
- updateAutoApproveAction success for both enabling (true) and disabling (false) instant booking.
- Containment of database errors (no raw SQL/PostgREST error leaked).
- Session expiry rejection (SESSION_EXPIRED).

## Acceptance Criteria

### Shell Navigation
- [ ] /owner top nav displays Owner, never stuck on Loading mode...
- [ ] No hydration mismatch warnings or flash of incorrect role.

### Instant Booking Persistence
- [ ] Toggling Instant Booking from Auto to Manual succeeds without toast error.
- [ ] State persists in public.user_settings across page reloads.
- [ ] No schema mismatch errors (updated_at column not found).
- [ ] No false-positive success state if the database write actually fails.

### Verification & Build
- [ ] npx vitest run passes all test suites with 0 failures.
- [ ] npx tsc --noEmit exits with 0 errors.
- [ ] Production build (npm run build) compiles cleanly with 0 errors.

## Follow-up — 2026-09-03T16:09:20Z

Requested team: Full multi-agent product engineering team (orchestrator, frontend specialist, full-stack backend engineer, QA reviewer)

Redesign the GoRentls Availability Calendar into a high-trust, responsive "Availability Command Center" for owners. Transform the passive calendar into an active inventory management hub with an inventory switcher, visual state encoding (11 states + legend), real-time sync indicators, conflict-aware range blocking, and mobile bottom-sheet ergonomics wired directly into existing Supabase server actions.

Working directory: c:\Users\sunil\Downloads\gorentls\gorentals-frontend  
Integrity mode: development

## Requirements

### R1. Inventory Switcher & Operations Header
Replace the simple listing pills with an active inventory switcher:
- Card-based selector displaying listing thumbnail/icon, title, status badge (Live / Draft / Paused), item count, and next booking date.
- Unambiguous active selection indicator (bold border, accent background, checkmark).
- Availability header displaying title, helper context, and real-time sync status indicator (`Synced` with timestamp, `Syncing...` with spinner, `Sync failed` with retry, `Conflict detected` with warning).

### R2. Visual State System & Interactive Calendar Grid
Build a clear visual calendar grid with an always-visible legend:
- 11 distinct date states: Available (white with hover), Today (indigo border + dot marker), Selected Range (start/end rounded caps with connecting gradient), Booking Reserved (red background with 🔒 lock icon), Manually Blocked (amber background with − minus icon), and Past Dates (dimmed, non-interactive).
- Two-tap range selection with live visual feedback, deselect on double-tap, and date bounds validation.
- Month navigation (previous/next controls, keyboard arrow support) preserving selections.
- Touch target sizing: 64px on desktop, minimum 44px on mobile viewports.

### R3. Date-Range Action Panel & Conflict Prevention
Contextual action panel (desktop sticky side panel, mobile draggable bottom sheet) activated upon date range selection:
- Summary showing active listing title, selected date range, and calculated total days.
- Conflict detection: checks selected date range against existing renter bookings (`reason === 'BOOKING'`) and renders an explicit warning banner preventing submission.
- Reason selector for manual blocks (Maintenance, Personal use, Temporarily unavailable, Custom with optional note textarea).
- Action buttons ("Block X Dates", "Cancel") with inline spinner during mutation.
- Direct integration with `blockDatesAction` with optimistic UI update and safe rollback on error.

### R4. Blocked Periods Management List
Dedicated list section displaying all active blocked periods for the selected listing:
- Visual distinction between `MANUAL` blocks and `BOOKING` reservations.
- Actionable "Unblock" button for manual blocks wired to `unblockDatesAction` with optimistic removal and rollback.
- "Locked" indicator for booking-reserved dates explaining they cannot be manually unblocked.
- Empty state with illustration/guidance when no dates are blocked.

### R5. Real-Time Sync & Server Action Persistence
- Wire all read operations to `getAvailabilityAction(listingId)` with dual-cookie resolution and admin fallback.
- Wire write operations to `blockDatesAction` and `unblockDatesAction` with listing ownership verification and path revalidation (`/owner`, `/owner/listings`).
- Track sync state transitions (`synced` -> `syncing` -> `synced` | `error`) to give owners complete confidence that changes persisted.

### R6. Responsive Architecture & Accessibility
- Desktop (≥1024px): 60/40 two-column layout with sticky side panel.
- Tablet (768px-1023px): Stacked single column with calendar on top and action panel below.
- Mobile (≤767px): Full-width calendar, horizontally scrollable listing chips, and draggable bottom sheet for action panel.
- WCAG 2.1 AA accessibility: visible focus rings, full keyboard navigability (Tab, Enter, Escape, Arrow keys), ARIA labels announcing date states.

## Acceptance Criteria

### Inventory & Selection
- [ ] Active listing card is visually distinct with status badge, item count, and selection checkmark.
- [ ] Switching active listing immediately updates calendar dates and blocked periods.
- [ ] Empty state with "Add Your First Item" CTA rendered when owner has 0 listings.

### Calendar & Visual States
- [ ] Calendar legend is always visible and accurately matches rendered date cell styles.
- [ ] Dates booked by renters display 🔒 lock icon and cannot be selected or blocked.
- [ ] Manually blocked dates render in amber with − minus icon.
- [ ] Selecting start and end dates renders connected gradient highlight with rounded caps.
- [ ] Past dates are disabled and cannot be clicked.

### Action Panel & Blocking Flow
- [ ] Selecting a range opens action panel on desktop and bottom sheet on mobile.
- [ ] Selected date range, listing name, and total days count display accurately.
- [ ] Conflict detection flags overlap with renter bookings and disables blocking.
- [ ] Submitting manual block calls `blockDatesAction` with selected reason and note.
- [ ] Successful block updates calendar optimistically and adds period to blocked list.
- [ ] Unblocking calls `unblockDatesAction` and frees calendar dates upon confirmation.

### Sync & Ergonomics
- [ ] Sync status pill displays current state (Synced / Saving... / Sync failed).
- [ ] All interactive touch targets are ≥44px on mobile screens.
- [ ] Bottom sheet on mobile is draggable and dismissible via close button or backdrop tap.

### Verification & Quality Gates
- [ ] `npx vitest run` passes 100% of test suites (including new unit & component tests for AvailabilityManager, CalendarGrid, ActionPanel, BlockedPeriodsList).
- [ ] `npx tsc --noEmit` exits with 0 errors.
- [ ] Production build (`npm run build`) compiles all routes with 0 errors.
