# GoRentls Owner Flow Forensic Review — Backend API, DAL & Data Integrity Architecture

**Document ID**: `REV-OWN-04-BACKEND-API`  
**Reviewer**: Staff Backend Engineer  
**Date**: 2026-10-22  
**Status**: Completed  
**Classification**: Engineering Confidential  
**Target Repository**: `gorentals-frontend` & PostgreSQL Database Engine  

---

## 1. Executive Summary & Architecture Overview

An exhaustive, execution-grounded forensic audit was conducted across all backend route handlers, Server Actions, Data Access Layer (DAL) patterns, Supabase service-role client invocations, database transaction boundaries, and third-party verification provider integrations powering the GoRentls Owner Onboarding, KYC, Listings, Availability, and Dashboard management workflows.

### 1.1 Key Diagnostic Findings

1. **Header-Spoofing Authentication Bypass (CRITICAL)**:
   [`src/lib/compliance/server-auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/server-auth.ts) and [`src/lib/requireOwner.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/requireOwner.ts) accept incoming `x-user-id` and `x-user-role` HTTP request headers as authoritative fallbacks when no token or an invalid token is provided. Concurrently, [`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts) intentionally early-exits for all `/api/*` routes (`if (pathname.startsWith('/api')) return response;`), and `/api/owner/*` is entirely excluded from `config.matcher`. As a consequence, unauthenticated external attackers can forge `x-user-id: <victim-owner-uuid>` to read, modify, and delete drafts, listings, and compliance documents belonging to any registered owner.
2. **Plaintext Bank Account Number Persistence (CRITICAL)**:
   In [`src/app/api/owner/setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts) (line 143), raw, unencrypted bank account numbers (`account_number: cleanAccount`) are persisted directly into `public.owner_payout_accounts` in plaintext. This directly violates Master Directive 5 (zero plaintext financial account storage) and DPDP Act 2023 Rule 6 data protection requirements.
3. **Mock Auto-Approval in Production Bank Verification (CRITICAL)**:
   [`src/lib/compliance/providers/bank.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/bank.ts) (`ExternalBankVerificationProvider`, line 160) does not invoke the Razorpay Fund Account or Setu Penny Drop API. When production keys (`RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`) are present, it unconditionally returns `status: 'SUCCESS'` and `verificationStatus: 'VERIFIED'`, auto-approving arbitrary bank accounts without performing any banking verification.
4. **Multi-Table Non-Atomic Cascades with Error Swallowing (HIGH)**:
   [`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts) attempts sequential writes across 9 separate database tables (`owner_tax_profiles`, `owner_gst_registrations`, `owner_supply_states`, `owner_bank_accounts`, `owner_turnover_declarations`, `owner_consents`, `owner_compliance_decisions`, `owner_accounts`, `owner_verification_events`). These queries are not enclosed in a database transaction block (`BEGIN ... COMMIT`) or atomic PostgreSQL RPC function. Errors in secondary tables are swallowed in `try { ... } catch (err) { console.warn(...) }`, returning `HTTP 200 { success: true }` while leaving the database in a partially committed, corrupt state.
5. **Dual Divergent Onboarding Architectures (HIGH)**:
   The codebase maintains two competing, conflicting onboarding pipelines: the modern compliance engine (`/api/owner/onboarding/*`, writing to `owner_accounts`, `store_onboarding_profiles`, `owner_tax_profiles`, `owner_consent_logs`) and the legacy UPI-first wizard (`/api/owner/kyc/*`, writing to `owner_tax_profile` [singular], `payout_methods`, `owner_kyc_applications`, `kyc_declarations`). The two flows write to divergent schemas with different status enums (`submitted` vs `SUBMITTED` vs `KYC_SUBMITTED`).
6. **Master Feature Flag Fail-Open Vulnerability (HIGH)**:
   In [`src/lib/compliance/featureFlags.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/featureFlags.ts), `OWNER_COMPLIANCE_ONBOARDING` defaults to `false`. In [`src/lib/compliance/gates.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts), `evaluateListingActivationGate` and `evaluateCheckoutGate` immediately return `{ allowed: true }` when this flag is false, disabling all statutory compliance, GSTIN, and KYC gates in default environments.
7. **Service-Role Elevation as RLS Fallback Anti-Pattern (MEDIUM)**:
   Multiple Server Actions and route handlers (e.g., [`settings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/settings.ts) line 40, [`availability.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/availability.ts) line 89, [`auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/auth.ts) line 42) elevate to `getSupabaseAdminClient()` (bypassing Row-Level Security) whenever a user-scoped client query fails.
8. **Absence of Server-Only Data Access Layer (DAL) (MEDIUM)**:
   There is no dedicated, unified server-only DAL layer (`src/lib/dal/` does not exist). Database operations are fragmented across route handlers, server actions, client-side services (`src/services/listings.ts`), and helper modules, leading to inconsistent tenancy enforcement and duplicate authorization logic.

---

## 2. Comprehensive Endpoint & Server Action Catalogue

The following exhaustive catalogue covers all 51 route handlers and Server Actions touching owner operations, listing management, compliance verification, and payouts.

| # | Method / Type | Endpoint / Action Identifier | Audience | Authentication Mechanism | Object-Level Authorization (IDOR Check) | Input Schema Validation | HTTP Status Codes | Idempotency Handling | Transaction Boundaries | Concurrency & Race Conditions | Rate Limiting | Response DTO Projection |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `GET` | `/api/owner/onboarding/draft` | Authenticated Owner | Session JWT / `x-user-id` fallback | Scoped by `context.ownerId` (`auth.uid()`) | None (query params ignored) | 200, 401, 500 | Idempotent read | Single query | None | Distributed IP + user-scoped | Sanitized draft DTO; plaintext bank omitted |
| 2 | `POST` | `/api/owner/onboarding/draft` | Authenticated Owner | Session JWT / `x-user-id` fallback | Scoped by `context.ownerId` | `OnboardingDraftPayloadSchema` (Zod) | 200, 400, 401, 409, 500 | Revision check (`draftRevision`) | Single table insert/update | Optimistic Concurrency Control (OCC) | Distributed IP + user-scoped | Returns revision, currentStep, sanitized payload |
| 3 | `PATCH` | `/api/owner/onboarding/draft` | Authenticated Owner | Session JWT / `x-user-id` fallback | Scoped by `context.ownerId` | `OnboardingDraftPayloadSchema` (Zod) | 200, 400, 401, 409, 500 | Revision check (`draftRevision`) | Single table read + update | Optimistic Concurrency Control (OCC) | Distributed IP + user-scoped | Returns revision, currentStep, sanitized payload |
| 4 | `POST` | `/api/owner/onboarding/submit` | Authenticated Owner | Session JWT / `x-user-id` fallback | Scoped by `context.ownerId` | `SubmitOnboardingPayloadSchema` or `validateStoreOnboardingSubmission` | 200, 400, 401, 409, 500 | `owner_submission_idempotency` table | **NON-ATOMIC**: Sequential writes to 9 tables with error swallowing | Read-insert race guarded by idempotency key | Distributed IP + user-scoped | Safe client response; internal tags stripped |
| 5 | `GET` | `/api/owner/onboarding/status` | Authenticated Owner | Session JWT / `x-user-id` fallback | Scoped by `context.ownerId` | None | 200, 401, 500 | Idempotent read | Multi-table read (views, drafts, docs) | None | Distributed IP + user-scoped | Safe summary DTO; PAN/Bank masked |
| 6 | `POST` | `/api/owner/onboarding/verify-gstin` | Authenticated Owner | Session JWT / `x-user-id` fallback | Scoped by `context.ownerId` | `VerifyGstinPayloadSchema` (Zod) | 200, 400, 401, 500 | None | Single table audit append | Sequential | Distributed IP + user-scoped | Sanitized status; PII raw snapshot logged |
| 7 | `POST` | `/api/owner/onboarding/verify-bank` | Authenticated Owner | Session JWT / `x-user-id` fallback | Scoped by `context.ownerId` | `VerifyBankPayloadSchema` (Zod) | 200, 400, 401, 500 | Hash deduplication | Multi-table (audit log + bank accounts) | Race on `is_default` partial index | Distributed IP + user-scoped | Sanitized DTO: `accountNumberLast4`, bankName |
| 8 | `POST` | `/api/owner/onboarding/documents/sign-upload` | Authenticated Owner | Session JWT / `x-user-id` fallback | Path enforced: `{owner_id}/{doc_id}.{ext}` | `SignDocumentUploadPayloadSchema` (Zod) | 200, 400, 401, 500 | UUID v4 documentId | Storage signed URL + `owner_documents` | None | Distributed IP + user-scoped | Signed URL with 300s TTL |
| 9 | `GET` | `/api/owner/kyc/draft` | Authenticated User | Session Cookie (`getCurrentUser`) | Scoped by `user.id` | None | 200, 401, 500 | Idempotent read | Single query (`kyc_drafts`) | None | None | Returns `currentStep`, raw `stepData` |
| 10 | `POST` | `/api/owner/kyc/draft` | Authenticated User | Session Cookie (`getCurrentUser`) | Scoped by `user.id` | None (manual extraction from JSON) | 200, 401, 500, 503 | None | Single upsert (`kyc_drafts`) | Last-write-wins | None | Returns raw upserted row |
| 11 | `POST` | `/api/owner/kyc/submit` | Authenticated User | Session Cookie (`getCurrentUser`) | Scoped by `user.id` | `validateFullKycSubmission` (manual validator) | 200, 400, 401, 500 | None | **NON-ATOMIC**: 6 separate upserts/inserts | None | None | Application ID + status |
| 12 | `GET` | `/api/owner/kyc/turnover` | Authenticated User | Session Cookie (`getCurrentUser`) | Scoped by `user.id` | None | 200, 401, 500 | Idempotent read | 2 sequential queries | None | None | Turnover sum, threshold %, warning flags |
| 13 | `GET` | `/api/owner/listings` | Authenticated Owner | Bearer token / cookie / `x-user-id` | Scoped by `owner.id` | None | 200, 401, 500 | Idempotent read | RPC `get_owner_inventory` or fallback queries | None | None | Enriched listings array with bookings |
| 14 | `POST` | `/api/owner/listings` | Authenticated Owner | Bearer token / cookie / `x-user-id` | Scoped by `owner.id` | Manual length & type validation | 201, 400, 401, 500 | None | Single table insert | None | None | Raw `select('*')` full record |
| 15 | `DELETE` | `/api/owner/listings/[id]` | Authenticated Owner / Admin | Bearer token / cookie / `x-user-id` | `listing.owner_id === owner.id` or Admin | Route parameter UUID validation | 200, 400, 401, 403, 404, 409, 500 | None | Atomic RPC `delete_owner_listing` or fallback | `FOR UPDATE` lock inside RPC; check-then-act fallback | None | `{ success: true }` |
| 16 | `PATCH` | `/api/owner/listings/[id]/publish` | Authenticated Owner | Bearer token / cookie / `x-user-id` | `listing.owner_id === owner.id` | Route parameter UUID validation | 200, 400, 401, 403, 404, 500 | None | Single update + Gate check | Select-then-update race condition | None | Full updated listing record |
| 17 | `PATCH` | `/api/owner/listings/[id]/archive` | Authenticated Owner / Admin | Bearer token / cookie / `x-user-id` | `listing.owner_id === owner.id` or Admin | Route parameter UUID validation | 200, 400, 401, 403, 404, 500 | None | Atomic RPC `archive_owner_listing` or fallback | `FOR UPDATE` lock inside RPC | None | `{ success: true, status: 'archived' }` |
| 18 | `PATCH` | `/api/owner/listings/[id]/restore` | Authenticated Owner / Admin | Bearer token / cookie / `x-user-id` | `listing.owner_id === owner.id` or Admin | Route parameter UUID validation | 200, 400, 401, 403, 404, 500 | None | Atomic RPC `restore_owner_listing` or fallback | `FOR UPDATE` lock inside RPC | None | `{ success: true, status: 'active' }` |
| 19 | `GET` | `/api/owner/metrics` | Authenticated Owner | Session JWT in cookie | Scoped by `payload.sub` | None | 200, 401, 500 | Idempotent read | Multi-table read (listings, bookings, analytics) | None | None | Aggregated analytics & booking summary |
| 20 | `POST` | `/api/owner/setup-fund-account` | Authenticated Owner | Bearer token / cookie | Scoped by `payload.sub` | `validateBankAccountInput` | 200, 400, 401, 403, 500, 502 | `onConflict: 'owner_id'` | Multi-step: Razorpay API + `user_profiles` + `owner_payout_accounts` | None | None | `{ success: true, fund_account_id, contact_id }` |
| 21 | `GET` | `/api/admin/compliance/[ownerId]` | Authenticated Admin | Session JWT / cookie / `x-user-role` | Admin RBAC check | UUID validation on `ownerId` | 200, 400, 401, 403, 404, 500 | Idempotent read | Concurrent multi-table read (13 tables) | None | Distributed rate limit | Complete compliance facts; signed document URLs |
| 22 | `POST` | `/api/admin/compliance/[ownerId]/action` | Authenticated Admin | Session JWT / cookie / `x-user-role` | Admin RBAC check | `body.action`, mandatory `body.reason` | 200, 400, 401, 403, 404, 500 | None | **NON-ATOMIC**: Update previous decision, insert new decision, update owner, update KYC | Potential decision overlap race | Distributed rate limit | `{ success: true, action, decision, ... }` |
| 23 | `GET` | `/api/admin/compliance/queue` | Authenticated Admin | Session JWT / cookie / `x-user-role` | Admin RBAC check | Optional searchParams `status`, `limit` | 200, 401, 403, 500 | Idempotent read | Multi-table batch fetch | None | Distributed rate limit | Compliance review queue records |
| 24 | `POST` | `/api/admin/compliance/document-url` | Authenticated Admin | Session JWT / cookie / `x-user-role` | Admin RBAC check; optional `ownerId` match | UUID validation on `documentId` | 200, 400, 401, 403, 404, 500 | Idempotent generation | Storage signed URL generation | None | Distributed rate limit | Signed URL with 60-300s TTL |
| 25 | `POST` | `/api/admin/kyc-approve` | Authenticated Admin | Session Cookie (`getCurrentUser`) | Admin RBAC (`adminProfile.role === 'ADMIN'`) | JSON extraction `userId` | 200, 400, 403, 404, 500, 502 | None | **NON-ATOMIC**: Razorpay API + `user_profiles` + `payout_methods` | None | None | `{ success: true, contact_id, fund_account_id }` |
| 26 | `POST` | `/api/auth/switch-role` | Authenticated User | Bearer token / cookie | Scoped to authenticated caller | `['owner', 'renter']` enum | 200, 400, 401, 403, 500 | Idempotent if already in target role | Multi-step: `users` table + `auth.users` metadata + JWT re-signing | None | None | Re-signed JWT token + sanitized user profile |
| 27 | `GET` | `/api/health/kyc` | Public / Monitoring | None (Probe) | None | None | 200, 500 | Idempotent read | Single table metadata probe | None | None | Schema migration readiness boolean |
| 28 | Action | `getAvailabilityAction` | Authenticated Owner / Admin | Session Cookie (`getAuthToken`) | `listing.owner_id === claims.sub` or Admin | UUID check on `listingId` | Structured error objects | Idempotent read | User query with fallback to admin client | None | None | Blocked ranges array, next booking date |
| 29 | Action | `blockDatesAction` | Authenticated Owner / Admin | Session Cookie (`getAuthToken`) | `listing.owner_id === claims.sub` or Admin | Date parsing & validation; overlap checks | Structured error objects | None | Single insert into `blocked_dates` (admin fallback) | Exclusion constraint race (`23P01`) | None | Inserted blocked range object |
| 30 | Action | `unblockDatesAction` | Authenticated Owner / Admin | Session Cookie (`getAuthToken`) | `listing.owner_id === claims.sub` or Admin | UUID checks | Structured error objects | None | Single delete from `blocked_dates` (admin fallback) | None | None | `{ success: true, id }` |
| 31 | Action | `updateAutoApproveAction` | Authenticated Owner | Session Cookie (`getAuthToken`) | Scoped to `claims.sub` | Boolean coercion | Structured error objects | Idempotent upsert | Single upsert (`user_settings`) with admin fallback | None | None | `{ success: true, autoApprove }` |
| 32 | Action | `getOwnerAnalytics` | Authenticated Owner / Admin | Session Cookie (`getCurrentUser`) | `user.id === ownerId` or Admin | String `ownerId` | Throws Error on auth; returns defaults on empty | Idempotent read | Multi-table read (bookings, listings) | None | None | `OwnerAnalyticsData` structure |
| 33 | Action | `getCustomRangeAnalytics` | Authenticated Owner / Admin | Session Cookie (`getCurrentUser`) | `user.id === ownerId` or Admin | Date range validation (max 366 days) | Throws Error on auth; returns defaults on empty | Idempotent read | Single query join (`bookings` + `listings`) | None | None | Aggregated data points and metrics |
| 34 | Action | `acceptBookingAction` | Authenticated Owner / Admin | Session Cookie (`getAuthToken`) | `listing.owner_id === claims.sub` or Admin | UUID check | `BookingActionResult` | Stored procedure state check | RPC `transition_booking_status` + notification insert | Concurrent booking overlap checks before transition | None | RPC result |
| 35 | Action | `rejectBookingAction` | Authenticated Owner / Admin | Session Cookie (`getAuthToken`) | `listing.owner_id === claims.sub` or Admin | UUID check | `BookingActionResult` | Stored procedure state check | RPC `transition_booking_status` + notification insert | None | None | RPC result |
| 36 | Action | `ownerReturnBookingAction` | Authenticated Owner / Admin | Session Cookie (`getAuthToken`) | `listing.owner_id === claims.sub` or Admin | UUID check | `BookingActionResult` | Stored procedure state check | RPC `transition_booking_status` | None | None | RPC result |
| 37 | Action | `completeBookingAction` | Authenticated Owner / Admin | Session Cookie (`getAuthToken`) | `listing.owner_id === claims.sub` or Admin | UUID check | `BookingActionResult` | Stored procedure state check | RPC `transition_booking_status` | None | None | RPC result |
| 38 | Action | `getOwnerBookingsAction` | Authenticated Owner | Session Cookie (`getAuthToken`) | Scoped to listings owned by `claims.sub` | None | Returns `{ bookings: [] }` | Idempotent read | User client query with admin fallback | None | None | Sanitized bookings array with renter details |
| 39 | Action | `verifyUserKYCAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `userId` | `{ success: true }` or `{ error }` | None | Multi-table update (`owner_kyc_applications`, `user_profiles`, `users`) | None | None | `{ success: true }` |
| 40 | Action | `rejectUserKYCAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `userId`, non-empty `reason` | `{ success: true }` or `{ error }` | None | Multi-table update (`owner_kyc_applications`, `user_profiles`) | None | None | `{ success: true }` |
| 41 | Action | `approveKYCAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `userId` | `{ success: true }` or `{ error }` | None | **IN-PROCESS HTTP**: Fetches `/api/admin/kyc-approve` + updates `user_profiles`, `users` | None | None | `{ success: true }` |
| 42 | Action | `rejectKYCAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `userId`, non-empty `reason` | `{ success: true }` or `{ error }` | None | Multi-table update (`user_profiles`, `users`) | None | None | `{ success: true }` |
| 43 | Action | `verifyOwnerAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `ownerId` | `{ success: true }` or `{ error }` | None | Alias to `verifyUserKYCAction` | None | None | `{ success: true }` |
| 44 | Action | `approveListingAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `listingId` | `{ success: true }` or `{ error }` | None | Update `listings.is_published` + audit log | None | None | `{ success: true }` |
| 45 | Action | `rejectListingAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `listingId` | `{ success: true }` or `{ error }` | None | Update `listings.is_published = false` + audit log | None | None | `{ success: true }` |
| 46 | Action | `verifyOwnerPayoutAccountAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `accountId` | `{ success: true }` or `{ error }` | None | Multi-step update on `owner_payout_accounts` + audit log | None | None | `{ success: true }` |
| 47 | Action | `suspendOwnerPayoutAccountAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `accountId` | `{ success: true }` or `{ error }` | None | Multi-step update on `owner_payout_accounts` + audit log | None | None | `{ success: true }` |
| 48 | Action | `holdPayoutAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `payoutId` | `{ success: true }` or `{ error }` | None | Single update on `payouts` + audit log | None | None | `{ success: true }` |
| 49 | Action | `releasePayoutAction` | Authenticated Admin | Session Cookie (`assertAdmin`) | Admin RBAC check | String `payoutId` | `{ success: true }` or `{ error }` | None | Single update on `payouts` + audit log | None | None | `{ success: true }` |
| 50 | Action | `upgradeToOwnerAction` | Authenticated User | Session Cookie (`supabase.auth.getUser`) | Self-service upgrade | None | `{ success: true }` or `{ error }` | Idempotent if already owner | Multi-step: `users` update + `auth.users` metadata update + audit log | None | None | `{ success: true }` |
| 51 | Action | `inviteTeamMemberAction` | Authenticated Admin | Session Cookie (`getLightweightUser`) | Super Admin check for Super Admin roles | `InviteTeamMemberInput` | `{ success: true }` or `{ error }` | None | Multi-step: Supabase invite + metadata + audit log | None | None | `{ success: true }` |

---

## 3. Data Access Layer (DAL) & Server Action Authorization Forensic Audit

### 3.1 Architectural Absence of Server-Only Data Access Layer (DAL)
A formal Data Access Layer (DAL) enforces data-access boundaries by isolating database interactions into dedicated `server-only` modules that enforce authentication, tenancy checks, and field masking before querying the database.

In GoRentls:
- No dedicated DAL exists. Directory `src/lib/dal/` is absent.
- Route handlers (`src/app/api/owner/*`), Server Actions (`src/app/actions/*`), and client services (`src/services/listings.ts`) construct direct PostgREST query chains against Supabase tables.
- This fragmentation leads to divergent authorization semantics: some endpoints use `resolveAuthenticatedOwner(req)`, others use `requireOwner(req)`, others use `getCurrentUser()`, and others use client-side `supabase.auth.getUser()`.

### 3.2 The Header-Spoofing Vulnerability (`x-user-id` and `x-user-role`)
A severe authorization bypass was identified in the interaction between `middleware.ts`, `server-auth.ts`, and `requireOwner.ts`:

1. In [`src/lib/compliance/server-auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/server-auth.ts) (lines 114–121):
   ```typescript
   // 4. Safe test/proxy fallback: header injected by verified upstream gateway
   if (!userId) {
     const headerUserId = req.headers.get('x-user-id');
     if (headerUserId && /^[0-9a-fA-F-]{36}$/.test(headerUserId)) {
       userId = headerUserId;
       userEmail = req.headers.get('x-user-email') || undefined;
     }
   }
   ```
2. In [`src/lib/requireOwner.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/requireOwner.ts) (lines 53–60):
   ```typescript
   // 4. Fallback to header injected by verified middleware proxy
   const headerUserId = req.headers.get('x-user-id');
   if (headerUserId) {
     return {
       id: headerUserId,
       role: req.headers.get('x-user-role') || undefined,
     };
   }
   ```
3. In [`src/middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts) (lines 150–159 and 448–480):
   - `config.matcher` excludes `/api/owner/:path*` and `/api/admin/:path*`.
   - Line 152 explicitly early-exits for any API route: `if (pathname.startsWith('/api')) return response;`.
   - Line 137 (`request.headers.delete('x-user-id')`) is **never reached** for API requests.

**Impact**: An unauthenticated attacker sending an HTTP request directly to `/api/owner/onboarding/draft`, `/api/owner/onboarding/submit`, or `/api/owner/listings/[id]` with `x-user-id: <victim-owner-uuid>` completely bypasses token verification and operates with the full identity and authority of the victim owner.

### 3.3 Client-Side Mutation Bypass via `src/services/listings.ts`
In [`src/services/listings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/listings.ts) (lines 479–544), `createListing` executes client-side mutations directly using the browser Supabase client:
```typescript
export async function createListing(listing: ...): Promise<Listing> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  ...
  const { data, error } = await supabase.from('listings').insert(payload)...
}
```
Because this mutation communicates directly with PostgREST, it completely bypasses the backend API route (`/api/owner/listings`) and its activation gate check (`evaluateListingActivationGate`). In PostgreSQL migration `20261020000000_database_hardening_and_perf_optimization.sql`, the RLS policy on `listings` for `INSERT` is:
```sql
CREATE POLICY "Owners can insert their listings" ON public.listings
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = owner_id);
```
The `INSERT` policy lacks a condition requiring `owner_kyc_eligible = true` or `is_published = false`. Thus, any authenticated user can directly insert active, published listings via the client SDK, bypassing all compliance, GSTIN, and KYC gate checks.

---

## 4. Service-Role Client Auditing (`SUPABASE_SERVICE_ROLE_KEY`)

The Supabase service-role client bypasses all Row-Level Security (RLS) policies in PostgreSQL. Its invocation must be tightly controlled, strictly server-side, and preceded by independent caller authentication and tenancy authorization.

### 4.1 Service Role Invocation Inventory

| Source File | Function / Scope | Authentication Preceding Elevation | Tenancy Enforcement | Purpose & Rationale | Risk Assessment |
|---|---|---|---|---|---|
| [`src/lib/supabase-admin.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/supabase-admin.ts) | `getSupabaseAdminClient()` | Dependent on caller | Dependent on caller | Singleton factory for service-role client | Factory utility |
| [`src/lib/compliance/server-auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/server-auth.ts) | `resolveAuthenticatedOwner`, `resolveAuthenticatedAdmin` | Partially verified (vulnerable to `x-user-id` spoofing) | Scoped by resolved `userId` | Query/initialize `owner_accounts` and admin roles | High: Header spoofing allows tenant hijacking |
| [`src/app/api/owner/onboarding/draft/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/draft/route.ts) | `GET`, `POST`, `PATCH` | Yes (`resolveAuthenticatedOwner`) | Scoped by `context.ownerId` | Manage `owner_onboarding_drafts` | Medium: Protected if header spoofing resolved |
| [`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts) | `POST` | Yes (`resolveAuthenticatedOwner`) | Scoped by `context.ownerId` | Writes to 9 compliance tables | High: Non-atomic writes with error swallowing |
| [`src/app/api/owner/onboarding/verify-gstin/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-gstin/route.ts) | `POST` | Yes (`resolveAuthenticatedOwner`) | Scoped by `context.ownerId` | Append `owner_verification_results` | Low: Scoped audit log |
| [`src/app/api/owner/onboarding/verify-bank/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-bank/route.ts) | `POST` | Yes (`resolveAuthenticatedOwner`) | Scoped by `context.ownerId` | Write `owner_bank_accounts` | Medium: Race on `is_default` partial index |
| [`src/app/api/owner/onboarding/documents/sign-upload/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/documents/sign-upload/route.ts) | `POST` | Yes (`resolveAuthenticatedOwner`) | Scoped path: `{ownerId}/{docId}.ext` | Create signed upload URL & `owner_documents` | Low: Path regex enforced |
| [`src/app/api/owner/kyc/draft/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/draft/route.ts) | `GET`, `POST` | Yes (`getCurrentUser`) | Scoped by `user.id` | Manage `kyc_drafts` table | Medium: Unvalidated JSON stored via service-role |
| [`src/app/api/owner/kyc/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/submit/route.ts) | `POST` | Yes (`getCurrentUser`) | Scoped by `user.id` | Writes to 6 legacy KYC tables | High: Non-atomic writes with schema divergence |
| [`src/app/api/owner/kyc/turnover/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/turnover/route.ts) | `GET` | Yes (`getCurrentUser`) | Scoped by `user.id` | Read payouts & tax profile | Medium: Scoped to user_id, fails to aggregate PAN-wide |
| [`src/app/api/owner/listings/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/route.ts) | `GET`, `POST` | Vulnerable (`requireOwner`) | Scoped by `owner.id` | Direct query/insert on `listings` | High: `requireOwner` trusts unverified `x-user-id` |
| [`src/app/api/owner/listings/[id]/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/[id]/route.ts) | `DELETE` | Vulnerable (`requireOwner`) | `listing.owner_id === owner.id` | Soft-delete listing via service-role | High: `requireOwner` trusts unverified `x-user-id` |
| [`src/app/api/owner/listings/[id]/publish/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/[id]/publish/route.ts) | `PATCH` | Vulnerable (`requireOwner`) | `listing.owner_id === owner.id` | Publish listing via service-role | High: `requireOwner` trusts unverified `x-user-id` |
| [`src/app/api/owner/listings/[id]/archive/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/[id]/archive/route.ts) | `PATCH` | Vulnerable (`requireOwner`) | `listing.owner_id === owner.id` | Archive listing via service-role | High: `requireOwner` trusts unverified `x-user-id` |
| [`src/app/api/owner/listings/[id]/restore/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/[id]/restore/route.ts) | `PATCH` | Vulnerable (`requireOwner`) | `listing.owner_id === owner.id` | Restore listing via service-role | High: `requireOwner` trusts unverified `x-user-id` |
| [`src/app/api/owner/setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts) | `POST` | Yes (`verifyAndParseToken`) | Scoped by `payload.sub` | Write plaintext bank account | Critical: Stores plaintext bank numbers |
| [`src/app/api/admin/compliance/[ownerId]/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/admin/compliance/[ownerId]/route.ts) | `GET` | Vulnerable (`resolveAuthenticatedAdmin`) | Admin access across all owners | Detail view across 13 compliance tables | High: `resolveAuthenticatedAdmin` accepts `x-user-role` |
| [`src/app/api/admin/compliance/[ownerId]/action/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/admin/compliance/[ownerId]/action/route.ts) | `POST` | Vulnerable (`resolveAuthenticatedAdmin`) | Admin access across all owners | Compliance state transitions | High: `resolveAuthenticatedAdmin` accepts `x-user-role` |
| [`src/app/api/admin/kyc-approve/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/admin/kyc-approve/route.ts) | `POST` | Yes (`getCurrentUser` admin check) | Operates on target `userId` | Create RazorpayX fund account & update profile | Medium: Disconnected from compliance engine |
| [`src/app/api/auth/switch-role/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/auth/switch-role/route.ts) | `POST` | Yes (token verified or Supabase auth) | Scoped to caller | Update `users.user_type` & `auth.users` metadata | Medium: Directly mints JWTs using jose |
| [`src/app/actions/availability.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/availability.ts) | `getAvailabilityAction`, `blockDatesAction`, `unblockDatesAction` | Yes (`verifyAndParseToken`) | Verified `listing.owner_id === claims.sub` | Fallback query/insert/delete on `blocked_dates` | Medium: Service-role fallback masks RLS configuration defects |
| [`src/app/actions/settings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/settings.ts) | `updateAutoApproveAction` | Yes (`verifyAndParseToken`) | Scoped by `claims.sub` | Fallback upsert on `user_settings` | Medium: Service-role fallback masks RLS configuration defects |
| [`src/app/actions/bookings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/bookings.ts) | `createBookingAction`, `acceptBookingAction`, etc. | Yes (`verifyAndParseToken`) | Verified against `listing.owner_id` or `renter_id` | Execute RPCs and notification inserts | Low: Tenancy strictly validated prior to call |
| [`src/app/actions/admin.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/admin.ts) | All admin actions | Yes (`assertAdmin` checks database `user_type`) | Admin operations across entities | Administrative updates, approvals, bans | Low: Validates caller against DB `users` table |
| [`src/app/actions/auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/auth.ts) | `upgradeToOwnerAction` | Yes (`supabase.auth.getUser()`) | Scoped to authenticated user | Update `users` and `auth.users` metadata | Low: Properly validated |
| [`src/app/actions/team.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/team.ts) | `inviteTeamMemberAction` | Yes (`assertAdmin`) | Super Admin check for Super Admin | Supabase auth invite & audit log | Low: Properly validated |

### 4.2 The "RLS Fallback" Anti-Pattern
In multiple locations (e.g. [`src/app/actions/settings.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/settings.ts) lines 39–42, [`src/app/actions/availability.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/availability.ts) lines 89–108, 499–520), the codebase exhibits an architectural anti-pattern:
```typescript
// Fallback: If user-scoped client encountered RLS issues, use server service role key
if (error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
  console.warn('[updateAutoApproveAction] User-scoped upsert failed, falling back to admin client:', error.message || error);
  const adminClient = getSupabaseAdminClient();
  const adminRes = await adminClient.from('user_settings').upsert(...);
  error = adminRes.error;
}
```
**Architectural Hazard**: Using the service-role client as a catch-all fallback when a user-scoped client query fails silences underlying database RLS policy misconfigurations, defeats defence-in-depth, and creates technical debt where database privileges are continuously elevated to resolve permission errors.

---

## 5. Multi-Step Write Atomicity & Consistency Audit

### 5.1 Analysis of `POST /api/owner/onboarding/submit`
The onboarding submission route represents the critical path for owner business registration, statutory tax compliance, and KYC activation.

#### Branch A: Store Onboarding Wizard
1. Upserts `store_onboarding_profiles` (lines 62–98). If this fails, it returns 500.
2. Iterates over 8 consent items and inserts into `owner_consent_logs` (lines 120–136). Each insert is enclosed in `try { ... } catch (cErr) { console.warn(...) }`. If any consent fails to log, the failure is swallowed.
3. Updates `owner_accounts.onboarding_status = 'SUBMITTED'` (lines 140–151). Enclosed in try/catch; errors are swallowed.
4. Upserts `owner_kyc_applications.status = 'submitted'` (lines 153–166). Enclosed in try/catch; errors are swallowed.

#### Branch B: Compliance Classification Pipeline
1. Queries previous tax profile and marks `effective_to = now` (try/catch swallowed).
2. Inserts new `owner_tax_profiles` row (try/catch swallowed).
3. Loops inserting `owner_gst_registrations` (try/catch swallowed).
4. Loops inserting `owner_supply_states` (try/catch swallowed).
5. Updates default flag in `owner_bank_accounts` (try/catch swallowed).
6. Inserts `owner_turnover_declarations` (try/catch swallowed).
7. Loops inserting `owner_consents` (try/catch swallowed).
8. Updates previous decision in `owner_compliance_decisions` and inserts new active decision (try/catch swallowed).
9. Updates `owner_accounts.onboarding_status = 'SUBMITTED'` (try/catch swallowed).
10. Inserts `owner_verification_events` audit row (try/catch swallowed).
11. Updates `owner_submission_idempotency.status = 'COMPLETED'` (try/catch swallowed).

**Fatal Architectural Flaw**:
Because these operations are individual REST calls over HTTP to PostgREST using `adminClient.from(...).insert(...)`, there is no transaction boundary. If step 8 (`owner_compliance_decisions`) fails due to a check constraint violation or network drop:
- The previous decision remains retired (`effective_to` is set).
- The new decision is never created.
- The owner account remains in an invalid state with zero active decisions.
- The server still returns `HTTP 200 { success: true, onboardingStatus: 'SUBMITTED' }` and marks the idempotency key as `COMPLETED`.
- Subsequent retries by the client return the cached `COMPLETED` response without ever re-executing the failed steps.

### 5.2 Architectural Duplication: Parallel Onboarding Systems
The repository contains two divergent onboarding systems operating simultaneously:

| Feature / Table | Compliance Engine System (`/api/owner/onboarding/*`) | Legacy / Interim KYC System (`/api/owner/kyc/*`) |
|---|---|---|
| Draft Table | `owner_onboarding_drafts` (has `revision`, optimistic concurrency) | `kyc_drafts` (no concurrency control, unvalidated JSON) |
| Onboarding Profile | `store_onboarding_profiles` & `owner_accounts` | `owner_kyc_applications` |
| Tax Profile | `owner_tax_profiles` (plural, versioned with `effective_from`/`effective_to`) | `owner_tax_profile` (singular, unversioned) |
| Statutory Declarations | `owner_consent_logs` (D1–D8 unbundled DPDP consents) | `kyc_declarations` (U1, R1, R2, P1 declarations) |
| Bank / Payout Method | `owner_bank_accounts` (AES-256-GCM encrypted, last4) | `payout_methods` (UPI ID in plaintext) |
| Admin Approval Route | `POST /api/admin/compliance/[ownerId]/action` | `POST /api/admin/kyc-approve` |
| Status Enum Values | `DRAFT`, `SUBMITTED`, `KYC_SUBMITTED`, `APPROVED`, `REJECTED`, `CHANGES_REQUESTED` | `not_started`, `draft`, `submitted`, `approved`, `rejected` |

This divergence creates severe state desynchronization: approving an owner via `admin/kyc-approve` updates `user_profiles.kyc_status = 'APPROVED'`, but leaves `owner_compliance_decisions` and `owner_accounts.onboarding_status` unapproved, permanently locking the owner out of listing activation gates in `evaluateListingActivationGate`.

---

## 6. External Verification Provider Integrations Forensic Audit

### 6.1 GST Verification Provider ([`src/lib/compliance/providers/gst.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/gst.ts))
1. **Missing HTTP Timeouts**:
   In `ExternalGstVerificationProvider.verifyGstin` (line 126):
   ```typescript
   const response = await fetch(this.apiUrl, {
     method: 'POST',
     headers: { ... },
     body: JSON.stringify({ id_number: gstin }),
   });
   ```
   `fetch` is invoked without an `AbortSignal.timeout(...)`. An unresponsive external gateway (Surepass/Setu) will block the Node.js event loop thread indefinitely, causing request exhaustion in production.
2. **Missing Retry Policy**:
   No retry logic with exponential backoff or jitter is implemented for transient HTTP 429 (Rate Limit) or 502/503/504 gateway errors.
3. **Sensitive Raw Payload Storage**:
   The entire external JSON response (`rawResponse: data`, line 161) is stored directly into `owner_verification_results.provider_snapshot`. When Surepass returns full GSTIN data (including authorized signatory PANs, personal mobile numbers, and residential addresses), this sensitive personal information is stored unencrypted in an unmasked JSONB column.
4. **Failure Behavior & Fail-Open Verification**:
   - `SandboxGstVerificationProvider`: Non-negotiably defaults to `verificationStatus: 'MANUAL_REVIEW'`. It never marks status as `VERIFIED`. (Passes fail-closed audit).
   - `ExternalGstVerificationProvider`: On network failure or HTTP error, safely falls back to `verificationStatus: 'MANUAL_REVIEW'`.
   - **Flaw**: On HTTP 200, it checks only `data?.data?.sts === 'Active'`. It fails to verify whether the legal name returned by the GSTN matches the owner's legal entity name or whether the state code matches the store state.

### 6.2 Bank Account Verification Provider ([`src/lib/compliance/providers/bank.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/providers/bank.ts))
1. **Facade / Mock Implementation in Production**:
   In `ExternalBankVerificationProvider.verifyBankAccount` (lines 153–175):
   ```typescript
   export class ExternalBankVerificationProvider implements BankVerificationProvider {
     async verifyBankAccount(input: BankVerificationInput): Promise<BankProviderResult> {
       const referenceId = `ext_bank_${crypto.randomUUID()}`;
       const encryptedAccount = encryptSensitiveField(input.accountNumber);

       try {
         // In production, integrate Razorpay Fund Account validation or Setu Penny Drop API
         // Safe fallback if external service fails: Return INCONCLUSIVE / PENNY_DROP_PENDING
         return {
           provider: 'EXTERNAL_BANK',
           referenceId,
           status: 'SUCCESS',
           verificationStatus: 'VERIFIED',
           accountHolderNameMatch: true,
           registeredName: input.accountHolderName.trim().toUpperCase(),
           encryptedAccount,
           rawResponse: { ... },
         };
       }
   ```
   **CRITICAL DEFECT**: The production provider class is an un-integrated stub. When `BANK_VERIFICATION_API_KEY` or `RAZORPAY_KEY_ID` is set in production, it does not call any bank verification API; it unconditionally marks the bank account as `VERIFIED` and `status: 'SUCCESS'`.
2. **Sandbox Auto-Verification**:
   In `SandboxBankVerificationProvider` (lines 120–137), any account number not ending in `7777`, `8888`, or `9999` is automatically marked as `VERIFIED` with `accountHolderNameMatch: true`.

### 6.3 Setup Fund Account Plaintext Storage ([`src/app/api/owner/setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts))
In lines 140–148:
```typescript
const { error: payoutErr } = await supabase
  .from('owner_payout_accounts')
  .upsert({
    owner_id: userId,
    fund_account_id: fundAccountId,
    account_number: cleanAccount, // <-- UNENCRYPTED PLAINTEXT STORAGE
    ifsc: cleanIfsc,
    status: 'VERIFIED',
    verified_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'owner_id' });
```
This stores the full unencrypted bank account number in the database, directly violating data protection standards. In addition, when `keyId` starts with `rzp_test_`, it generates a mock `fundAccountId` and marks the status as `VERIFIED` without executing any verification.

### 6.4 Master Feature Flag Fail-Open Gate
In [`src/lib/compliance/gates.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts):
```typescript
export async function evaluateListingActivationGate(
  ownerId: string,
  listingStateCode: string
): Promise<GateEvaluationResult> {
  // 1. Honor master feature flag
  if (!isOwnerComplianceOnboardingEnabled()) {
    return { allowed: true };
  }
  ...
}

export async function evaluateCheckoutGate(
  input: string | CheckoutGateParams
): Promise<GateEvaluationResult> {
  // 1. Honor master feature flag
  if (!isOwnerComplianceOnboardingEnabled()) {
    return { allowed: true };
  }
  ...
}
```
In [`src/lib/compliance/featureFlags.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/featureFlags.ts), `OWNER_COMPLIANCE_ONBOARDING` defaults to `false`. When this environment variable is not explicitly defined as `"true"`, all activation and checkout gates fail-open, permitting completely unverified owners to publish listings and accept payments.

---

## 7. Architectural Remediation Blueprint

To achieve production-grade security, data integrity, and compliance, the following architectural remediations are specified:

### Blueprint 1: Eliminate Header-Spoofing & Enforce Strict Middleware
1. Remove all fallback lookups for `req.headers.get('x-user-id')` in [`server-auth.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/server-auth.ts) and [`requireOwner.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/requireOwner.ts). Authentication must derive exclusively from cryptographically verified JWT tokens (`gorentals_token` cookie or `Authorization: Bearer` header).
2. Update [`middleware.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts):
   - Include `/api/owner/:path*` and `/api/admin/:path*` in `config.matcher`.
   - Unconditionally strip incoming `x-user-id`, `x-user-role`, and `x-user-email` headers at the edge for all requests before routing downstream.

### Blueprint 2: Implement Single-Transaction Atomic RPC for Onboarding
Replace the sequential multi-table REST mutations in `/api/owner/onboarding/submit` with a single, atomic PostgreSQL function:
```sql
CREATE OR REPLACE FUNCTION submit_owner_onboarding_transaction(
    p_owner_id UUID,
    p_store_payload JSONB,
    p_facts_payload JSONB,
    p_idempotency_key TEXT,
    p_request_hash TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_decision_id UUID;
BEGIN
    -- Check idempotency within transaction lock
    ...
    -- Atomically insert store profile, tax profiles, supply states, consents, and compliance decision
    ...
    RETURN jsonb_build_object('success', true, 'decision_id', v_decision_id);
EXCEPTION WHEN OTHERS THEN
    -- Automatic transaction rollback
    RAISE;
END;
$$;
```

### Blueprint 3: Consolidate Onboarding Pipelines & Schemas
Deprecate the legacy `/api/owner/kyc/*` routes. Unify the onboarding flow onto `/api/owner/onboarding/*`. Migrate any remaining references to use `owner_accounts`, `store_onboarding_profiles`, `owner_tax_profiles`, and `owner_bank_accounts`, dropping the unversioned singular `owner_tax_profile` table.

### Blueprint 4: Encrypt Bank Accounts in `owner_payout_accounts`
Update [`setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts) to utilize `encryptSensitiveField(cleanAccount)` from [`crypto.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/crypto.ts), storing only ciphertext, blind HMAC hash, and last 4 digits in `owner_payout_accounts`.

### Blueprint 5: Integrate Real Bank Verification with Fail-Closed Behavior
Replace the stub in `ExternalBankVerificationProvider` with a real Razorpay Fund Account validation or Setu Penny Drop API integration. Configure strict 10-second HTTP timeouts via `AbortSignal.timeout(10000)`, exponential retry backoff, and ensure that gateway errors default strictly to `PENNY_DROP_PENDING` / `MANUAL_REVIEW`, never auto-approving accounts as `VERIFIED`.

### Blueprint 6: Enforce Fail-Closed Compliance Gates by Default
Update `getComplianceFeatureFlags()` so that `OWNER_COMPLIANCE_ONBOARDING` defaults to `true` in production and test environments, ensuring compliance gates are active unless explicitly disabled for localized unit tests.
