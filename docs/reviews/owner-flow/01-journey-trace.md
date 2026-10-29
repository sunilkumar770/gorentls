# 01 — Owner Flow End-to-End Journey Trace

**Document ID:** GO-RENTLS-OWNER-TRACE-2026  
**Auditor Role:** Staff-Level Full-Stack Architect, Security Engineer, QA & Compliance Lead  
**Scope:** Complete owner lifecycle from sign-up to published marketplace listing and payout execution  

---

## High-Level Journey Map

```mermaid
flowchart TD
    S1["1. Entry & Auth<br>(/signup, /login)"] --> S2["2. Session & Route Guard<br>(middleware.ts)"]
    S2 --> S3["3. Owner Dashboard Shell<br>(/dashboard)"]
    S3 --> S4["4. Onboarding Initiation<br>(StoreOnboarding vs Legacy KYC)"]
    S4 --> S5["5. Step 1: Store & Entity Identity<br>(PAN, Name, Address)"]
    S5 --> S6["6. Step 2: Tax Status & GSTIN<br>(Registered vs Unregistered)"]
    S6 --> S7["7. Step 3: Payout Setup<br>(Bank Account / UPI)"]
    S7 --> S8["8. Step 4: Consents & Submit<br>(D1-D8 Consents, API Dispatch)"]
    S8 --> S9["9. Admin Compliance Review<br>(/admin verification actions)"]
    S9 --> S10["10. Status Cascade & Profile Sync<br>(trg_sync_listing_kyc_eligible)"]
    S10 --> S11["11. Create Equipment Listing<br>(/create-listing)"]
    S11 --> S12["12. Listing Activation Gate<br>(publish/route.ts & gates.ts)"]
    S12 --> S13["13. Marketplace Public Search<br>(RLS 4-Gate Filter)"]
    S13 --> S14["14. Booking Request Receipt<br>(Owner Operations Console)"]
    S14 --> S15["15. Accept Booking & Calendar Lock<br>(transition_booking_status RPC)"]
    S15 --> S16["16. Gear Handover & Escrow Lock<br>(IN_USE / FULL_HELD)"]
    S16 --> S17["17. Return & Deposit Release<br>(COMPLETED status)"]
    S17 --> S18["18. Invoicing & Tax View<br>(PDF Generation & Metrics)"]
    S18 --> S19["19. Payout Settlement<br>(RazorpayX Fund Account)"]
```

---

## Detailed Step-by-Step Trace

### Step 1: Registration & Role Selection

- **UI Component:** [`src/app/(auth)/signup/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(auth)/signup/page.tsx)
- **Client State:**
  - `userType`: `'RENTER' | 'OWNER'` (toggle button in UI)
  - `fullName`, `email`, `password`, `turnstileToken`
- **API / Server Action:** `supabase.auth.signUp()` with metadata:
  ```json
  {
    "full_name": "Ravi Kumar",
    "user_type": "OWNER",
    "role": "OWNER"
  }
  ```
- **Validation:**
  - Password strength: min 8 characters, mixed case, numbers.
  - Cloudflare Turnstile CAPTCHA verification (`TURNSTILE_SECRET_KEY`).
- **Business Logic:** Supabase Auth registers the user in `auth.users` and attaches `raw_user_meta_data`.
- **Database Writes:**
  - `auth.users`: creates row with email and encrypted password hash.
  - Trigger `on_auth_user_created` fires (migration `20260520115033_google_oauth_user_handler.sql`).
  - `public.users`: Inserts `(id, email, full_name, user_type='OWNER', is_active=true)`.
  - `public.user_profiles`: Inserts `(user_id, kyc_status='PENDING')`.
  - `public.user_settings`: Inserts `(user_id, auto_approve_bookings=false)`.
- **Side Effects:** Supabase dispatches confirmation email if email verification is enabled.
- **Response:** `{ user, session }` returned from Supabase Auth.
- **UI Update:** Redirects to `/dashboard` or shows confirmation alert.
- **Identified Defect / Gap:** None at this step. Role assignment correctly persists to `public.users.user_type`.

---

### Step 2: Session Handling & Route Protection

- **UI Component / Proxy:** [`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts#L8-L400)
- **Client State:** Browser sends HTTP request containing cookies (`gorentals_token`, Supabase auth cookies).
- **Edge Logic:**
  1. Checks if path is static asset or starts with `/api` -> **Early exit line 150-159.**
  2. For protected paths (`/dashboard`, `/owner/*`, `/create-listing`):
     - Parses `gorentals_token` via `verifyAndParseToken(token)` using `jose`.
     - If missing/invalid, falls back to `supabase.auth.getUser()`.
     - Synchronizes `gorentals_token` cookie.
     - Strips incoming headers `x-user-id`, `x-user-role` (anti-spoofing).
  3. Role-Based Routing (Strict Owner Isolation lines 312-338):
     - If user is `OWNER` and attempts to navigate to `/renter`, `/my-rentals`, or `/dashboard?mode=renter`, redirects to `/dashboard/bookings?blocked=renter_disabled`.
- **Side Effects:** Injects downstream headers `x-user-id` and `x-user-role`.
- **Identified Defect / Gap:**
  - **SEC-01 (API Skip):** `middleware.ts` line 152 early-exits for all `/api/*` routes. Downstream API routes cannot rely on middleware auth and must each implement explicit authentication. Several route handlers fail to do this uniformly.

---

### Step 3: Owner Dashboard Shell & State Resolution

- **UI Component:** [`src/app/(dashboard)/dashboard/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/page.tsx#L354-L560)
- **Server Execution (RSC):**
  1. Reads `gorentals_token` from cookies.
  2. Fetches user details from `public.users` via `getCurrentUserFull()`.
  3. Resolves workspace state via `resolveAccountType()` and `getOwnerWorkspaceState()`:
     - `user_type === 'OWNER'` -> enters Owner Command Center branch.
  4. Calls `getOwnerKycState(user.id)` ([`src/lib/kyc/getOwnerKycState.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/kyc/getOwnerKycState.ts#L30-L100)):
     - Queries `owner_kyc_applications` for `status`, `submitted_at`, `admin_notes`.
     - Queries `payout_methods` for `is_primary=true`.
     - Returns state: `'not_started' | 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'rejected'`.
- **Rendered Widgets:**
  - [`DashboardRealtimeRefresher`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/dashboard/DashboardRealtimeRefresher.tsx) (listens to Supabase Realtime channel `realtime:owner_dashboard_*`).
  - [`KycStatusBanner`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/dashboard/KycStatusBanner.tsx) (prominent banner with action button).
  - [`NextBestActionCard`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/dashboard/NextBestActionCard.tsx) (smart guide suggesting next onboarding step).
  - [`StoreActivationChecklist`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/dashboard/StoreActivationChecklist.tsx) (rendered if `state !== 'approved'`).
  - [`OwnerDashboardContent`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx).
- **Identified Defect / Gap:**
  - **UX-01 (Mismatched CTA Routing):** When `KycStatusBanner` or `StoreActivationChecklist` links to KYC, clicking "Complete KYC" points to `/dashboard/kyc` (the legacy 3-step wizard). But public `/owner-verification` documentation and marketing describe the modern Store Onboarding wizard mounted at `/owner/verification`.

---

### Step 4: The Onboarding Wizard Divergence (Architecture Split-Brain)

The repository contains **two completely parallel onboarding wizards** pointing to different APIs and tables:

| Flow Attribute | **Flow A: Store Onboarding Wizard** | **Flow B: Legacy Owner KYC Wizard** |
| :--- | :--- | :--- |
| **Mounted Route** | `/owner/verification` | `/dashboard/kyc` (and `/owner/kyc`) |
| **Primary Component** | [`StoreOnboardingWizard.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx) | [`OwnerKYCPage.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx) |
| **Draft API** | `/api/owner/onboarding/draft` | `/api/owner/kyc/draft` |
| **Draft DB Table** | `public.owner_onboarding_drafts` | `public.kyc_drafts` |
| **Submit API** | `/api/owner/onboarding/submit` | `/api/owner/kyc/submit` |
| **Tax Profile Table** | `public.store_onboarding_profiles` | `public.owner_tax_profile` (singular) |
| **Document Uploads** | None (Metadata and numbers only) | Aadhaar Card Front photo upload |
| **Payout Target** | Masked bank account in profile | `public.payout_methods` (UPI ID) |
| **Consent Logging** | `public.owner_consent_logs` | `public.kyc_declarations` (U1, R1, P1) |

---

### Step 5: Onboarding Execution — Flow A (Store Onboarding Wizard)

#### Step 5.1: Store Details & Physical Verification
- **Fields:** `storeName`, `legalEntityName`, `entityType` (`INDIVIDUAL`, `HUF`, `PARTNERSHIP`, `LLP`, `COMPANY`), `city`, `pincode`, `stateCode`.
- **Validation:** [`src/lib/storeOnboardingValidator.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/storeOnboardingValidator.ts#L45-L80):
  - Store Name & Legal Entity Name: min 3 characters.
  - Pincode: 6 digits (`^[1-9][0-9]{5}$`).
  - State Code: exactly 2 digits (e.g. `'36'` for Telangana).

#### Step 5.2: Tax Status & Cross-Validation
- **Fields:** `taxStatus` (`GST_UNREGISTERED_DECLARED`, `GST_REGULAR_ACTIVE`, `GST_COMPOSITION_ACTIVE`), `panNumber`, `gstin`.
- **Validation Rules:**
  - PAN: 10 chars (`^[A-Z]{5}[0-9]{4}[A-Z]{1}$`).
  - Entity-to-PAN 4th character check:
    - `INDIVIDUAL` -> 4th character must be `'P'`.
    - `COMPANY` -> 4th character must be `'C'`.
    - `LLP` / `PARTNERSHIP` -> 4th character must be `'F'`.
  - GSTIN cross-check (if registered):
    - Characters 1–2 must match `stateCode`.
    - Characters 3–12 must match `panNumber`.
- **Defect / Gap:** Plaintext PAN is sent in HTTP payload and stored without encryption in `store_onboarding_profiles`.

#### Step 5.3: Settlement & Commercial Permits
- **Fields:** `bankAccountHolderName`, `bankAccountNumberMasked`, `bankIfscCode`, `rentACabOrMotorcycleLicenceNumber`, `rentACabOrMotorcycleLicenceExpiryIso`.
- **Validation Rules:**
  - Bank Account Holder Name must match `legalEntityName` (or individual's name).
  - IFSC code: 11 characters (`^[A-Z]{4}0[A-Z0-9]{6}$`).
  - If `inventoryCategory` includes `COMMERCIAL_VEHICLES`, operator licence number and future expiry date are required.

#### Step 5.4: Statutory Consents & Submission
- **Fields:** D1–D8 unbundled checkboxes, `consentVersion: 'v1.0-2026-10-22'`.
- **API Call:** `POST /api/owner/onboarding/submit` ([`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L40-L175)).
- **Database Writes:**
  1. `store_onboarding_profiles`:
     - Upserts `owner_user_id`, `store_slug`, `store_display_name`, `legal_entity_name`, `entity_type`, `tax_status`, `pan_number` (plaintext!), `gstin`, `state_code`, `city`, `pincode`, `onboarding_status='KYC_SUBMITTED'`, `payment_status='PAYMENT_DISABLED'`.
  2. `owner_accounts`:
     - Updates `onboarding_status='SUBMITTED'`, `legal_name`.
  3. `owner_kyc_applications`:
     - Upserts `status='submitted'`, `submitted_at=NOW()`.
  4. `owner_consent_logs`:
     - **CRITICAL FAILURE:** The route attempts to insert `{ consent_type, consented, consent_hash, ip_address_hash, user_agent_hash, consented_at }`.
     - Migration `20261022140000_store_onboarding_real_data_readiness.sql:109-126` defines columns: `d1_business_identity`, `d2_gst_unregistered`, `consent_sha256_hash`, `ip_address`, `user_agent`, `created_at`.
     - The insert **fails with a Postgres schema mismatch error** on every single submission!
     - The error is silently swallowed in a `try/catch` block (`console.warn('[submit:consent_logs] Warning recording consent log:', entry.type, cErr)`).
     - **Result:** No statutory consent audit record is ever written to `owner_consent_logs`!

---

### Step 6: Admin Review Queue & Approval

- **UI Component:** `src/app/(dashboard)/admin/compliance/page.tsx`
- **Server Action Invoked:** `verifyUserKYCAction(userId)` ([`src/app/actions/admin.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/admin.ts#L39-L94)):
  1. Asserts caller is an authenticated admin in `public.users` (`user_type IN ('ADMIN', 'SUPER_ADMIN')`).
  2. Updates `owner_kyc_applications`: `status = 'APPROVED'`.
  3. Updates `user_profiles`: `kyc_status = 'APPROVED'`.
  4. Updates `users`: `user_type = 'OWNER'`.
  5. Inserts a row in `notifications`.
- **Database Triggers Fired:**
  - `trg_sync_listing_kyc_eligible` (migration `20260719000000_listing_kyc_visibility_guard.sql`):
    - Triggered by `UPDATE ON user_profiles`.
    - Executes `sync_listing_kyc_eligible()`:
      ```sql
      UPDATE public.listings
      SET owner_kyc_eligible = (NEW.kyc_status = 'APPROVED')
      WHERE owner_id = NEW.user_id;
      ```
- **CRITICAL ARCHITECTURAL DESYNC:**
  - `verifyUserKYCAction` updates `owner_kyc_applications` and `user_profiles`.
  - It **DOES NOT** update `owner_accounts.onboarding_status` to `'APPROVED'`.
  - It **DOES NOT** create or update a record in `owner_compliance_decisions`.
  - It **DOES NOT** update `owner_tax_profiles.is_verified`.
  - It **DOES NOT** update `store_onboarding_profiles.onboarding_status`.
  - As a result, the owner's account remains unapproved in the Phase 1 compliance engine!

---

### Step 7: Creating an Equipment Listing

- **UI Component:** [`src/app/(protected)/create-listing/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/create-listing/page.tsx)
- **Client State:**
  - `title`, `description`, `category` (locked to `'cameras' | 'events'`)
  - `pricePerDay`, `securityDeposit`, `images` (1–5 photos)
  - `is_address_verified`, `formatted_address`, `place_id`, `latitude`, `longitude`
- **API Call:** `POST /api/owner/listings` ([`src/app/api/owner/listings/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/route.ts#L142-L318))
- **Validation Rules:**
  - Category Gate (line 164): **Only `'cameras'` and `'events'` are allowed.** Any vehicle category (`'cars'`, `'bikes'`) is rejected with HTTP 400.
  - Title: 3–120 characters.
  - Description: min 20 characters.
  - Price: ₹1 to ₹1,00,00,000.
  - Security deposit: Cameras require `securityDeposit > 0`.
  - Images: 1–5 images.
- **Activation Gate Handling (lines 227–248):**
  - If owner checked "Publish Now", route calls `evaluateListingActivationGate(owner.id, stateCode)`.
  - If gate returns `allowed: true`: listing created with `status = 'active'`, `is_published = true`, `is_bookable = true`.
  - If gate returns `allowed: false`: listing falls back to `status = 'draft'`, `is_published = false`, `is_bookable = false`.
- **Database Writes:**
  - Inserts into `public.listings`:
    `owner_id`, `title`, `description`, `category`, `price_per_day`, `security_deposit`, `images`, `status`, `is_published`, `is_bookable`, `owner_kyc_eligible`.
- **Database Trigger:**
  - `trg_guard_listing_kyc_publication` (migration `20260719000000_listing_kyc_visibility_guard.sql`):
    - If `NEW.is_published = true` and `NEW.owner_kyc_eligible = false`: forces `NEW.is_published := false`.

---

### Step 8: Publishing an Existing Draft Listing

- **UI Component:** [`src/app/(dashboard)/owner/listings/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/listings/page.tsx#L232-L243)
- **API Call:** `PATCH /api/owner/listings/[id]/publish` ([`src/app/api/owner/listings/[id]/publish/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/[id]/publish/route.ts))
- **Server Execution:**
  1. Authenticates owner via `requireOwner(req)`.
  2. Fetches listing, verifies `listing.owner_id === owner.id`.
  3. Checks category: if `['cars', 'car', 'bikes', 'bike']` -> HTTP 403 (vehicle moratorium).
  4. Calls `evaluateListingActivationGate(owner.id, stateCode)` ([`src/lib/compliance/gates.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts#L59-L260)):
     - **Gate 1 (Master Flag):** If `OWNER_COMPLIANCE_ONBOARDING === false`, returns `{ allowed: true }` immediately (Fail-Open!).
     - **Gate 2 (If Flag Enabled):**
       - Queries `owner_accounts`: requires `onboarding_status === 'APPROVED'`.
       - Queries `owner_compliance_decisions`: requires active decision with `decision === 'APPROVED'`.
       - Queries `owner_tax_profiles`: requires `is_verified === true`.
       - If registered under GST: requires `owner_gst_registrations.verification_status === 'VERIFIED'`.
  5. Updates `public.listings`:
     `is_published = true`, `status = 'active'`, `is_bookable = true`, `archived_at = null`.
- **CRITICAL GATE PARADOX:**
  - If `OWNER_COMPLIANCE_ONBOARDING` is `false` (default in production):
    Any owner can publish a listing without ever completing KYC or compliance, bypassing all gates!
  - If `OWNER_COMPLIANCE_ONBOARDING` is `true`:
    No owner who completed onboarding via either wizard can EVER publish, because the admin verification action never populates `owner_compliance_decisions` or `owner_tax_profiles`!

---

### Step 9: Marketplace Discovery & Public Search

- **UI Component:** `src/app/search/page.tsx` & `src/app/(public)/listings/[id]/page.tsx`
- **Database Query:** Client queries Supabase `from('listings').select('*')`.
- **Database RLS Policy:**
  Migration `20261020000000_database_hardening_and_perf_optimization.sql:130-136`:
  ```sql
  CREATE POLICY "Anyone can view published listings" ON public.listings
    FOR SELECT TO public
    USING (
      (is_published = true AND owner_kyc_eligible = true AND status = 'active' AND is_bookable = true)
      OR ((SELECT auth.uid()) = owner_id)
      OR is_admin((SELECT auth.uid()))
    );
  ```
- **Discovery Criteria:** For any renter to see the listing on the marketplace, all 4 flags must be satisfied:
  1. `is_published = true`
  2. `owner_kyc_eligible = true` (enforced by DB trigger from `user_profiles.kyc_status = 'APPROVED'`)
  3. `status = 'active'`
  4. `is_bookable = true`

---

### Step 10: Booking Request & Operations on Owner Console

- **UI Component:** [`src/app/(dashboard)/dashboard/bookings/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/bookings/page.tsx)
- **Data Query:** `useOwnerBookings()` fetches bookings where `listing.owner_id = user.id`.
- **Incoming Request:** Displays card in "Pending" tab with total amount, advance amount, dates, renter name.
- **Owner Action: Accept Booking:**
  - User clicks "Approve Request".
  - Calls `acceptBookingAction(bookingId)` ([`src/app/actions/bookings.ts:193`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/bookings.ts#L193-L328)).
  - Runs conflict guards:
    - Queries overlapping bookings in `['CONFIRMED', 'IN_USE', 'IN_PROGRESS']`.
    - Queries overlapping entries in `blocked_dates`.
  - Calls PostgreSQL stored procedure:
    `supabase.rpc('transition_booking_status', { p_booking_id: bookingId, p_new_status: 'CONFIRMED' })`.
  - Database side effects:
    - Locks booking row with `FOR UPDATE`.
    - Sets `booking_status = 'CONFIRMED'`, `status = 'CONFIRMED'`.
    - Inserts reserved dates into `public.blocked_dates` (`reason = 'BOOKING'`).
    - Creates renter notification: "GoRentls: Booking Request Approved".
  - Revalidates paths: `/dashboard/bookings`, `/dashboard`, `/owner/bookings`.
  - UI toast: "Booking request approved. Dates are reserved!"

---

### Step 11: Handover & Escrow Lock

- **UI Component:** `src/app/(dashboard)/dashboard/bookings/page.tsx` ("Upcoming" tab)
- **Owner Action: Handover Item:**
  - Owner meets renter, verifies identity, clicks "Confirm Handover".
  - Calls `handoverBookingAction(bookingId)` ([`src/app/actions/bookings.ts:641`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/bookings.ts#L641-L720)).
  - Checks remaining amount: if `remaining_amount > 0` and uncollected, warns/prompts.
  - Calls stored procedure `transition_booking_status(bookingId, 'IN_USE')`.
  - Updates `public.bookings`:
    - `booking_status = 'IN_USE'`, `status = 'IN_USE'`, `handover_at = NOW()`.
    - `escrow_status = 'FULL_HELD'`.

---

### Step 12: Return, Damage Inspection & Completion

- **UI Component:** `src/app/(dashboard)/dashboard/bookings/page.tsx` ("Active" tab)
- **Owner Action: Confirm Return & Complete:**
  - Owner inspects gear, checks for damage.
  - If damage detected: clicks "Report Damage" -> creates row in `public.damage_reports`.
  - If clear: clicks "Complete Rental".
  - Calls `completeBookingAction(bookingId)` ([`src/app/actions/bookings.ts:526`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/bookings.ts#L526-L595)).
  - Calls stored procedure `transition_booking_status(bookingId, 'COMPLETED')`.
  - Updates `public.bookings`:
    - `booking_status = 'COMPLETED'`, `status = 'COMPLETED'`.
    - `returned_at = NOW()`.
  - Side effects:
    - Unblocks calendar in `blocked_dates`.
    - Queues invoice job in `public.invoice_generation_jobs`.
    - Updates owner trust score via trigger `trg_recompute_trust_scores`.

---

### Step 13: Financial Analytics & Invoicing

- **UI Component:** [`src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx)
- **API Call:** `GET /api/owner/metrics` ([`src/app/api/owner/metrics/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/metrics/route.ts))
- **Computation:**
  - Calls `getOwnerAnalytics(ownerId)` ([`src/app/actions/analytics.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/analytics.ts#L167-L360)).
  - Queries `bookings` for owner's listing IDs.
  - **CRITICAL FINANCIAL METRIC BUG:**
    - Lines 321–323: `isRevenueState` includes `'PENDING'` and `'PENDING_PAYMENT'`.
    - Unpaid pending booking requests are added to `todayBuckets.earnings`, `last7dBuckets.earnings`, and `last30dBuckets.earnings`!
    - Meanwhile, `allTime.totalRevenue` (lines 306–314) only counts `COMPLETED` and `CONFIRMED`.
    - The charts show fictitious revenue before payments are captured!
- **Invoicing Generation:**
  - Web client downloads invoice via `GET /api/invoices/[id]/pdf` -> succeeds via `@react-pdf/renderer`.
  - Background cron `/api/jobs/generate-invoices` calls `generateAndUploadInvoice()` in `invoicing.ts` -> **crashes on non-existent `users.gstin` column**.

---

### Step 14: Bank Settlement & Payouts View

- **UI Component:** [`src/app/(dashboard)/owner/payouts/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx)
- **CRITICAL BROKEN PAGE DEFECTS:**
  1. Line 46: Queries `owner_payout_accounts.user_id` -> Column does not exist (column is `owner_id`).
  2. Lines 55 & 61: Queries `bookings.owner_id` -> Column does not exist on `bookings`.
  3. Displays ₹0 for Ledger Balance and Escrow Balance due to silent query failures.
  4. Clicking "Link Bank Account" calls `POST /api/owner/setup-fund-account` sending `{ userId: user.id }`.
  5. The API route requires `{ bank_account_number, ifsc_code, account_holder_name }` and rejects with HTTP 400.
  6. If bank account is submitted directly to `/api/owner/setup-fund-account`, it stores the full plaintext account number in `owner_payout_accounts.account_number` without encryption!
