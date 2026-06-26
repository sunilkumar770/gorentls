# GoRentls Full System Audit Report

**Mission**: Establish a verified, launch-ready baseline for GoRentls in Hyderabad, India.

---

## 1. System Inventory

### 1.1 Frontend (Next.js 16.2.2 + React 19.2.4)
* **Active Routes & Pages**:
  * Public Routing: `/` (Home), `/search`, `/stores`, `/stores/[id]`, `/help`, `/pricing`, `/terms`, `/privacy`, `/listings/[id]`, `/checkout/[id]`, `/payment/success`
  * Dynamic SEO Catchall: `/rent/[category]/[city]`
  * Auth Routing: `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/admin/login`
  * Renter Dashboard: `/dashboard`, `/dashboard/bookings`, `/dashboard/bookings/[id]`, `/dashboard/messages`, `/dashboard/messages/[conversationId]`, `/dashboard/profile`
  * Owner Dashboard: `/owner`, `/owner/bookings`, `/owner/drafts`, `/owner/kyc`, `/owner/listings`, `/owner/listings/[id]/edit`
  * Admin / Operator Control: `/admin`, `/admin/kyc`, `/admin/kyc-stores`, `/admin/team`
  * Shared Actions: `/create-listing`, `/my-rentals`, `/my-rentals/[id]/dispute`, `/my-rentals/[id]/return`, `/notifications`, `/subscribe`
* **Layout Structure**:
  * `RootLayout` (`src/app/layout.tsx`): Sets fonts, theme wrapper, toaster, and contexts.
  * `PublicLayout` (`src/app/(public)/layout.tsx`): Integrates `Navbar` and `Footer` for standard pages.
  * `DashboardLayout` (`src/app/(dashboard)/layout.tsx`): Desktop sidebar (`DashboardNav`), mobile top/bottom navigation. **No footer**.
  * `ProtectedLayout` (`src/app/(protected)/layout.tsx`): Standardized error boundary wrappers. **No footer**.
  * `CheckoutLayout` / `BookLayout`: Minimal header navigation. **No footer**.

### 1.2 Backend (Java 17 + Spring Boot 3 + Maven)
* **Application entry point**: `com.rentit.GoRentals`
* **Controllers**:
  * `AdminController`, `AuthController`, `BookingController`, `BookingPaymentController` (Razorpay / escrow interaction), `ConversationController`, `DisputeController`, `FavoriteController`, `FileUploadController`, `HealthController`, `ListingController`, `MonitoringController`, `NotificationController`, `OwnerAnalyticsController`, `OwnerOnboardingController`, `ReceiptController`, `UserController`
  * Webhook Handler: `RazorpayWebhookHandler`
* **Services**:
  * `BookingEscrowService`, `BookingLifecycleManager`, `EmailService`, `LedgerService`, `PayoutTaskService`, `ReceiptService` (generates PDF receipts)
* **Database Schema (Supabase / Postgres 15)**:
  * Key Tables: `users`, `user_profiles`, `user_settings`, `admin_users`, `business_owners`, `listings`, `bookings`, `blocked_dates`, `payments`, `conversations`, `messages`, `favorites`, `notifications`, `ledger_transactions`, `payouts`, `owner_payout_accounts`, `disputes`, `refund_outbox`, `webhook_events`, `admin_audit_logs`
  * Decoupling Views: `public.users_public` (for public profiles, masking PII)

---

## 2. Audit Verification Results

### 2.1 Confirmed Issues (Gaps)
1. **Brand Inconsistency**:
   * "GoRentals" remains hardcoded in page layouts (`layout.tsx`), header navigation (`Navbar.tsx`), help page (`help/page.tsx`), and the receipt generator (`ReceiptService.java`).
   * Renter and legal support email domains are configured to `gorentals.in` (e.g. `support@gorentals.in`, `privacy@gorentals.in`, `legal@gorentals.in`) instead of `gorentls.com`.
2. **Inactive Edge Authorization Middleware**:
   * `src/proxy.ts` implements token extraction, session sync to cookies (`gorentals_token`), and role-based redirect structures (RBAC) for dashboards.
   * **Failure**: Next.js does not run this file because no `src/middleware.ts` or root `middleware.ts` exists. Protected routes are vulnerable to direct URL access.
3. **Hardcoded Trust Indicators & Fake Metrics**:
   * `SearchListingCard` (search page) hardcodes a `4.9` review rating.
   * `ListingDetailClient` (listing detail page) hardcodes the review count to `(12 Reviews)` and the owner joined date to `since 2024 · Verified KYC`.
   * `StoreDetailPage` (store page) hardcodes owner ratings (`4.8 ★`) and verification bullet points (e.g. Identity Verified, Phone Verified, etc.).
4. **Missing Legal & Trust Pages**:
   * The footer points to `/about`, `/contact`, `/refund`, `/trust`, and `/owner-verification`. None of these pages exist in the codebase.
5. **No Payments Gate Feature Flag**:
   * No environment variable or server-side guard blocks Razorpay order creation when payments are disabled. If Razorpay variables are not set in staging, checkouts crash.
6. **Centralized Platform Fee Inconsistency**:
   * **Frontend**: `src/lib/pricing.ts` uses a `0.10` (10%) platform fee rate. `constants/index.ts` declares `SERVICE_FEE_PERCENTAGE = 0.10`.
   * **Backend**: `PricingCalculator.java` uses `PLATFORM_FEE_RATE = 0.05` (5%). `LedgerService.java` is hardcoded to a 5% ledger credit split.
   * **UI Text**: Help and listings pages state a 10% platform fee.
7. **SEO Schema & Canonical Tag Gaps**:
   * No `canonical` links exist in page layouts.
   * Homepage lacks WebSite, Organization, or LocalBusiness JSON-LD schemas. Listing details lack Product/Review schemas.
8. **Thin Local SEO Pages**:
   * `/rent/[category]/[city]` routes exist dynamically but lack robust, unique, 1000+ word content and FAQ blocks for Hyderabad.
9. **Missing Funnel Analytics**:
   * GA4, Microsoft Clarity, Meta Pixel, and specific event-trigger hooks (`search`, `signup`, `listing_creation`, `booking_intent`, `contact_clicks`) are not installed.

### 2.2 Partially Fixed Issues
1. **Platform Fee Mismatch**: Renter-facing actions in `checkout/page.tsx` and `book/page.tsx` reference the frontend's 10% value, while backend ledger calculations execute 5% splits, which will lead to accounting and payout balance disputes.

### 2.3 False Positives
1. **Sitemap & Robots Files**: The dynamic `robots.ts` and `sitemap.ts` files in the Next.js app directory are correctly structured and dynamically generate sitemaps using Supabase listing details. No static file recreation is needed; they only require updating the fallback domains to `gorentls.com`.

---

## 3. Unresolved Launch Blockers

| Code Location / Feature | Blocker Classification | Priority | Description / Resolution |
| :--- | :--- | :--- | :--- |
| **Next.js Middleware** | Security & Auth | **P0** | Create `src/middleware.ts` linking to `src/proxy.ts` to enforce Edge RBAC checks. |
| **Razorpay API Gating** | Financial Safety | **P0** | Implement `PAYMENTS_ENABLED` flag. Fallback to local sandbox booking simulation. |
| **Pricing Engine Inconsistency** | Financial Safety | **P0** | Standardize platform fee rate to 5% (`0.05`) in frontend config to match backend. |
| **Missing Brand Compliance** | Brand Integrity | **P1** | Replace all "GoRentals" and `@gorentals.in` references with "GoRentls" and `gorentls.com`. |
| **Empty Navigation Targets** | User Experience | **P1** | Implement `/about`, `/contact`, `/refund`, `/trust`, and `/owner-verification` pages. |
| **Fake Rating & Review Claims** | EEAT / Compliance | **P2** | Fetch real listing ratings from database or display safe empty state. |
| **Thin Local SEO Landing** | SEO & Traffic | **P3** | Populate Hyderabad categories with 1000+ words unique content, custom FAQs, and schemas. |

---

## 4. Risk Register

1. **Race Conditions in Sandbox Bookings**: Concurrent booking requests for identical dates on the same listing during sandbox verification must be blocked at database constraint level.
2. **Rerouting Errors on Sub-layouts**: Integrating `<Footer />` across all dashboard sub-layouts might cause CSS grid breaks or overlapping layouts. Footers must be placed in a standard layout wrapper.
3. **Data Loss During Sync**: Changing user/profile tables or triggers to support "Premium Verified" status must not cause registration hook crashes.
