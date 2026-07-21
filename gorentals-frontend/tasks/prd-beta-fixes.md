# PRD: GoRentls Beta Phase Critical Bug Fixes

## Project
- **Name:** gorentals-beta-fixes
- **Root:** c:\Users\sunil\Downloads\gorentls\gorentals-frontend

## Overview
Fix 8 verified bugs in the GoRentls codebase that are blockers for beta launch.
Every fix has been source-verified against the live codebase.

## User Stories

### US-001: Razorpay SDK Preload
**Priority:** P0
**File:** src/app/checkout/page.tsx
**Task:** Add a useEffect at component mount (after line 171) to preload the Razorpay checkout script. The function `loadRazorpayScript()` already exists at line 40. Just call it on mount.
**Acceptance:** `loadRazorpayScript()` is called in a useEffect with empty deps array. Build passes.

### US-002: Auth Login Redirect
**Priority:** P0
**File:** next.config.ts
**Task:** Add redirects for `/auth/login` → `/login` and `/auth/signup` → `/signup` in the redirects() array.
**Acceptance:** Redirects exist in next.config.ts. Build passes.

### US-003: KYC Markdown Fix
**Priority:** P0
**File:** src/app/(dashboard)/owner/kyc/page.tsx
**Task:** Replace literal `**48 hours**` with `<strong>48 hours</strong>` on line 272.
**Acceptance:** No raw markdown asterisks in the KYC page. Build passes.

### US-004: Create Listing Validation UX
**Priority:** P0
**File:** src/app/(protected)/create-listing/page.tsx
**Task:** Remove the disabled attribute from the Continue button (lines 453-457). Move validation into handleNextStep() with toast.error() messages.
**Acceptance:** Continue button is never disabled. Validation errors show as toasts. Build passes.

### US-005: Dynamic City in Checkout
**Priority:** P1
**File:** src/app/checkout/page.tsx
**Task:** Replace hardcoded "Mumbai" in the Safe Harbor Consent heading (line 576) with dynamic listing city.
**Acceptance:** City name is dynamic from listing data. Build passes.

### US-006: Booking & Payment Notifications
**Priority:** P1
**Files:** src/app/actions/bookings.ts, src/app/actions/payments.ts
**Task:** Add notification inserts after booking creation and payment confirmation.
**Acceptance:** Notifications are inserted for both renter and owner. Build passes.

### US-007: Notifications Parallel Queries
**Priority:** P1
**File:** src/services/notifications.ts
**Task:** Refactor getNotifications() to use Promise.all for parallel DB queries. Remove duplicate auth calls.
**Acceptance:** Only one auth call. Paginated + unread queries run in parallel. Build passes.

### US-008: Owner Nav Label
**Priority:** P2
**File:** src/app/(dashboard)/components/DashboardNav.tsx
**Task:** Rename "Overview" label to "Listings" in the OWNER_NAV config.
**Acceptance:** Nav shows "Listings" not "Overview". Build passes.
