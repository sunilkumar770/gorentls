# GoRentls Launch Implementation Roadmap

This document outlines the step-by-step roadmap from Phase 1 through Final Launch Readiness, detailing objectives, tasks, files changed, and acceptance criteria for each phase.

---

## Phase 1 — Safety, Build Integrity, and Feature Gating
* **Objective**: Establish safe environment boundaries, active Edge routing middleware, and server-side payment gates.
* **Tasks**:
  1. Create a `release-v1-backup` git branch and staging environment settings.
  2. Implement `src/middleware.ts` to activate Edge-level session sync and route/role redirects using `src/proxy.ts`.
  3. Create server-side variables `NEXT_PUBLIC_PAYMENTS_ENABLED`, `NEXT_PUBLIC_SANDBOX_MODE` in configuration.
  4. Block checkout payment calls and fallback to simulated sandbox booking confirmation if `PAYMENTS_ENABLED` is false.
* **Files Changed**:
  * `gorentals-frontend/src/middleware.ts` [NEW]
  * `gorentals-frontend/src/app/actions/payments.ts` [MODIFY]
  * `gorentals-frontend/src/components/payment/RazorpayCheckout.tsx` [MODIFY]
* **Tests Required**:
  * Type-check: `npx tsc --noEmit`
  * Direct GET access to `/dashboard` from anonymous browser should trigger redirect to `/login`.
  * Simulated checkout should execute sandbox booking flow without opening Razorpay modal.
* **Rollback Steps**:
  * `git checkout main && git branch -D staging`
* **Acceptance Criteria**:
  * Dev/Staging builds pass.
  * Direct URL security leaks blocked.
  * Mock order confirmation works seamlessly.

---

## Phase 2 — Brand Standardization and Route Cleanup
* **Objective**: Correct brand labels sitewide and resolve 404 navigation loops.
* **Tasks**:
  1. Create `brand-standard.json` centrally.
  2. Replace "GoRentals" with "GoRentls" and domains `@gorentals.in` with `@gorentls.com` in code/metadata.
  3. Create legal and support pages: `/about`, `/contact`, `/refund`, `/trust`, and `/owner-verification`.
  4. Link these pages inside `Footer.tsx` and import the footer into dashboard, checkout, and booking layouts.
* **Files Changed**:
  * `brand-standard.json` [NEW]
  * `gorentals-frontend/src/components/layout/Footer.tsx` [MODIFY]
  * `gorentals-frontend/src/app/(public)/about/page.tsx` [NEW]
  * `gorentals-frontend/src/app/(public)/contact/page.tsx` [NEW]
  * `gorentals-frontend/src/app/(public)/refund/page.tsx` [NEW]
  * `gorentals-frontend/src/app/(public)/trust/page.tsx` [NEW]
  * `gorentals-frontend/src/app/(public)/owner-verification/page.tsx` [NEW]
* **Tests Required**:
  * Verify all links resolve with HTTP status 200.
  * Check footer is rendered on all renter/owner pages.
* **Rollback Steps**:
  * Revert footer and delete newly created folders in `src/app/(public)`.
* **Acceptance Criteria**:
  * Zero 404 links. Naming is unified to GoRentls.

---

## Phase 3 — Trust, EEAT, and Marketplace Credibility
* **Objective**: Remove hardcoded fake metrics and replace with true metadata or pending placeholders.
* **Tasks**:
  1. Update `ListingCard`, search results, and store detail pages to fetch dynamic ratings from database.
  2. If rating count is 0, show "No reviews yet" or "Verification in progress" instead of fake reviews.
  3. Populate real owner metrics: joined date (derived from user account creation date) and real RLS kyc status badge.
  4. Populate Founder biography, physical office address, and customer support channels (WhatsApp, phone, mail) on `/about` and `/contact` pages.
* **Files Changed**:
  * `gorentals-frontend/src/app/(public)/components/ListingCard.tsx` [MODIFY]
  * `gorentals-frontend/src/app/(public)/search/page.tsx` [MODIFY]
  * `gorentals-frontend/src/app/listings/[id]/ListingDetailClient.tsx` [MODIFY]
  * `gorentals-frontend/src/app/(public)/stores/[id]/page.tsx` [MODIFY]
* **Tests Required**:
  * Inspect HTML outputs to verify no fake counts (e.g. "12 Reviews" or hardcoded "4.8 ★") remain.
* **Rollback Steps**:
  * Revert components to use mock layout fallback.
* **Acceptance Criteria**:
  * Renter is presented with transparent, fact-based inventory metrics.

---

## Phase 4 — Marketplace Core and Booking Flow
* **Objective**: Implement booking state machine and standardize the platform fee.
* **Tasks**:
  1. Centralize the pricing quote engine around the backend standard: 5% platform fee (`0.05`) in `src/lib/pricing.ts` and `constants/index.ts`.
  2. Remove 10% hardcoded text in pricing pages, edit forms, and help section.
  3. Formulate the booking lifecycle state machine in the database & code, linking `draft`, `booking_created`, `verification_pending`, `sandbox_payment`, `pickup_pending`, `completed`, `cancelled`, and `disputed`.
  4. Highlight current operating mode ("Sandbox Mode" banner) during checkout.
* **Files Changed**:
  * `gorentals-frontend/src/lib/pricing.ts` [MODIFY]
  * `gorentals-frontend/src/constants/index.ts` [MODIFY]
  * `gorentals-frontend/src/app/(public)/help/page.tsx` [MODIFY]
  * `gorentals-frontend/src/app/checkout/[id]/page.tsx` [MODIFY]
  * `gorentals-frontend/src/app/actions/payments.ts` [MODIFY]
* **Tests Required**:
  * Verify pricing calculations (subtotal, fee, deposit, total) match precisely between frontend console logs and backend server execution.
* **Rollback Steps**:
  * Restore `0.10` fee configuration.
* **Acceptance Criteria**:
  * Transparent pricing calculations. Operational modes visible to checkout users.

---

## Phase 5 — SEO Foundation and Indexing Readiness
* **Objective**: Add page metadata, canonical tags, and structured schemas (Organization, LocalBusiness, Breadcrumb).
* **Tasks**:
  1. Add alternates (canonical links) pointing to `https://www.gorentls.com/path` across public pages.
  2. Inject JSON-LD metadata for Homepage (WebSite, Organization, LocalBusiness), listing page (Product, Review), and categories (FAQ, Breadcrumbs).
  3. Verify robots and sitemap correctly resolve domains.
* **Files Changed**:
  * `gorentals-frontend/src/app/layout.tsx` [MODIFY]
  * `gorentals-frontend/src/app/sitemap.ts` [MODIFY]
  * `gorentals-frontend/src/app/robots.ts` [MODIFY]
  * `gorentals-frontend/src/app/listings/[id]/page.tsx` [MODIFY]
* **Tests Required**:
  * Use Google Schema Validator or run browser testing to verify schema tag outputs.
* **Rollback Steps**:
  * Restore initial metadata objects in route page directories.
* **Acceptance Criteria**:
  * Rich Results validation passes.

---

## Phase 6 — Hyderabad-Only Local SEO
* **Objective**: Dominate Hyderabad search intent for Bikes, Cars, Cameras, Electronics, and Event Equipment.
* **Tasks**:
  1. Implement deep (1000+ words), high-quality landing content in `src/app/rent/[category]/[city]/page.tsx` for `city === 'hyderabad'`.
  2. Add custom FAQ blocks and category internal links.
  3. Block search indexing (`noindex`) for cities other than Hyderabad until inventory is seeded.
* **Files Changed**:
  * `gorentals-frontend/src/app/rent/[category]/[city]/page.tsx` [MODIFY]
* **Tests Required**:
  * Render `/rent/bikes/hyderabad` and check word count and schema.
  * Render `/rent/bikes/mumbai` and check that `noindex` tag is injected.
* **Rollback Steps**:
  * Restore default dynamic page layouts.
* **Acceptance Criteria**:
  * Hyderabad routes present high-authority landing copy.

---

## Phase 7 — Analytics, Measurement, and Search Console
* **Objective**: Set up GA4, Microsoft Clarity, Meta Pixel, and track funnel events.
* **Tasks**:
  1. Inject tracking snippets via Next.js `<Script>` tag in `layout.tsx`.
  2. Setup central `analytics.ts` library for client-side event tracking.
  3. Track: search, signup, listing creation, booking intent, and contact clicks.
* **Files Changed**:
  * `gorentals-frontend/src/lib/analytics.ts` [NEW]
  * `gorentals-frontend/src/app/layout.tsx` [MODIFY]
* **Tests Required**:
  * Trigger click events and check network requests for tracking payloads.
* **Rollback Steps**:
  * Disable script tags in layout.
* **Acceptance Criteria**:
  * Funnel event metrics fire correctly.

---

## Phase 8 — Performance and UX Hardening
* **Objective**: Meet Core Web Vitals targets (LCP < 2.5s, CLS < 0.1, INP < 200ms).
* **Tasks**:
  1. Verify aspect ratios on images in listing cards to prevent layout shifts.
  2. Add lazy loading to below-the-fold assets.
  3. Ensure hero section immediately conveys value proposition within 5 seconds.
* **Files Changed**:
  * `gorentals-frontend/src/app/(public)/components/HeroSection.tsx` [MODIFY]
  * `gorentals-frontend/src/app/(public)/components/ListingCard.tsx` [MODIFY]
* **Tests Required**:
  * Run Lighthouse or WebDev check locally.
* **Rollback Steps**:
  * Revert card modifications.
* **Acceptance Criteria**:
  * CLS reduced to 0.05 or lower, LCP under 2.5s.

---

## Phase 9 — Digital Marketing and Brand Authority
* **Objective**: Establish external brand authority signal channels.
* **Tasks**:
  1. Add footer links for Google Business Profile, LinkedIn, Instagram, Facebook, and YouTube.
  2. Implement Hyderabad-focused content engine / blog section.
* **Files Changed**:
  * `gorentals-frontend/src/components/layout/Footer.tsx` [MODIFY]
  * `gorentals-frontend/src/app/(public)/blog/page.tsx` [NEW]
* **Tests Required**:
  * Confirm links resolve to proper profiles.
* **Rollback Steps**:
  * Revert footer configurations.
* **Acceptance Criteria**:
  * Social links active and verified.

---

## Phase 10 — Final Readiness Review
* **Objective**: Certify launch capability.
* **Tasks**:
  1. Compile final verification reports.
  2. Issue launch-readiness certification status.
* **Files Changed**:
  * `launch-readiness-report.md` [NEW]
* **Acceptance Criteria**:
  * Compliance gates cleared. Launch status set to GO.
