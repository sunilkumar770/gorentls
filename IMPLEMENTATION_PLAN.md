# Master Implementation & Security Remediation Plan
## GoRentls Marketplace Production Frontend (`gorentals-frontend`)

**Document Version**: 1.0.0 — Authoritative  
**Date**: September 2, 2026  
**Auditor & Architect**: Staff Frontend Engineer + Application Security Engineer Pair  
**Status**: Ready for Review & Batch Approval  

---

## 1. Executive Summary & Mandatory Security Architecture

This document establishes the authoritative, phased implementation plan to systematically remediate all 35 findings documented in `AUDIT_REPORT.md`.

### Mandatory Security Protocol (Non-Negotiable)
> [!IMPORTANT]
> **Authorization & Role Claim Governance**:
> 1. **Zero Trust in `user_metadata` for Authorization**: Supabase `user_metadata` is client-writable via `supabase.auth.updateUser()`. It MUST NEVER be read to make RBAC or authorization decisions.
> 2. **Role Source of Truth**: User roles are written exclusively to `app_metadata` (`user_type` and `role`) on the server via `supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { user_type, role } })` using the `SUPABASE_SERVICE_ROLE_KEY`.
> 3. **Session Refresh Order**: Whenever a role is granted or switched, the server MUST execute a session refresh to generate a new JWT containing the updated `app_metadata` claims BEFORE setting authentication cookies (`gorentals_token`).
> 4. **Cryptographic JWT Verification**: Every Server Action and API Route handler MUST cryptographically verify JWT signatures using `verifyAndParseToken(token)` with HMAC-SHA256 / ES256 verification against `SUPABASE_JWT_SECRET`. `parseToken()` (unverified base64 decoding) is strictly prohibited in security perimeters.

---

## 2. Re-Ranked Backlog by True Risk

Findings are re-ranked from the original audit into 4 risk tiers based on active exploitability, financial risk, core user flow integrity, and quality:

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             RE-RANKED BACKLOG TIERS                              │
├────────┬──────────────────┬───────────┬──────────────────────────────────────────┤
│ Tier   │ Classification   │ Count     │ Key Finding IDs                          │
├────────┼──────────────────┼───────────┼──────────────────────────────────────────┤
│ Tier 0 │ Exploitable Now  │ 6 Issues  │ SEC-01, SEC-02, BKG-01, SEC-04, SEC-05,  │
│        │ (Security/IDOR)  │           │ RNT-02                                   │
├────────┼──────────────────┼───────────┼──────────────────────────────────────────┤
│ Tier 1 │ Broken Core Flow │ 7 Issues  │ OWN-01, OWN-02, OWN-03, OWN-04, OWN-05,  │
│        │ (Owner/KYC/Pay)  │           │ OWN-06 (PAY-01), SEC-03                  │
├────────┼──────────────────┼───────────┼──────────────────────────────────────────┤
│ Tier 2 │ Revenue/SEO/Trust│ 11 Issues │ RNT-01, RNT-03, RNT-04, RNT-05, SEO-01,  │
│        │ & Operations     │           │ SEO-02, MKT-01, MKT-02, LST-01 (OWN-07), │
│        │                  │           │ SEC-06, SEC-07                           │
├────────┼──────────────────┼───────────┼──────────────────────────────────────────┤
│ Tier 3 │ Quality, A11y,   │ 11 Issues │ UX-01, UX-02, DAT-01, WSH-01, A11Y-01,   │
│        │ Perf & Hygiene   │ + Linter  │ A11Y-02, A11Y-03, PERF-01..04, MON-01,   │
│        │                  │           │ DS-01..04, LOG-01 (185 ESLint Warnings)  │
└────────┴──────────────────┴───────────┴──────────────────────────────────────────┘
```

---

## 3. Dependency Graph

The following Mermaid diagram maps the structural dependencies across all batches:

```mermaid
graph TD
    subgraph Batch1["Batch 1: Auth & Authorization Core"]
        SEC01["SEC-01: Cryptographic JWT Verification in Actions"]
        SEC02["SEC-02: IDOR Prevention in Payment Orders"]
        BKG01["BKG-01: Ownership Verification in Booking Actions"]
        RNT02["RNT-02: Self-Booking Guard Server + Client"]
        SEC04["SEC-04: Date Blocking Ownership Checks"]
        SEC05["SEC-05: RBAC Guards on Reconciliation"]
        SEC03["SEC-03: Server getUser() in switch-role"]
        OWN01["OWN-01: app_metadata Role Sync & Token Refresh"]
        OWN02["OWN-02: OAuth Callback Sync Order"]
    end

    subgraph Batch2["Batch 2: KYC Unification & Verification"]
        OWN03["OWN-03: verifyUserKYCAction Profile Sync"]
        OWN04["OWN-04: AuthContext kycStatus & Listing Draft Unlock"]
        OWN05["OWN-05: Unified KYC Schema & Migration"]
        A11Y01["A11Y-01: KYC & Signup Input Label Associations"]
    end

    subgraph Batch3["Batch 3: Owner Operations & Payouts"]
        PAY01["PAY-01 / OWN-06: Payout Dashboard Bank Setup & Ledger"]
        LST01["LST-01 / OWN-07: Listing Edit Image & Rate Manager"]
        PERF01["PERF-01: Admin WebSocket Thrashing Fix"]
        RNT05["RNT-05: Return & Dispute CTAs on Booking Detail"]
    end

    subgraph Batch4["Batch 4: Checkout, Pricing & Booking Reliability"]
        RNT03["RNT-03: Timezone UTC Midnight Past-Date Fix"]
        RNT04["RNT-04: Harmonize /book with Quote & Deposits"]
        MKT01["MKT-01: Reconcile Zero-Deposit Marketing Copy"]
        MKT02["MKT-02: Owner Fee Calculator Inversion Fix"]
        SEC06["SEC-06: PostgREST Filter Injection Sanitizer"]
    end

    subgraph Batch5["Batch 5: Search, SEO & Discovery"]
        RNT01["RNT-01 / UX-01: Two-Way Search URL Sync + H1"]
        SEO01["SEO-01: Double Brand Title Suffix Fix"]
        SEO02["SEO-02: Robots Noindex on Private Layouts"]
        PERF03["PERF-03: next.config.ts Image Domains"]
        PERF04["PERF-04: CSS Media Query Sizing Fix"]
        WSH01["WSH-01: Wishlist Persistence Sync"]
        DAT01["DAT-01: Homepage Listings Ordering"]
    end

    subgraph Batch6["Batch 6: Quality, A11y, Design System & Hygiene"]
        A11Y02["A11Y-02: Missing H1 Headings across 7 Routes"]
        A11Y03["A11Y-03: Focus-Visible Ring Restoration"]
        MON01["MON-01: Sentry Error Boundaries & API Capture"]
        SEC07["SEC-07: PII Redaction in Sentry Scrubber"]
        PERF02["PERF-02: Raw img to next/image Migration"]
        DS01["DS-01..04: Component Deduplication & Theme Hex Cleanup"]
        LOG01["LOG-01: useAuth Hot-Path Logging & 185 ESLint Warnings"]
    end

    %% Dependencies
    OWN01 --> OWN03
    OWN01 --> OWN04
    SEC01 --> BKG01
    SEC01 --> SEC02
    OWN03 --> OWN05
    OWN05 --> PAY01
    OWN04 --> LST01
    BKG01 --> RNT05
    SEC01 --> RNT03
    RNT03 --> RNT04
    RNT04 --> MKT01
    SEO01 --> SEO02
    A11Y01 --> A11Y02
    LOG01 --> DS01
```

---

## 4. PR Batches (6 Independently Deployable Units)

Each batch represents an isolated branch, tested first, verified in browser, documented, and approved before merge:

| Batch | Branch Name | Focus Scope | Key Deliverables & Risk Mitigations |
| :---: | :--- | :--- | :--- |
| **1** | `fix/batch-1-auth-security` | Auth, JWT Verification & Authorization Core | • SEC-01: `verifyAndParseToken` everywhere<br>• SEC-02: IDOR check in `createOrderAction`<br>• BKG-01: Owner checks on accept/reject<br>• RNT-02: Server & client self-booking guard<br>• SEC-04 & SEC-05: Date block & admin reconciliation checks<br>• SEC-03: `getUser()` in `switch-role`<br>• OWN-01: `app_metadata` role update + cookie refresh<br>• OWN-02: OAuth callback token sync order |
| **2** | `fix/batch-2-kyc-unification` | KYC Unification & Verification Pipeline | • OWN-03: `verifyUserKYCAction` profile synchronization<br>• OWN-04: `AuthContext` KYC claims & draft unlock<br>• OWN-05: Single unified KYC schema + migration script<br>• Redirect `/owner/onboarding/kyc` ➔ `/owner/kyc`<br>• A11Y-01: Form input/label `id`/`htmlFor` bindings |
| **3** | `fix/batch-3-owner-operations` | Owner Dashboard, Payouts & Inventory | • PAY-01 / OWN-06: Wire `/owner/payouts` to bank setup & ledger<br>• LST-01 / OWN-07: Interactive edit-mode image manager<br>• PERF-01: Admin WebSocket subscription debouncing<br>• RNT-05: Return & Dispute CTAs on booking detail |
| **4** | `fix/batch-4-checkout-pricing` | Transaction Reliability, Timezones & Pricing | • RNT-03: Timezone UTC midnight past-date parsing fix<br>• RNT-04: Harmonize `/book` pricing with `/checkout`<br>• MKT-01 & MKT-02: Reconcile "Zero Deposit" copy & fee calculator<br>• SEC-06: PostgREST search filter sanitizer |
| **5** | `fix/batch-5-search-seo` | Search Hub, SEO & Crawling Directives | • RNT-01 / UX-01: Two-way URL parameter sync on search hub<br>• SEO-01: Strip double brand title suffix on 11 public pages<br>• SEO-02: Add `robots: noindex` to private layouts & fix `robots.ts`<br>• PERF-03 & PERF-04: Add image domains & fix CSS media query syntax<br>• WSH-01 & DAT-01: Wishlist persistence & homepage query ordering |
| **6** | `fix/batch-6-quality-hygiene` | Accessibility, Design System, Sentry & Hygiene | • A11Y-02: Missing `<h1>` headings on 7 core pages<br>• A11Y-03: Restore `focus-visible` outline rings<br>• MON-01 & SEC-07: Sentry boundary capture & PII scrubber regexes<br>• PERF-02: 15+ `<img>` tags migrated to `<Image />`<br>• DS-01..04: Unify duplicate cards, clean 350+ hex overrides, remove `/subscribe`<br>• LOG-01 / HYG-01: Remove `useAuth` hot-path log & resolve 185 ESLint warnings |

---

## 5. Per-Fix Detailed Specifications

### BATCH 1: Auth & Authorization Core

---

#### 1.1 `SEC-01`: Cryptographic JWT Verification in Server Actions
* **Severity**: P0 Blocker (Tier 0)
* **Root Cause**: `src/app/actions/bookings.ts#L6, #L33, #L135, #L190, #L245, #L273, #L301, #L385`, `src/app/actions/availability.ts#L6, #L22`, `src/app/actions/escrow.ts#L7, #L83` call `parseToken(token)` which performs unverified `jwtDecode`. Any unsigned token payload is accepted.
* **Files to Change**:
  - `src/app/actions/bookings.ts`
  - `src/app/actions/availability.ts`
  - `src/app/actions/escrow.ts`
* **Files at Risk of Regression**: All booking mutations, date blocks, and dispute actions.
* **Implementation Approach**:
  ```ts
  import { verifyAndParseToken } from '@/utils/jwt';

  // Replace all:
  // const claims = parseToken(token);
  // With:
  const claims = await verifyAndParseToken(token);
  if (!claims || !claims.sub) {
    return { error: 'UNAUTHORIZED', message: 'Invalid or expired authentication session' };
  }
  ```
* **Test Plan**:
  - Unit Test: Pass tampered/unsigned JWT to `createBookingAction`, `acceptBookingAction`, `blockDatesAction` -> verify rejection with `UNAUTHORIZED`.
  - Integration Test: Pass validly signed JWT -> verify successful execution.
  - Browser Verification: Verify booking creation and owner actions succeed when signed in with real credentials.
* **Acceptance Criteria**: Unsigned or forged JWTs are rejected with 401/UNAUTHORIZED; valid signed tokens are accepted.
* **Rollback Strategy**: Git revert of commit `fix(SEC-01)`.
* **Effort Estimate**: M

---

#### 1.2 `SEC-02`: IDOR Prevention in `createOrderAction`
* **Severity**: P0 Blocker (Tier 0)
* **Root Cause**: `src/app/actions/payments.ts#L58-L108` queries the booking using admin client and creates a Razorpay order without checking if `booking.renter_id === claims.sub`.
* **Files to Change**:
  - `src/app/actions/payments.ts`
* **Files at Risk of Regression**: Renter payment order initiation at `/checkout`.
* **Implementation Approach**:
  ```ts
  export async function createOrderAction(data: { bookingId: string; paymentKind: 'ADVANCE' | 'FINAL' | 'SECURITY_DEPOSIT' }) {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };
    const claims = await verifyAndParseToken(token);
    if (!claims?.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseAdminClient();
    const { data: booking, error: bookingError } = await supabase
      .from('bookings')
      .select('*, listing:listings(*)')
      .eq('id', data.bookingId)
      .maybeSingle();

    if (bookingError || !booking) return { error: 'Booking not found' };

    // Authorization check: Only the renter or an admin can generate a payment order
    if (booking.renter_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to make payments for this booking.' };
    }
    ...
  }
  ```
* **Test Plan**:
  - Unit Test: User A attempts to call `createOrderAction` for User B's booking -> returns `FORBIDDEN`.
  - Integration Test: User A calls `createOrderAction` for their own booking -> creates order successfully.
* **Acceptance Criteria**: Only the owner of the booking (`renter_id`) or an administrator can initialize payment orders.
* **Rollback Strategy**: Git revert of commit `fix(SEC-02)`.
* **Effort Estimate**: S

---

#### 1.3 `BKG-01`: Ownership Verification in `acceptBookingAction` & `rejectBookingAction`
* **Severity**: P0 Blocker (Tier 0)
* **Root Cause**: `src/app/actions/bookings.ts#L130-L183` and `#L185-L238` transition booking status without verifying that `booking.listing.owner_id === claims.sub`.
* **Files to Change**:
  - `src/app/actions/bookings.ts`
* **Files at Risk of Regression**: Owner accept/reject buttons in `/owner/bookings` and `/dashboard/bookings/[id]`.
* **Implementation Approach**:
  ```ts
  // Fetch booking with listing owner info
  const { data: booking, error: fetchErr } = await supabase
    .from('bookings')
    .select('*, listing:listings(owner_id, title)')
    .eq('id', bookingId)
    .maybeSingle();

  if (fetchErr || !booking) return { error: 'Booking not found' };

  if (booking.listing?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
    return { error: 'FORBIDDEN', message: 'You are not authorized to manage this booking.' };
  }
  ```
* **Test Plan**:
  - Unit Test: Non-owner calls `acceptBookingAction(bookingId)` -> returns `FORBIDDEN`.
  - Unit Test: Valid listing owner calls `acceptBookingAction(bookingId)` -> succeeds.
* **Acceptance Criteria**: Only the listing's owner or an admin can accept or reject a booking request.
* **Rollback Strategy**: Git revert of commit `fix(BKG-01)`.
* **Effort Estimate**: S

---

#### 1.4 `RNT-02`: Server-Side & Client-Side Self-Booking Prevention
* **Severity**: P0 Blocker (Tier 0)
* **Root Cause**: `src/app/(public)/listings/[id]/ListingDetailClient.tsx#L176-L207` renders "Book Now" CTA without checking `user?.id === listing.owner_id`. While `createBookingAction` checks `listing.owner_id === claims.sub`, `claims` was using unverified `parseToken`.
* **Files to Change**:
  - `src/app/(public)/listings/[id]/ListingDetailClient.tsx`
  - `src/app/actions/bookings.ts`
  - `src/app/api/payments/quote/route.ts`
* **Files at Risk of Regression**: Listing detail page booking drawer & quote API.
* **Implementation Approach**:
  - In `ListingDetailClient.tsx`:
    ```tsx
    const isOwnerOfListing = user?.id && listing.owner_id === user.id;
    // When isOwnerOfListing is true, disable Book Now CTA and show:
    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-sm font-medium">
      You are viewing your own listing. Use the Owner Dashboard to manage it.
    </div>
    ```
  - In `bookings.ts` and `quote/route.ts`: Enforce strict `listing.owner_id === claims.sub` check with cryptographically verified claims.
* **Test Plan**:
  - Unit Test: Call `quote` and `createBookingAction` with `claims.sub === listing.owner_id` -> returns 400 "Cannot book own listing".
  - Browser Verification: Log in as owner, view own listing -> Book Now CTA is disabled with informative banner.
* **Acceptance Criteria**: Owners cannot initiate or proceed through booking/checkout on their own items.
* **Rollback Strategy**: Git revert of commit `fix(RNT-02)`.
* **Effort Estimate**: S

---

#### 1.5 `SEC-04` & `SEC-05`: Authorization Checks on Availability & Reconciliation
* **Severity**: P1 High (Tier 0)
* **Root Cause**: `src/app/actions/availability.ts#L27-L77` allows any authenticated user to block/unblock dates on any listing. `src/app/actions/reconciliation.ts#L12-L153` allows non-admins to trigger financial audits.
* **Files to Change**:
  - `src/app/actions/availability.ts`
  - `src/app/actions/reconciliation.ts`
* **Implementation Approach**:
  - In `availability.ts`: Check `listing.owner_id === claims.sub || claims.role === 'ADMIN'`.
  - In `reconciliation.ts`: Assert `claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN'`.
* **Test Plan**:
  - Unit Test: Non-owner calls `blockDatesAction` -> returns `FORBIDDEN`.
  - Unit Test: Non-admin calls `triggerReconciliationAction` -> returns `FORBIDDEN`.
* **Acceptance Criteria**: Unauthorized users cannot tamper with inventory availability or financial reconciliation jobs.
* **Rollback Strategy**: Git revert of commit `fix(SEC-04-05)`.
* **Effort Estimate**: S

---

#### 1.6 `SEC-03`: Insecure `getSession()` in Role Switch
* **Severity**: P1 High (Tier 1)
* **Root Cause**: `src/app/api/auth/switch-role/route.ts#L20-L24` uses `supabase.auth.getSession()` on the server, which trusts unverified cookie state.
* **Files to Change**:
  - `src/app/api/auth/switch-role/route.ts`
* **Implementation Approach**:
  ```ts
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const userId = user.id;
  ```
* **Test Plan**:
  - Unit Test: Mock invalid session cookie -> `switch-role` returns 401.
  - Integration Test: Valid authenticated session -> returns user id and proceeds.
* **Acceptance Criteria**: Endpoint uses server-verified `getUser()`.
* **Rollback Strategy**: Git revert of commit `fix(SEC-03)`.
* **Effort Estimate**: S

---

#### 1.7 `OWN-01`: Secure `app_metadata` Role Synchronization & Token Refresh
* **Severity**: P0 Blocker (Tier 1)
* **Root Cause**: `src/app/actions/auth.ts#L237-L247` writes `user_type` to `user_metadata` during `signUpAction`. `switch-role/route.ts#L38-L67` updates `app_metadata` but does not refresh the session or update the `gorentals_token` cookie. `middleware.ts#L272-L279` reads the stale cookie and redirects to `/owner-verification`.
* **Files to Change**:
  - `src/app/actions/auth.ts`
  - `src/app/api/auth/switch-role/route.ts`
  - `src/middleware.ts`
  - `src/utils/jwt.ts`
* **Implementation Approach**:
  1. In `signUpAction` (`auth.ts`):
     - After `supabase.auth.signUp()`, call `supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { user_type: userType, role: userType } })`.
     - Also ensure `public.users` record has `user_type: userType`.
     - Refresh session via `supabase.auth.refreshSession()` to ensure the newly issued `access_token` contains `app_metadata.user_type`.
     - Write the refreshed token to the `gorentals_token` cookie.
  2. In `switch-role` (`route.ts`):
     - Update `app_metadata` via admin client.
     - Call `supabase.auth.refreshSession()` to acquire an updated token.
     - Set the updated `gorentals_token` cookie in the response headers.
  3. In `jwt.ts` & `middleware.ts`:
     - Maintain strict reading of `app_metadata.user_type` (NEVER fall back to `user_metadata`).
* **Test Plan**:
  - Unit Test: Signup as `OWNER` -> verify `verifyAndParseToken` resolves `role: 'OWNER'`.
  - Integration Test: Call `switch-role` -> verify `Set-Cookie` header has token with `role: 'OWNER'`.
  - Browser E2E: Sign up as owner -> redirected to `/owner` dashboard with no redirect loop to `/owner-verification`.
* **Acceptance Criteria**: New owner signup or role switch immediately allows access to `/owner` within 2 seconds without looping.
* **Rollback Strategy**: Git revert of commit `fix(OWN-01)`.
* **Effort Estimate**: M

---

#### 1.8 `OWN-02`: Google OAuth Callback Token Sync Order
* **Severity**: P0 Blocker (Tier 1)
* **Root Cause**: `src/app/auth/callback/route.ts#L50` sets the `gorentals_token` cookie BEFORE `syncGoogleUser` runs and updates `app_metadata`. The client receives the initial token without the owner claim, and `/owner` redirects to `/owner-verification`.
* **Files to Change**:
  - `src/app/auth/callback/route.ts`
* **Implementation Approach**:
  - In `auth/callback/route.ts`:
    1. Exchange OAuth code for session.
    2. Extract target role from `role` query param (single source of truth; cookie-relay removed).
    3. Execute `syncGoogleUser({ id, email, full_name, user_type: targetRole })`.
    4. Update `app_metadata` using service-role admin client if `targetRole === 'OWNER'`.
    5. Call `supabase.auth.refreshSession()` to obtain a new `access_token` reflecting updated `app_metadata`.
    6. Set `gorentals_token` cookie with the refreshed `access_token`.
    7. Redirect to `/owner` (if owner) or `/dashboard` (if renter).
* **Test Plan**:
  - Integration Test: Mock OAuth code exchange with `role=OWNER` -> verify cookie is set with refreshed token containing `app_metadata.user_type: 'OWNER'`.
  - Browser Verification: OAuth sign-in with owner intent -> lands cleanly on `/owner`.
* **Acceptance Criteria**: Google OAuth signup as owner sets refreshed cookie and navigates directly to `/owner`.
* **Rollback Strategy**: Git revert of commit `fix(OWN-02)`.
* **Effort Estimate**: M

---

### BATCH 2: KYC Unification & Verification Pipeline

---

#### 2.1 `OWN-03`: `verifyUserKYCAction` Profile Synchronization Fix
* **Severity**: P0 Blocker (Tier 1)
* **Root Cause**: `src/app/actions/admin.ts#L56-L74` skips updating `user_profiles.kyc_status` when an `owner_kyc_applications` row exists (`if (!kycData || kycData.length === 0)`).
* **Files to Change**:
  - `src/app/actions/admin.ts`
* **Implementation Approach**:
  - Remove conditional branch: ALWAYS update both `owner_kyc_applications.status = 'APPROVED'` AND `user_profiles.kyc_status = 'APPROVED'`, `user_profiles.is_verified = true`, `business_owners.is_verified = true`.
* **Test Plan**:
  - Unit Test: Call `verifyUserKYCAction(userId)` for user with store application -> both `owner_kyc_applications` and `user_profiles` have status `APPROVED`.
* **Acceptance Criteria**: Admin approval sets `user_profiles.kyc_status = 'APPROVED'` and `is_verified = true`.
* **Rollback Strategy**: Git revert of commit `fix(OWN-03)`.
* **Effort Estimate**: S

---

#### 2.2 `OWN-04`: `AuthContext` KYC Claims & Listing Draft Mode Unlock
* **Severity**: P0 Blocker (Tier 1)
* **Root Cause**: `src/context/AuthContext.tsx#L75-L81` omits `kycStatus`, causing `isKycApproved = user?.kycStatus === 'APPROVED'` in `create-listing/page.tsx#L156` to permanently evaluate to `false`.
* **Files to Change**:
  - `src/context/AuthContext.tsx`
  - `src/app/(protected)/create-listing/page.tsx`
* **Implementation Approach**:
  - In `AuthContext.tsx`, fetch `kyc_status` and `is_verified` during profile loading from `user_profiles` / `app_metadata` and attach to `user` state: `{ id, email, fullName, role, userType, kycStatus, isVerified }`.
  - In `create-listing/page.tsx`, evaluate `isKycApproved = user?.kycStatus === 'APPROVED' || user?.isVerified === true || user?.role === 'ADMIN'`.
* **Test Plan**:
  - Integration Test: Verified owner creates listing -> "Publish Gear Live" button is enabled; listing is published with `is_published = true`.
* **Acceptance Criteria**: KYC-approved owners can immediately publish live listings.
* **Rollback Strategy**: Git revert of commit `fix(OWN-04)`.
* **Effort Estimate**: M

---

#### 2.3 `OWN-05`: Single Unified KYC Schema, Migration & Route Redirection
* **Severity**: P0 Blocker (Tier 1)
* **Root Cause**: Three fragmented KYC implementations exist (`/owner/kyc`, `/owner/onboarding/kyc`, `KYCModal.tsx`).
* **Files to Change**:
  - `src/app/(dashboard)/owner/onboarding/kyc/page.tsx` (Add permanent redirect to `/owner/kyc`)
  - `src/app/(dashboard)/owner/kyc/page.tsx` (Add bank account & PAN fields if missing)
  - `supabase-migrations/20260902_unify_kyc_schema.sql` (New unified migration)
* **Database Migration & Rollback Plan**:
  - **Migration (`20260902_unify_kyc_schema.sql`)**:
    ```sql
    -- Consolidate KYC state into owner_kyc_applications and user_profiles
    ALTER TABLE owner_kyc_applications 
      ADD COLUMN IF NOT EXISTS pan_number VARCHAR(10),
      ADD COLUMN IF NOT EXISTS gst_number VARCHAR(15),
      ADD COLUMN IF NOT EXISTS bank_account_number VARCHAR(30),
      ADD COLUMN IF NOT EXISTS bank_ifsc VARCHAR(11),
      ADD COLUMN IF NOT EXISTS bank_beneficiary_name VARCHAR(100);

    -- Sync existing data from user_profiles to owner_kyc_applications
    UPDATE owner_kyc_applications oka
    SET 
      pan_number = COALESCE(oka.pan_number, up.pan_number),
      gst_number = COALESCE(oka.gst_number, up.gst_number)
    FROM user_profiles up
    WHERE oka.user_id = up.user_id;
    ```
  - **Rollback (`20260902_unify_kyc_schema_rollback.sql`)**:
    ```sql
    ALTER TABLE owner_kyc_applications 
      DROP COLUMN IF EXISTS pan_number,
      DROP COLUMN IF EXISTS bank_account_number,
      DROP COLUMN IF EXISTS bank_ifsc,
      DROP COLUMN IF EXISTS bank_beneficiary_name;
    ```
* **Test Plan**:
  - Test migration script idempotency against database.
  - Navigate to `/owner/onboarding/kyc` -> redirects cleanly to `/owner/kyc`.
* **Acceptance Criteria**: Single entry point for KYC; all documents and bank details are captured in one submission.
* **Rollback Strategy**: Execute rollback SQL script and revert code changes.
* **Effort Estimate**: L

---

#### 2.4 `A11Y-01`: Form Label Associations in KYC & Signup
* **Severity**: P1 High (Tier 3)
* **Root Cause**: `src/app/(auth)/signup/page.tsx#L239-L306` and `src/app/(dashboard)/owner/kyc/page.tsx#L387-L568` omit `htmlFor` and `id` attributes on form inputs.
* **Files to Change**:
  - `src/app/(auth)/signup/page.tsx`
  - `src/app/(dashboard)/owner/kyc/page.tsx`
* **Implementation Approach**: Explicitly bind every `<label htmlFor="field-id">` to `<input id="field-id">`.
* **Acceptance Criteria**: Clicking labels focuses corresponding inputs; screen readers correctly announce input names.
* **Effort Estimate**: S

---

### BATCH 3: Owner Operations & Payouts

---

#### 3.1 `PAY-01` / `OWN-06`: Connect Payouts Dashboard to Bank Setup & Ledger
* **Severity**: P1 High (Tier 1)
* **Root Cause**: `src/app/(dashboard)/owner/payouts/page.tsx#L23-L66` renders static `₹0.00` balances and a "Coming Soon" placeholder, failing to query `owner_payout_accounts` or `/api/owner/setup-fund-account`.
* **Files to Change**:
  - `src/app/(dashboard)/owner/payouts/page.tsx`
  - `src/services/payouts.ts`
  - `src/app/api/owner/setup-fund-account/route.ts`
* **Implementation Approach**:
  - Query active payout balance, pending escrow funds, and linked bank account status from `owner_payout_accounts` and `ledger_transactions`.
  - Render "Link Bank Account via RazorpayX" CTA when unlinked, opening a secure modal calling `/api/owner/setup-fund-account`.
* **Test Plan**:
  - Integration Test: Verified owner with linked bank account views `/owner/payouts` -> sees active bank account and real balance.
* **Acceptance Criteria**: Real ledger balances and linked bank status displayed; bank account setup modal operational.
* **Rollback Strategy**: Git revert of commit `fix(PAY-01)`.
* **Effort Estimate**: M

---

#### 3.2 `LST-01` / `OWN-07`: Interactive Edit-Mode Image & Rate Manager
* **Severity**: P1 High (Tier 2)
* **Root Cause**: `src/app/(dashboard)/owner/listings/[id]/edit/page.tsx#L425-L452` has a static thumbnail preview with no image upload, deletion, or reordering.
* **Files to Change**:
  - `src/app/(dashboard)/owner/listings/[id]/edit/page.tsx`
  - `src/components/listing/ImageUploadManager.tsx`
* **Implementation Approach**:
  - Integrate image dropzone allowing owners to add new images (with client compression), delete existing images, and designate primary cover photo.
* **Acceptance Criteria**: Owner can upload new photos and remove existing photos on existing listings.
* **Effort Estimate**: M

---

#### 3.3 `PERF-01`: Admin Tab WebSocket Subscription Thrashing Fix
* **Severity**: P2 Medium (Tier 3)
* **Root Cause**: `src/app/(protected)/admin/components/OwnersTab.tsx#L50-L68` and `UsersTab.tsx` include `[load]` in the `useEffect` dependency array, tearing down and re-creating WebSocket connections on every keystroke.
* **Files to Change**:
  - `src/app/(protected)/admin/components/OwnersTab.tsx`
  - `src/app/(protected)/admin/components/UsersTab.tsx`
* **Implementation Approach**: Store the `load` function in a `useRef` or decouple the realtime subscription from search state changes.
* **Acceptance Criteria**: Realtime WebSocket channel remains established during search queries and pagination.
* **Effort Estimate**: S

---

#### 3.4 `RNT-05`: Return & Dispute CTAs on Booking Detail Page
* **Severity**: P1 High (Tier 2)
* **Root Cause**: `src/app/(dashboard)/dashboard/bookings/[id]/page.tsx#L332-L426` renders zero action buttons when a rental is `IN_USE`.
* **Files to Change**:
  - `src/app/(dashboard)/dashboard/bookings/[id]/page.tsx`
* **Implementation Approach**:
  - When `booking.status === 'IN_USE'`, render "Initiate Return" (`/my-rentals/[id]/return`) and "Report Issue / Dispute" (`/my-rentals/[id]/dispute`) buttons.
* **Acceptance Criteria**: Renters can initiate returns or dispute bookings directly from the booking detail screen.
* **Effort Estimate**: S

---

### BATCH 4: Checkout, Pricing & Booking Reliability

---

#### 4.1 `RNT-03`: Timezone UTC Midnight Past-Date Parsing Fix
* **Severity**: P1 High (Tier 2)
* **Root Cause**: `src/app/api/payments/quote/route.ts#L33-L50` and `src/app/actions/bookings.ts#L39-L46` parse `"YYYY-MM-DD"` via `new Date("YYYY-MM-DD")` (UTC midnight). On UTC servers, early morning IST bookings trigger false "Selected start date is in the past" 409 errors.
* **Files to Change**:
  - `src/app/api/payments/quote/route.ts`
  - `src/app/actions/bookings.ts`
  - `src/lib/date-utils.ts`
* **Implementation Approach**:
  - Use calendar-day arithmetic in IST (+05:30) or normalize dates by extracting `[year, month, day]` integers directly without UTC timezone shifting.
* **Test Plan**:
  - Unit Test: Test date comparison at UTC 00:01 on `2026-09-02` with start date `2026-09-02` (IST 05:31) -> evaluates as today (valid).
* **Acceptance Criteria**: Same-day bookings created in IST never trigger false past-date rejections.
* **Effort Estimate**: S

---

#### 4.2 `RNT-04`: Harmonize Legacy `/book` with Quote Engine & Deposits
* **Severity**: P1 High (Tier 2)
* **Root Cause**: `src/app/book/page.tsx#L97-L103` computes arbitrary estimates without security deposits and does not call `/api/payments/quote`.
* **Files to Change**:
  - `src/app/book/page.tsx`
* **Implementation Approach**:
  - Refactor `src/app/book/page.tsx` to query `/api/payments/quote` for authoritative price breakdowns including advance and security deposit, or redirect `/book?listingId=...` directly to `/checkout?listingId=...`.
* **Acceptance Criteria**: Exact price consistency between booking intent and checkout settlement.
* **Effort Estimate**: S

---

#### 4.3 `MKT-01` & `MKT-02`: Reconcile Marketing Claims & Fee Calculator
* **Severity**: P0 / P1 (Tier 2)
* **Root Cause**: `/pricing`, `/search`, and localized SEO landing pages promise "Zero Security Deposit" while checkout collects 100% upfront deposit. `PricingClient.tsx` deducts 5% from owners when the platform surcharges renters.
* **Files to Change**:
  - `src/app/(public)/pricing/page.tsx`
  - `src/app/(public)/pricing/PricingClient.tsx`
  - `src/app/(public)/trust/page.tsx`
  - Localized copy in `src/app/(public)/rent/[category]/[city]/page.tsx`
* **Implementation Approach**:
  - Update copy to state: "100% Refundable Security Deposit held in secure Escrow".
  - Update owner calculator in `PricingClient.tsx` to display: "0% Commission for Owners — You keep 100% of your listed rental price. (5% platform fee paid by renter)".
* **Acceptance Criteria**: Marketing, pricing calculator, and checkout billing logic are 100% aligned.
* **Effort Estimate**: S

---

#### 4.4 `SEC-06`: PostgREST Search Filter Sanitizer
* **Severity**: P1 High (Tier 2)
* **Root Cause**: `src/services/admin.ts#L209, #L275` and `src/app/(protected)/admin/kyc-stores/page.tsx#L115-L117` interpolate raw search strings into `.or(...)` filter literals.
* **Files to Change**:
  - `src/services/admin.ts`
  - `src/app/(protected)/admin/kyc-stores/page.tsx`
  - `src/lib/sanitize.ts`
* **Implementation Approach**:
  - Create helper `sanitizePostgrestFilter(term: string): string` that escapes or strips characters `[,().\\]` before building PostgREST filter clauses.
* **Test Plan**:
  - Unit Test: Search with `test,admin()` -> properly sanitized, does not crash PostgREST query.
* **Acceptance Criteria**: Special characters in admin search queries do not cause 400 Bad Request crashes or injection.
* **Effort Estimate**: S

---

### BATCH 5: Search, SEO & Discovery

---

#### 5.1 `RNT-01` / `UX-01`: Two-Way Search URL Parameter Sync & H1 Heading
* **Severity**: P1 High (Tier 2)
* **Root Cause**: `src/app/(public)/search/SearchPageClient.tsx#L758-L766` updates only local React state on query/filter changes, ignoring browser URL.
* **Files to Change**:
  - `src/app/(public)/search/SearchPageClient.tsx`
  - `src/app/(public)/search/page.tsx`
* **Implementation Approach**:
  - Use `useRouter` and `usePathname` with `router.replace` on filter mutations (debounced query, category, city, price range).
  - Add explicit semantic `<h1>` element above search results: `"Rental Listings in {city || 'All Cities'}"`.
* **Acceptance Criteria**: Search state persists across page refreshes and can be shared via URL.
* **Effort Estimate**: M

---

#### 5.2 `SEO-01`: Double Brand Title Suffix Remediation
* **Severity**: P1 High (Tier 2)
* **Root Cause**: `src/app/layout.tsx#L18-L21` defines `template: '%s | GoRentls'`. 11 child pages in `src/app/(public)/*/page.tsx` export titles containing `— GoRentls`, producing `<title>About Us — GoRentls | GoRentls</title>`.
* **Files to Change**:
  - `src/app/(public)/about/page.tsx`
  - `src/app/(public)/cancellation-policy/page.tsx`
  - `src/app/(public)/contact/page.tsx`
  - `src/app/(public)/damage-policy/page.tsx`
  - `src/app/(public)/dispute-policy/page.tsx`
  - `src/app/(public)/owner-verification/page.tsx`
  - `src/app/(public)/privacy/page.tsx`
  - `src/app/(public)/refund/page.tsx`
  - `src/app/(public)/rental-agreement/page.tsx`
  - `src/app/(public)/terms/page.tsx`
  - `src/app/(public)/trust/page.tsx`
* **Implementation Approach**: Strip `— GoRentls` from all 11 child metadata title strings (e.g. `title: 'About Us'`).
* **Acceptance Criteria**: Rendered `<title>` tags on all 11 pages output clean single-suffix titles: `<title>About Us | GoRentls</title>`.
* **Effort Estimate**: S

---

#### 5.3 `SEO-02`: Robots Noindex Directives & Robots.ts Configuration
* **Severity**: P1 High (Tier 2)
* **Root Cause**: Protected layouts (`(protected)/layout.tsx`, `(protected)/admin/layout.tsx`, `book/layout.tsx`, `checkout/layout.tsx`) omit `robots: { index: false, follow: false }`. `src/app/robots.ts#L16` disallows non-existent `/auth/`.
* **Files to Change**:
  - `src/app/(protected)/layout.tsx`
  - `src/app/(protected)/admin/layout.tsx`
  - `src/app/book/layout.tsx`
  - `src/app/checkout/layout.tsx`
  - `src/app/robots.ts`
* **Implementation Approach**:
  - Add `export const metadata: Metadata = { robots: { index: false, follow: false } };` to protected layouts.
  - In `robots.ts`, update disallow list to `['/dashboard/', '/owner/', '/admin/', '/checkout/', '/book/', '/api/']`.
* **Acceptance Criteria**: Private and transactional pages render `<meta name="robots" content="noindex, nofollow">`.
* **Effort Estimate**: S

---

#### 5.4 `PERF-03`, `PERF-04`, `WSH-01`, `DAT-01`: Performance & Data Polish
* **Severity**: P2 Medium (Tier 3)
* **Root Cause**: `next.config.ts` omits Google avatar domains; `ListingCard.tsx` has malformed media query; wishlist lacks localStorage sync; homepage listings lack deterministic ordering.
* **Files to Change**:
  - `next.config.ts`
  - `src/app/(public)/components/ListingCard.tsx`
  - `src/hooks/useFavorites.ts`
  - `src/app/(public)/page.tsx`
* **Acceptance Criteria**: No broken image hosts; responsive image sizes valid; wishlist synced; homepage listings ordered deterministically.
* **Effort Estimate**: S

---

### BATCH 6: Quality, A11y, Design System & Hygiene

---

#### 6.1 `A11Y-02` & `A11Y-03`: Heading Hierarchy & Focus Rings
* **Severity**: P1 / P2 (Tier 3)
* **Root Cause**: 7 routes lack `<h1>` headings; admin tables strip focus rings with `focus:outline-none`.
* **Files to Change**:
  - `src/app/(auth)/login/page.tsx`
  - `src/app/(auth)/signup/page.tsx`
  - `src/app/(dashboard)/dashboard/page.tsx`
  - `src/app/(dashboard)/owner/page.tsx`
  - `src/app/(dashboard)/owner/listings/page.tsx`
  - `src/app/(dashboard)/owner/listings/[id]/edit/page.tsx`
  - `src/app/(protected)/create-listing/page.tsx`
  - Admin tab components (`LedgerTab.tsx`, `PayoutAccountsTab.tsx`, `PayoutsTab.tsx`, `ReconciliationTab.tsx`)
* **Acceptance Criteria**: All 7 routes contain semantically valid `<h1>` landmarks; interactive table controls display visible focus rings (`focus-visible:ring-2 focus-visible:ring-indigo-500`).
* **Effort Estimate**: M

---

#### 6.2 `MON-01` & `SEC-07`: Sentry Telemetry & PII Data Scrubber
* **Severity**: P1 / P2 (Tier 2 & 3)
* **Root Cause**: App Router error boundaries omit `Sentry.captureException`; client config scrubber omits phone/email/address regexes.
* **Files to Change**:
  - `src/app/error.tsx`
  - `src/app/global-error.tsx`
  - `src/app/(dashboard)/error.tsx`
  - `sentry.client.config.ts`
* **Implementation Approach**:
  - In error boundaries: Add `useEffect(() => { Sentry.captureException(error); }, [error]);`.
  - In `sentry.client.config.ts`: Expand `sensitivePatterns` with comprehensive regexes for phone numbers, emails, PIN codes, and street addresses.
* **Acceptance Criteria**: Unhandled exceptions dispatched to Sentry; zero customer PII in telemetry payloads.
* **Effort Estimate**: S

---

#### 6.3 `PERF-02` & `DS-01..04`: Image Optimization, Design System & Stub Cleanup
* **Severity**: P2 / P3 (Tier 3)
* **Root Cause**: 15+ raw `<img>` tags; 3 duplicate `ListingCard`s; 2 `BookingCard`s; dead `/subscribe` stub; 350+ hardcoded hex colors.
* **Files to Change**:
  - Components using raw `<img>` (e.g. `BookingCard.tsx`, `MessagePreview.tsx`, `Avatar.tsx`)
  - `src/app/(public)/components/ListingCard.tsx` & `src/components/listing/ListingCard.tsx`
  - `src/app/(protected)/subscribe/page.tsx` (Remove or redirect cleanly)
* **Acceptance Criteria**: All images rendered with `next/image`; unified cards; zero dead routes.
* **Effort Estimate**: M

---

#### 6.4 `LOG-01` / `HYG-01`: Console Cleanup & ESLint Warning Resolution
* **Severity**: P1 / P2 (Tier 3)
* **Root Cause**: Severe hot-path logging in `src/hooks/useAuth.ts#L8` (`console.log('[useAuth] rendered', user?.id)`); 185 ESLint warnings across codebase (149 unused vars).
* **Files to Change**:
  - `src/hooks/useAuth.ts`
  - All files containing unused imports/variables and debug console logs
* **Acceptance Criteria**: Zero console pollution during user navigation; ESLint warnings reduced to 0.
* **Effort Estimate**: M

---

## 6. Test Infrastructure Plan

Before commencing Batch 1 execution, the test infrastructure will be verified:

### 1. Unit & Integration Testing (Vitest + Testing Library)
- **Runner**: Vitest v3 (`npm run test`)
- **Environment**: `jsdom` with `@testing-library/react`
- **Mocks & Helpers**:
  - `__tests__/helpers/auth-mock.ts`: Helper generating valid/invalid HMAC-SHA256 test JWTs with custom `app_metadata` claims.
  - `__tests__/helpers/supabase-mock.ts`: Mocked Supabase SSR client for Server Action verification.

### 2. End-to-End Testing (Playwright)
- **Config**: `playwright.config.ts` running Chromium against `http://localhost:3000`
- **Critical Flow Specs (`tests/e2e/`)**:
  1. `auth-role-sync.spec.ts`: Owner signup -> role claim verification in JWT -> dashboard access without loop.
  2. `booking-authorization.spec.ts`: Renter booking intent -> owner accept/reject -> IDOR & self-booking negative security tests.
  3. `checkout-quote-deposit.spec.ts`: Quote price verification -> upfront deposit calculation -> Razorpay order creation.

---

## 7. Execution Protocol & Approval Gate

### Mandatory Step-by-Step Per Batch Protocol:
1. **Branch**: `git checkout -b fix/batch-N-<slug> from main`
2. **Test-First**: Write failing tests for the batch's fixes first. Confirm failure.
3. **Implement**: Smallest possible change to pass tests.
4. **Local Verification**:
   - `npx tsc --noEmit` (0 errors)
   - `npx eslint src/` (0 new warnings)
   - Vitest suite passing 100%
5. **Browser Verification**: Walk each fixed flow in browser, capturing evidence.
6. **Document & Commit**: Conventional commit per finding ID (e.g. `fix(SEC-01): ...`).
7. **Stop for User Approval**: Wait for user review before merging and beginning next batch.

---

## Batch 1 Task List (Ready for Approval)

Upon your approval, we will branch `fix/batch-1-auth-security` and execute the following sequenced tasks:

- [ ] **Task 1.1 (SEC-01)**: Write tests for unverified JWT rejection in Server Actions. Update `bookings.ts`, `availability.ts`, and `escrow.ts` to use `verifyAndParseToken()`.
- [ ] **Task 1.2 (SEC-02)**: Write tests for `createOrderAction` IDOR protection. Add `booking.renter_id === claims.sub` verification in `payments.ts`.
- [ ] **Task 1.3 (BKG-01)**: Write tests for booking ownership authorization. Add `booking.listing.owner_id === claims.sub` check to `acceptBookingAction` and `rejectBookingAction`.
- [ ] **Task 1.4 (RNT-02)**: Write tests for self-booking prevention. Add server-side check and disable "Book Now" CTA on `ListingDetailClient.tsx` for listing owners.
- [ ] **Task 1.5 (SEC-04 & SEC-05)**: Add ownership checks to `blockDatesAction` in `availability.ts` and admin RBAC checks in `reconciliation.ts`.
- [ ] **Task 1.6 (SEC-03)**: Replace `supabase.auth.getSession()` with `supabase.auth.getUser()` in `src/app/api/auth/switch-role/route.ts`.
- [ ] **Task 1.7 (OWN-01)**: Implement secure `app_metadata` role writing in `signUpAction` and `switch-role` via service-role admin key, force session token refresh, and set updated `gorentals_token` cookie.
- [ ] **Task 1.8 (OWN-02)**: Refactor `auth/callback/route.ts` to execute `syncGoogleUser` and admin `app_metadata` updates BEFORE token refresh and cookie setting.
- [ ] **Task 1.9**: Run full test suite, verify `tsc` & `eslint`, perform manual browser verification, and document findings.
