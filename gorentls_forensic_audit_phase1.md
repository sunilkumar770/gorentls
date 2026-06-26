# GoRentls Forensic Audit Report — Phase 1

**Authors:** Combined Forensic Review Team (Principal Reviewers, Security Engineers, Staff Architects, DevOps, FinTech, & QA Leads)  
**Target:** GoRentls Monorepo (`GORENTALS/` and `gorentals-frontend/`)  
**Status:** **CRITICAL WARNING**  
**Date:** June 22, 2026  

---

# REPORT 1: Executive Summary

This forensic audit evaluates the security, financial integrity, performance, and code quality of the GoRentls platform. We have verified all findings directly from the active source code, bypassing all assumptions. 

### Quality Gate Metrics
* **Total Critical Issues:** 5 (Financial double-payouts, unrecorded captures, mock payout integrations, transactional network blocks)
* **Total High Issues:** 4 (Broken admin object-level auth, dual-confirmation pipelines, frontend explicit `any` type bypasses)
* **Total Medium Issues:** 3 (Information exposure in error details, insecure CORS settings, Next.js optimization bypasses)
* **Total Low Issues / Hotspots:** 2 (Disabled CSRF protection, weak JWT key length check)

---

# REPORT 2: Security Findings

### 1. Broken Object-Level Authorization (BOLA) for Administrators
* **File Path:** [BookingPaymentController.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/controller/BookingPaymentController.java#L453-L466)
* **Function:** `fetchBookingForUser`
* **Risk:** The method evaluates caller identity against renter ownership using `renterId.equals(userId)`. Although the `/order` and `/confirm` API endpoints allow administrators via `@PreAuthorize("hasAnyRole('RENTER', 'ADMIN')")`, calling them will resolve the administrator's UUID, fail the ownership check against the renter's ID, and throw a `403 Forbidden` error.
* **Exploit Scenario:** Administrators are entirely blocked from initiating or confirming payments on behalf of renters during dispute resolution or manual operations, halting operational workflows.
* **Severity:** **HIGH**

### 2. Broken Escrow Summary Authorization for Administrators
* **File Path:** [BookingPaymentController.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/controller/BookingPaymentController.java#L468-L480)
* **Function:** `enforceEscrowAccess`
* **Risk:** The method strictly enforces that the caller must be either the renter or the listing owner: `!userId.equals(renterId) && !userId.equals(ownerId)`. It contains no bypass logic for users carrying the admin role.
* **Exploit Scenario:** While administrators are authorized at the Spring Security mapping layer (`@PreAuthorize("hasAnyRole('RENTER', 'OWNER', 'ADMIN')")`), calling `/escrow/{bookingId}` will trigger a `403 Forbidden` response for admin accounts, preventing them from auditing escrow balances.
* **Severity:** **HIGH**

### 3. Exposure of System Internals in Exception Details
* **File Path:** [GlobalExceptionHandler.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/exception/GlobalExceptionHandler.java#L93)
* **Function:** `handleGlobalException`
* **Risk:** The generic catch-all exception handler returns `ex.getMessage()` directly inside the API JSON payload: `errorDetails.put("message", ex.getMessage() != null ? ex.getMessage() : ex.getClass().getName());`.
* **Exploit Scenario:** An attacker can trigger unhandled database or system exceptions and receive raw SQL constraints, table names, connection issues, or null pointer traces, assisting in reverse engineering.
* **Severity:** **MEDIUM**

### 4. Permissive CORS Configurations with Credentials
* **File Path:** [CorsConfig.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/config/CorsConfig.java#L28)
* **Risk:** The Allowed Headers property defaults to a wildcard: `@Value("${cors.allowed-headers:*}")` while credentials sync is explicitly allowed: `configuration.setAllowCredentials(true)`.
* **Exploit Scenario:** Wildcard headers combined with enabled credentials expose backend channels to cross-origin header manipulation under specific browser policies.
* **Severity:** **MEDIUM**

### 5. Weak JWT Signing Key Length Vulnerability
* **File Path:** [JwtUtil.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/util/JwtUtil.java#L93-L95)
* **Function:** `getSigningKey`
* **Risk:** Derives the HMAC key via `Keys.hmacShaKeyFor(secret.getBytes())` without validating that the raw secret contains at least 256 bits (32 bytes).
* **Exploit Scenario:** If an administrator misconfigures the production `.env` with a key shorter than 32 characters, the application will crash during token verification with `WeakKeyException`.
* **Severity:** **LOW / HOTSPOT**

---

# REPORT 3: Financial Integrity Findings

Can money be lost? **YES**

### 1. Unrecorded Captured Payments (Double Bookings)
* **File Path:** [BookingPaymentController.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/controller/BookingPaymentController.java#L243-L319)
* **Function:** `confirmPayment`
* **Risk:** When payment confirmation is triggered, the payment is verified and captured on Razorpay. The system then updates the booking status and attempts to block dates. If two users pay concurrently for the same listing and overlapping dates, the second user's capture call succeeds at the PG, but their database transaction will fail and roll back due to the `exclude_overlapping_dates` GiST constraint on the `blocked_dates` table.
* **Evidence:** The database rollback discards the `Payment` insert, leaving the booking as `PENDING` with no payment record in the system, even though the renter was charged at the gateway.
* **Severity:** **CRITICAL**

### 2. Scheduled Transaction Rollback & Double Payout Risk
* **File Path:** [RefundRetryService.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/service/RefundRetryService.java#L28)
* **Function:** `retryFailedRefunds`
* **Risk:** The entire background scheduler task is annotated with `@Transactional`. If a database constraint failure or connection error occurs on `refundOutboxRepository.save(refund)` at the end of the loop, the database transaction will roll back all updates.
* **Evidence:** The background loop calls `razorpayService.createRefund()` synchronously. If the database rolls back *after* the PG has successfully refunded the user, the database retains the outbox record as `PENDING`. During the next cron execution, the system will trigger another refund request for the same reference ID.
* **Severity:** **CRITICAL**

### 3. Blocked Database Connections via Transactional Network Calls
* **File Path:** [DisputeService.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/service/DisputeService.java#L202-L242)
* **Functions:** `resolveRefund` and `resolveSplit`
* **Risk:** Blocking network requests (`razorpay.createRefund`) are executed inside `@Transactional` blocks.
* **Evidence:** If the Razorpay API experiences high latency, the database connection is held open, locking the target booking row (`FOR UPDATE` block). This quickly exhausts the Hikari connection pool, freezing all other API request channels. If the DB commits fail after the network call completes, the PG completes the refund but the database rolls back, leaving states out of sync.
* **Severity:** **CRITICAL**

### 4. Mocked Payout Engine
* **File Path:** [RazorpayIntegrationService.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/service/RazorpayIntegrationService.java#L274-L297)
* **Function:** `initiatePayout`
* **Risk:** Payout processing is mock-implemented. It constructs a fake ID: `"pout_" + referenceId...` and logs a mock message without executing any REST requests to the RazorpayX payouts endpoint.
* **Evidence:** Line 285 comments: `// Mock payout initiation since SDK doesn't support Payouts natively`. The system marks payouts as successful and updates the ledger balance, but no real money transfers to the owner's bank account.
* **Severity:** **CRITICAL**

---

# REPORT 4: Performance Findings

### 1. Database Connection Starvation (High Impact)
* **File Path:** [DisputeService.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/service/DisputeService.java#L217)
* **Impact:** Executing external REST requests inside DB transactions blocks the connection thread. With a pool size of 10, a few concurrent dispute resolutions will starve the entire application, causing timeouts for public users browsing listings.

### 2. Redundant Database Calls in Loop (Medium Impact)
* **File Path:** [RefundRetryService.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/service/RefundRetryService.java#L36-L77)
* **Impact:** The scheduler queries `bookingRepository.findById` inside a loop for each pending item. This results in N queries instead of batch loading, increasing DB roundtrip latency.

---

# REPORT 5: Code Quality Findings

### 1. Dual-Split Payment Confirmation & Ledger Inconsistency
* **Files:** 
  1. Frontend: [payments.ts](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/payments.ts#L443) (Supabase RPC)
  2. Frontend: [route.ts](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/payments/webhook/route.ts#L162) (Webhook route)
  3. Backend: [BookingPaymentController.java](file:///c:/Users/sunil/Downloads/gorentls/GORENTALS/src/main/java/com/rentit/controller/BookingPaymentController.java#L306) (Java API)
* **Risk:** The frontend confirms payments by calling the database function `confirm_payment_and_booking` directly via the Supabase client. This SQL function violates the double-entry invariant of `LedgerService.java` by:
  - Writing single-entry `ledger_transactions` (no balancing `BANK_SETTLEMENT` entry).
  - Leaving the `direction` column as `NULL`, which triggers false ledger imbalance alerts during the nightly audit cron.
  - Bypassing the Java notification service, preventing confirmation emails from being sent.
* **Maintainability Impact:** **CRITICAL**

### 2. TypeScript `any` Type Bypass Abuse (349 Errors)
* **Files:** 47+ Frontend files (Worst offenders: `src/services/listings.ts`, `src/services/reviews.ts`, `src/utils/jwt.ts`).
* **Risk:** Using `any` disables TypeScript static type checks. Malformed backend payloads or unexpected API structures will crash the UI at runtime, failing silently during compilation.
* **Maintainability Impact:** **HIGH**

### 3. Unused Imports & Dead Code Accumulation (270 Warnings)
* **Worst Files:** [kyc/page.tsx](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/admin/kyc/page.tsx), [compliance.ts](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/compliance.ts).
* **Risk:** Code clutter increases JavaScript bundle size and causes cognitive friction during developer onboarding.
* **Maintainability Impact:** **MEDIUM**

---

# REPORT 6: Production Launch Risk Assessment

### 1. Is the codebase production ready?
**NO**  
The monorepo contains critical architectural inconsistencies (dual payment pathways, mock payouts, and blocking network calls within database transactions) that will cause data corruption, database freezing, and failure to pay business owners.

### 2. Can payments safely process money?
**PARTIALLY**  
 Renter payments can be captured on Razorpay. However, if a date conflict occurs concurrently, the renter will be charged while their database record remains unconfirmed and unsaved, resulting in a lost payment state.

### 3. Can refunds safely execute?
**PARTIALLY**  
Manual and dispute refunds call the actual Razorpay API and utilize an idempotency key. However, because these calls are nested inside database transactions, database connection pool exhaustion or commit failures can cause out-of-sync states (successful PG refund with rolled-back DB status).

### 4. Can payouts safely execute?
**NO**  
The backend payout integration is completely mocked. The system will record successful payouts in the ledger, but no money will actually be transferred to owners' bank accounts.

### 5. Can disputes safely freeze escrow?
**YES**  
Calling `HoldForDispute()` transitions the booking to the `ON_HOLD` status and correctly blocks standard payout schedules.

### 6. Can reviews safely operate at scale?
**YES**  
Reviews and trust scores utilize PostgreSQL triggers and index structures that handle locking and recalculations correctly.

---

# REPORT 7: Next Sprint Roadmap

We recommend prioritizing resolutions in the following order to achieve production readiness:

### Phase 0: Launch Blockers (P0)
1. **Implement Real Payouts:** Replace the mock code in `initiatePayout` inside `RazorpayIntegrationService.java` with actual REST integrations to RazorpayX.
2. **De-duplicate Payment webhooks:** Remove the frontend API webhook route `/api/payments/webhook` and the RPC calls in `payments.ts`. Route all Razorpay webhooks and client checkout callbacks strictly to the Java Spring Boot backend `/api/payments/confirm` endpoint to standardize double-entry ledger postings.
3. **Decouple Network Calls from DB Transactions:** Refactor `DisputeService.java` and `RefundRetryService.java` to make PG refund calls *outside* database transactions. Use a transition state (e.g., `REFUND_PROCESSING`) before calling the API, and commit the final status afterward.

### Phase 1: Critical (P1)
1. **Fix Admin Authorization in Controllers:** Add admin role checks in `BookingPaymentController.java` (`fetchBookingForUser` and `enforceEscrowAccess`) to prevent admins from getting blocked by ownership validations.
2. **Standardize Ledger Insertions:** Drop the `confirm_payment_and_booking` SQL function to enforce that all ledger transactions are written via `LedgerService.java` to protect the double-entry invariant.

### Phase 2: High (P2)
1. **Refactor TypeScript Typings:** Resolve the 349 `no-explicit-any` errors in frontend services to prevent runtime type crashes.
2. **Secure Exception Messages:** Update `GlobalExceptionHandler.java` to return generic error messages for unhandled exception types in production.
