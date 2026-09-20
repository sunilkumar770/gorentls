# Cloudflare Security Audit Report — GoRentls

**Audit Date**: 2026-09-20  
**Target Repository**: `gorentls` (`gorentals-frontend/`, `supabase/`, escrow & booking pipelines)  
**Methodology**: Cloudflare Security Audit Framework (Reconnaissance, Coverage-Led Hunting, Candidate Validation, Structured Triage)

---

## Executive Summary

An adversarial security audit of the GoRentls platform was conducted across six prioritized attack surfaces:
1. **Escrow and Payment Logic** (capture, release, refunds, webhooks)
2. **Booking Concurrency & Integrity** (double-booking, race conditions, date desync)
3. **Authentication & Authorization** (session lifecycle, role validation, privilege escalation)
4. **Supabase Row Level Security (RLS)** (table-level policies, PII isolation, direct PostgREST mutation)
5. **Messaging Threads** (IDOR and cross-tenant conversation access)
6. **Admin Panel & Unauthenticated Endpoints** (scheduled cron routes, team management)

### Summary of Findings
- **Critical Severity**: 3 findings
- **High Severity**: 4 findings
- **Medium Severity**: 2 findings
- **Low Severity / Disproved Controls**: 1 finding (explicitly validated as false positive)

---

## Detailed Vulnerability Analysis

### 1. SEC-01 [CRITICAL]: `confirm_payment_and_booking` RPC Granted to Authenticated Users
- **Target File**: `supabase/migrations/20260829180000_m1_security_and_database_remediation.sql#L324`
- **Component**: Escrow / Payment Capture Logic
- **Exploit Scenario**:
  `confirm_payment_and_booking` is a `SECURITY DEFINER` function that records payments, inserts double-entry ledger postings (`BANK_SETTLEMENT`, `RENTER_ESCROW`), and transitions bookings to `CONFIRMED` / `PAID`. In migration `20260829180000#L324`, `EXECUTE` was accidentally granted to `authenticated`. An attacker with any standard user account can issue:
  ```javascript
  await supabase.rpc('confirm_payment_and_booking', {
    p_booking_id: myBookingId,
    p_payment_id: 'fake_payment_capture',
    p_razorpay_order_id: 'fake_order',
    p_amount: 0,
    p_payment_kind: 'ADVANCE',
    p_escrow_status: 'FULL_HELD',
    p_payment_status: 'PAID',
    p_status: 'CONFIRMED',
    p_booking_status: 'CONFIRMED'
  });
  ```
  The database executes this without checking `auth.uid()` or Razorpay payment receipts, confirming the reservation for free.
- **Candidate Validation**: Validated. The Next.js server actions call this procedure using `getSupabaseAdminClient()` (`service_role`). No legitimate client requires direct execution rights.
- **Remediation**:
  ```sql
  REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.confirm_payment_and_booking(UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT) TO service_role;
  ```

---

### 2. SEC-02 [CRITICAL]: Permissive Direct `INSERT` and `UPDATE` Policies on `public.bookings`
- **Target File**: `supabase/migrations/20260520112455_rls_and_subscriptions.sql#L101-L102`
- **Component**: Supabase Row Level Security
- **Exploit Scenario**:
  The policy `"Renters can create bookings"` permits direct table `INSERT` for any authenticated user (`WITH CHECK (auth.uid() = renter_id)`). The policy `"Participants can update bookings"` permits direct table `UPDATE`. Because PostgREST exposes table endpoints directly, an authenticated renter can update financial fields (`total_amount: 1`, `advance_amount: 1`, `payment_status: 'PAID'`, `status: 'CONFIRMED'`), completely bypassing the server-side pricing engine and payment gateway.
- **Candidate Validation**: Validated. All legitimate booking insertions use `create_booking_transaction` via server actions, and all status updates use `transition_booking_status`. The frontend never writes directly to `public.bookings`.
- **Remediation**:
  Drop direct `INSERT` and `UPDATE` policies on `public.bookings` for `authenticated` and `anon`. Enforce all mutations via server actions using `service_role` or security definer functions.

---

### 3. SEC-03 [CRITICAL]: Self-Approval of Owner KYC via Unrestricted `user_profiles` Update
- **Target File**: `supabase/migrations/20260520112455_rls_and_subscriptions.sql#L78`
- **Component**: Auth & Identity Gating (KYC)
- **Exploit Scenario**:
  `user_profiles` has policy `"Users can update their own profile"` (`USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`). While migration `20260829180000` added a BEFORE UPDATE trigger protecting `owner_kyc_applications.status`, no trigger was added to `user_profiles`. A user can execute:
  ```javascript
  await supabase.from('user_profiles').update({ kyc_status: 'APPROVED' }).eq('user_id', myUserId);
  ```
  This immediately triggers `trg_sync_claims_on_profiles`, which executes `sync_user_claims_to_auth()` with `SECURITY DEFINER`, modifying `auth.users.raw_app_meta_data` to set `kyc_status: 'APPROVED'`. The user instantly bypasses admin verification and publishes listings.
- **Candidate Validation**: Validated. Confirmed `user_profiles` has no column protection trigger on `kyc_status`.
- **Remediation**:
  Create a BEFORE UPDATE trigger on `public.user_profiles` preventing non-admin, non-service_role users from modifying `kyc_status`.

---

### 4. SEC-04 [HIGH]: Direct Self-Verification of `owner_payout_accounts.status`
- **Target File**: `supabase/migrations/20260520112455_rls_and_subscriptions.sql#L132`
- **Component**: Escrow & Payout Setup
- **Exploit Scenario**:
  Policy `"Users can manage their own payout account"` grants `FOR ALL TO authenticated USING (auth.uid() = owner_id)`. There is no trigger restricting modifications to `status` or `verified_at`. An owner can directly issue:
  ```javascript
  await supabase.from('owner_payout_accounts').update({ status: 'VERIFIED', verified_at: new Date().toISOString() }).eq('owner_id', myUserId);
  ```
  This marks the payout account verified without going through admin review (`/api/admin/kyc-approve`) or RazorpayX validation.
- **Candidate Validation**: Validated.
- **Remediation**:
  Enforce a trigger on `public.owner_payout_accounts` that restricts `status` and `verified_at` modifications to admin/service_role only.

---

### 5. SEC-05 [HIGH]: Authentication Bypass on Expire Bookings Cron Route via User-Agent Spoofing
- **Target File**: `gorentals-frontend/src/app/api/cron/expire-bookings/route.ts#L20-L24`
- **Component**: Scheduled Cron Endpoints
- **Exploit Scenario**:
  `src/app/api/cron/expire-bookings/route.ts` contains:
  ```typescript
  const isVercelCron = req.headers.get('user-agent')?.includes('vercel-cron');
  const isAuthorized = (Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`) || Boolean(isVercelCron) || process.env.NODE_ENV === 'development';
  ```
  `User-Agent` is client-controlled and easily forged. Any attacker can send `curl -H "User-Agent: vercel-cron" https://www.gorentls.com/api/cron/expire-bookings` to execute booking expiration sweeps without the `CRON_SECRET`.
- **Candidate Validation**: Validated.
- **Remediation**:
  Remove `isVercelCron` from the authorization decision. Authenticate exclusively via `CRON_SECRET` bearer token.

---

### 6. SEC-06 [HIGH]: Razorpay Webhook Skips `FINAL` and `SECURITY_DEPOSIT` Payments Due to Flawed Guard
- **Target File**: `gorentals-frontend/src/app/api/webhooks/razorpay/route.ts#L111`
- **Component**: Escrow / Webhook Processing
- **Exploit Scenario**:
  In `api/webhooks/razorpay/route.ts`:
  ```typescript
  if (booking.booking_status !== 'PENDING_PAYMENT') {
    console.info(`[webhook] Booking ${bookingId} already confirmed, skipping webhook confirm.`);
    break;
  }
  ```
  When a renter pays the final balance or security deposit, the booking is already in `CONFIRMED` or `PENDING` status. The webhook breaks out immediately. If the renter's browser disconnects before the front-end callback completes, Razorpay captures the customer's funds but GoRentls never records the payment, leaves the booking in an unpaid remaining balance state, and fails to update escrow status to `FULL_HELD`.
- **Candidate Validation**: Validated. Line 140 handles `FINAL` and `SECURITY_DEPOSIT`, but is unreachable when `booking_status !== 'PENDING_PAYMENT'`.
- **Remediation**:
  Only break for `ADVANCE` payments when already confirmed, or check whether `payments` already contains `rpPaymentId`.

---

### 7. SEC-07 [HIGH]: Booking Date Desync and Intent Hijacking in Pending Resume Logic
- **Target File**: `gorentals-frontend/src/app/actions/bookings.ts#L85-L108`
- **Component**: Booking Concurrency
- **Exploit Scenario**:
  In `createBookingAction`, the resume query looks for existing `PENDING_PAYMENT` bookings created within 30 minutes for user and listing ID, but omits checking `start_date` and `end_date`. If a user initiates a booking for Sept 1-5, closes the modal, and initiates a new booking for Sept 20-25 for the same listing, the system returns the pending booking for Sept 1-5. The renter completes checkout believing they booked Sept 20-25.
- **Candidate Validation**: Validated. `pendingQuery` omits `start_date` and `end_date` filters.
- **Remediation**:
  Add `eq('start_date', request.startDate)` and `eq('end_date', request.endDate)` to `pendingQuery`.

---

### 8. SEC-08 [MEDIUM]: Privilege Escalation: Admin Able to Invite Super Admin
- **Target File**: `gorentals-frontend/src/app/actions/team.ts#L16-L36`
- **Component**: Admin Role Checks
- **Exploit Scenario**:
  In `inviteTeamMemberAction`, the action allows an actor with role `ADMIN` to invite users with role `SUPER_ADMIN`. An administrator can invite an external email or secondary account as `SUPER_ADMIN`, escalating their permissions over the system.
- **Candidate Validation**: Validated.
- **Remediation**:
  If `payload.role === 'SUPER_ADMIN'`, enforce that `actor.role === 'SUPER_ADMIN'`.

---

### 9. SEC-09 [MEDIUM]: Non-Constant-Time Secret Comparison in Job Routes
- **Target File**: `gorentals-frontend/src/app/api/jobs/payout-engine/route.ts#L42`
- **Component**: Internal Job Routes
- **Exploit Scenario**:
  Cron authorization tokens in `payout-engine`, `refund-retry`, `reconciliation`, and `checkout-recovery` use `cronSecret !== expectedSecret`. Standard string comparison is susceptible to timing analysis.
- **Candidate Validation**: Validated.
- **Remediation**:
  Use `crypto.timingSafeEqual` with matching buffer lengths.

---

### 10. SEC-10 [LOW / FALSE POSITIVE]: Messaging Thread IDOR via Guessable Conversation UUID
- **Target File**: `gorentals-frontend/src/app/(dashboard)/dashboard/messages/[conversationId]/page.tsx#L28`
- **Component**: Messaging Threads
- **Candidate Hypothesis**: Can User A read User B's conversation and messages by guessing or iterating a UUID?
- **Disproof & Validation**:
  1. `getConversation(conversationId, user.id)` strictly enforces that the caller's UUID is either `renter_id` or `owner_id`; if not found, it immediately renders `notFound()`.
  2. Database RLS policies on `conversations` (`"Participants can view conversations"`) and `messages` (`"Participants can view messages"`) verify `auth.uid() = renter_id OR auth.uid() = owner_id` at the PostgreSQL engine level. Direct PostgREST queries return empty sets.
- **Status**: False Positive (Control Verified Secure).
