# Project: GoRentls Full-Stack Audit, Defect Remediation & Verification

## Architecture
GoRentls is a peer-to-peer rental marketplace operating on a dual-engine architecture:
- **Frontend / Edge Layer (`gorentals-frontend`)**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Supabase SSR Auth, Razorpay Client SDK, Google Maps / Leaflet fallback.
- **Backend / Financial Layer (`GORENTALS`)**: Java 21, Spring Boot 3.3.6, Spring Security with stateless JWT + blacklist, JPA / Hibernate with optimistic & pessimistic locking, Double-entry Ledger (`LedgerService`), ShedLock scheduled payout engine, RazorpayX payouts, WebSocket STOMP messaging.
- **Database & Identity Layer (`supabase/`)**: PostgreSQL 15, Row Level Security (RLS) policies, PostGIS spatial indexing, PostgreSQL Triggers, Stored Procedures (`SECURITY DEFINER` transactional functions), Supabase Storage.

## Code Layout & Ownership Boundaries
- **Frontend Core**: `gorentals-frontend/src/app/`, `gorentals-frontend/src/components/`, `gorentals-frontend/src/lib/`, `gorentals-frontend/src/utils/`, `gorentals-frontend/src/hooks/`
- **Backend Core**: `GORENTALS/src/main/java/com/rentit/`, `GORENTALS/src/main/resources/application.yml`
- **Database Migrations & Policies**: `supabase/migrations/`, `GORENTALS/src/main/resources/db/migration/`
- **Testing Suites**: `gorentals-frontend/__tests__/`, `gorentals-frontend/src/**/*.test.ts`, `GORENTALS/src/test/java/com/rentit/`

---

## Feature & Defect Inventory

| # | ID | Category | Description | Primary File | Milestone | Status |
|---|---|---|---|---|---|---|
| 1 | VULN-01 | Security / DB | Fix client-supplied role bypass in `transition_booking_status` SP; enforce `auth.uid()` & `public.is_admin()` | `supabase/migrations/` | M1 | REMEDIATED & VERIFIED |
| 2 | VULN-02 | Security / DB | Drop permissive public SELECT policy from `owner_kyc_applications`; create secure view `store_public_ratings` | `supabase/migrations/` | M1 | REMEDIATED & VERIFIED |
| 3 | VULN-03 | Security / DB | Restrict owner UPDATE permissions on `owner_kyc_applications` status to prevent KYC self-approval | `supabase/migrations/` | M1 | REMEDIATED & VERIFIED |
| 4 | VULN-04 | Security / Auth | Strip `user_metadata` trust from `jwt.ts`, `middleware.ts`, `auth.ts`, `admin.ts`; enforce `app_metadata` & DB checks | `gorentals-frontend/src/` | M1 | REMEDIATED & VERIFIED |
| 5 | VULN-05 | Security / DB | Revoke public execute on financial & admin stored procedures (`create_booking_transaction`, `process_refund_split`, etc.) | `supabase/migrations/` | M1 | REMEDIATED & VERIFIED |
| 6 | VULN-06 | Security / DB | Replace non-existent `auth.jwt()->>'user_type'` with `public.is_admin(auth.uid())` in financial RLS policies | `supabase/migrations/` | M1 | REMEDIATED & VERIFIED |
| 7 | VULN-11 | Storage / DB | Standardize KYC storage bucket naming to `'kyc-documents'` across policies and server actions | `supabase/migrations/`, `admin.ts` | M1 | REMEDIATED & VERIFIED |
| 8 | BUG-BE-01 | Security / Backdoor | Remove hardcoded `"999999"` master OTP backdoor in `AuthService.java` | `com/rentit/service/AuthService.java` | M2 | REMEDIATED & VERIFIED |
| 9 | BUG-BE-02 | Runtime Crash | Fix `UUID.fromString(principal.getUsername())` crash in `DisputeController.java` using `resolveUserId` | `com/rentit/controller/DisputeController.java` | M2 | REMEDIATED & VERIFIED |
| 10 | BUG-BE-03 | Security / Auth | Fix mock payment signature bypass in `RazorpayIntegrationService.java` (remove `activeProfiles.isEmpty()`) | `com/rentit/service/RazorpayIntegrationService.java` | M2 | REMEDIATED & VERIFIED |
| 11 | BUG-BE-04 | Realtime / WebSocket | Fix WebSocket destination user resolution in `NotificationService.java` (use email instead of UUID) | `com/rentit/service/NotificationService.java` | M2 | REMEDIATED & VERIFIED |
| 12 | BUG-BE-05 | State Machine | Add `CONFIRMED` transition from `PENDING_PAYMENT` in `BookingStatus.java` for auto-approved rentals | `com/rentit/model/enums/BookingStatus.java` | M2 | REMEDIATED & VERIFIED |
| 13 | BUG-BE-06 | Authorization / RBAC | Add `OWNER` role to `@PreAuthorize` on booking creation in `BookingController.java` | `com/rentit/controller/BookingController.java` | M2 | REMEDIATED & VERIFIED |
| 14 | BUG-BE-07 | Data Privacy | Implement `OwnerPayoutAccountResponse` DTO with masked account numbers in `OwnerOnboardingController.java` | `com/rentit/controller/OwnerOnboardingController.java` | M2 | REMEDIATED & VERIFIED |
| 15 | BUG-BE-08 | Webhook Resilience | Exclude `/api/webhooks/` from `PaymentRateLimitFilter.java` IP throttling | `com/rentit/config/PaymentRateLimitFilter.java` | M2 | REMEDIATED & VERIFIED |
| 16 | BUG-BE-09 | Concurrency / Booking | Include `RETURNED` and `DISPUTED` statuses in `BookingRepository` overlap conflict queries | `com/rentit/repository/BookingRepository.java` | M2 | REMEDIATED & VERIFIED |
| 17 | BUG-BE-11 | Validation | Align password complexity regex on `ResetPasswordRequest.java` with registration rules | `com/rentit/dto/ResetPasswordRequest.java` | M2 | REMEDIATED & VERIFIED |
| 18 | BUG-BE-12 | Security / Upload | Add MIME type validation and folder name sanitization in `FileUploadController.java` | `com/rentit/controller/FileUploadController.java` | M2 | REMEDIATED & VERIFIED |
| 19 | BUG-BE-13 | Exception Mapping | Add explicit exception handlers for `ResponseStatusException` and `AccessDeniedException` in `GlobalExceptionHandler` | `com/rentit/exception/GlobalExceptionHandler.java` | M2 | REMEDIATED & VERIFIED |
| 20 | VULN-08 | Network / CORS | Remove wildcard allowed headers when credentials are true in `application.yml` and `CorsConfig.java` | `GORENTALS/src/main/resources/application.yml` | M2 | REMEDIATED & VERIFIED |
| 21 | BUG-FE-01 | UI / Layout | Fix broken desktop checkout 12-column grid nesting in `src/app/checkout/page.tsx` | `gorentals-frontend/src/app/checkout/page.tsx` | M3 | REMEDIATED & VERIFIED |
| 22 | BUG-FE-02 | Logic / Listing | Fix inverted draft listing logic in `create-listing/page.tsx` (do not set `is_published: true` on draft save) | `gorentals-frontend/src/app/(protected)/create-listing/page.tsx` | M3 | REMEDIATED & VERIFIED |
| 23 | BUG-FE-03 | Database Sync | Atomically update both `status` and `booking_status` to `'CANCELLED'` on payment failure in webhook | `gorentals-frontend/src/app/api/webhooks/razorpay/route.ts` | M3 | REMEDIATED & VERIFIED |
| 24 | BUG-FE-04 | Error Handling | Implement `/api/errors` route handler to capture client-side error telemetry from `error.tsx` | `gorentals-frontend/src/app/api/errors/route.ts` | M3 | REMEDIATED & VERIFIED |
| 25 | BUG-FE-05 | Resilience | Implement `src/app/global-error.tsx` for Next.js root layout crash trapping | `gorentals-frontend/src/app/global-error.tsx` | M3 | REMEDIATED & VERIFIED |
| 26 | BUG-FE-06 | State / Maps | Fix loading state checks in `VerifiedAddressField.tsx` for geolocation permission and resolution | `gorentals-frontend/src/components/maps/VerifiedAddressField.tsx` | M3 | REMEDIATED & VERIFIED |
| 27 | BUG-FE-07 | Architecture | Wrap `adminAuthClient` initialization in lazy getter in `src/app/actions/auth.ts` | `gorentals-frontend/src/app/actions/auth.ts` | M3 | REMEDIATED & VERIFIED |
| 28 | BUG-FE-08 | SSR Cookies | Update `src/app/auth/callback/route.ts` to standard `@supabase/ssr` `getAll()` / `setAll()` pattern | `gorentals-frontend/src/app/auth/callback/route.ts` | M3 | REMEDIATED & VERIFIED |
| 29 | VULN-07 | Security / Auth | Whitelist trusted origins in password recovery link generator `src/app/actions/recovery.ts` | `gorentals-frontend/src/app/actions/recovery.ts` | M3 | REMEDIATED & VERIFIED |
| 30 | VULN-10 | Cryptography | Use `crypto.timingSafeEqual()` in `confirmPaymentAction` in `src/app/actions/payments.ts` | `gorentals-frontend/src/app/actions/payments.ts` | M3 | REMEDIATED & VERIFIED |
| 31 | BUG-FE-09 | Checkout Display | Fix display amount to reflect charged advance amount vs total in `CheckoutFormRenderer.tsx` | `gorentals-frontend/src/app/checkout/[id]/CheckoutFormRenderer.tsx` | M3 | REMEDIATED & VERIFIED |
| 32 | E2E-TEST | Testing Track | Comprehensive 4-Tier Opaque-Box E2E Test Suite (Tiers 1-4, 148 tests) | `gorentals-frontend/__tests__/` | M4 | IMPLEMENTED & VERIFIED |
| 33 | VERIFY-ALL | Build Gate | Clean `npx tsc --noEmit`, Vitest pass, Maven clean test pass, Next.js `npm run build` production build | Full Workspace | M5 | COMPLETED & VERIFIED |

---

## Milestones Roadmap

| # | Milestone Name | Scope | Dependencies | Status |
|---|----------------|-------|--------------|--------|
| **M1** | Database, RLS & Auth Security Hardening | VULN-01, VULN-02, VULN-03, VULN-04, VULN-05, VULN-06, VULN-11 | None | DONE |
| **M2** | Backend Defect Remediation & Concurrency | BUG-BE-01 through BUG-BE-13, VULN-08 | M1 | DONE |
| **M3** | Frontend Defect Remediation & UI/State | BUG-FE-01 through BUG-FE-09, VULN-07, VULN-10 | M1 | DONE |
| **M4** | Comprehensive E2E Testing Suite (Tiers 1-4) | Opaque-box E2E test harness & automated scenarios (148 tests) | None (Parallel Track) | DONE |
| **M5** | Full-Stack Integration Verification & Hardening | Adversarial testing (Tier 5), 100% build pass (`tsc`, `vitest`, `mvn test`, `npm run build`), Forensic Integrity Audit | M1, M2, M3, M4 | DONE |
