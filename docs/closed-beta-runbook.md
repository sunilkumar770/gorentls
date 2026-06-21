# GoRentls Closed Beta Runbook: Real-Money Operations

This runbook outlines the technical and operational procedures for executing a safe, invite-only, real-money closed beta for GoRentls. 

> [!IMPORTANT]
> **Safety First Protocol**: If any step or verification in this runbook fails, or if there is any unexplained discrepancy in financial auditing, immediately disable payments and roll back to sandbox-only mode.

---

## 1. Overview & Scope

The GoRentls Closed Beta allows a selected group of invite-only renters and store owners to perform real-money transactions using live Razorpay keys. The primary objective is to validate our end-to-end payment capture, escrow holding, cancellation-refund engine, and manual payout reconciliation under live production conditions before opening the marketplace to the public.

* **Audience**: Engineering Leads, Marketplace Ops, QA Team, and Finance Admins.
* **Scope**: Restrictive invite-only beta. Maximum 20 active listings and 10 verified store owners.
* **Fallback trigger**: In case of runtime errors in ledger writes, Razorpay webhooks, or refund actions, toggle the `NEXT_PUBLIC_PAYMENTS_ENABLED` environment variable to `false` and redeploy to lock all active checkout gateways immediately.

---

## 2. Environments & Feature Flags

Real-money transactions must run exclusively on the isolated production environment (e.g. `production-beta` or `main` deployment). Under no circumstances should sandbox/development environments load live production credentials.

### Environment Variable Bindings

Verify the following variables are configured in the target environment:

| Env Variable Name | Expected Value (Sandbox) | Expected Value (Live Production-Beta) |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Staging Supabase URL | Production Supabase URL |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | `rzp_test_...` | `rzp_live_...` |
| `RAZORPAY_KEY_SECRET` | `secret_test_...` | `secret_live_...` |
| `RAZORPAY_WEBHOOK_SECRET` | `webhook_test_...` | `webhook_live_...` |
| `SUPABASE_SERVICE_ROLE_KEY` | Staging Service Key | Production Service Key |

### Compliance & Gateway Environment Toggles
Currently, gateway settings are managed via manual environment variable switches rather than dynamic database-level feature flags:
* `RAZORPAY_LIVE_MODE` = `true` (forces live signature checks and locks out simulator payment confirmations).
* `NEXT_PUBLIC_PAYMENTS_ENABLED` = `true` (enables live payment creation and routing).

### Verification Checklist
- [ ] `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set for LIVE in the production-beta environment.
- [ ] Test/Sandbox keys are completely absent from the environment configuration.
- [ ] The frontend displays a conspicuous "Beta" badge in the navigation header to alert testers that real money is active.
- [ ] Run `npx tsc --noEmit` and verify that the build compiles with zero errors before deploy.

---

## 3. KYC & Identity Requirements

To comply with PMLA (Prevention of Money Laundering Act) and marketplace trust standards, identity checks must be strictly enforced before financial settlement.

### 3.1 Renter Verification
* **Minimum Checks**: Must have a verified email and a verified phone number registered in their user profile.
* **Loggable KYC**: Renters uploading ID verification documents (Aadhaar, DL) must have files securely uploaded to the private `renter-kyc` Supabase bucket.

### 3.2 Store Owner Verification
* **Mandatory Clearance**: No owner payouts can be authorized unless their application status in `public.owner_kyc_applications` is strictly `APPROVED`.
* **State Sync Trigger**:
  1. Admin approves the application in the Admin KYC dashboard.
  2. The database trigger `sync_kyc_to_profile` fires:
     - Updates `public.user_profiles.kyc_status` to `'APPROVED'`.
     - Updates `public.business_owners.is_verified` to `TRUE`.
  3. If status is `PENDING` or `REJECTED`, the database constraints and server actions block payment splits and payout releases.

### Verification Checklist
- [ ] Admin dashboard correctly retrieves and displays secure, short-lived signed URLs for KYC documents using `getKYCDocumentSignedUrlAction` (bypassing IDOR and bucket restrictions).
- [ ] Verify that changing an owner's KYC status to `REJECTED` or `PENDING` prevents the profile from marking listings as published or receiving payout allocations.
- [ ] Confirm bookings associated with unapproved owners cannot reach `READY_FOR_PAYOUT` status.

---

## 4. Payments & Refunds Flow (Real Money)

GoRentls implements a multi-step escrow model to protect both the renter and owner.

```mermaid
graph TD
    A[Checkout: ADVANCE paid] --> B[Escrow: ADVANCE_HELD]
    B --> C[Owner Accepts Booking]
    C --> D[Handover: FINAL paid]
    D --> E[Escrow: FULL_HELD]
    E --> F[Item Returned]
    F --> G[Escrow: READY_FOR_PAYOUT]
    G --> H[Manual/Auto Payout]
    H --> I[Escrow: PAID_OUT]
```

### 4.1 Step-by-Step Payment Collection
1. **ADVANCE Payment (Checkout)**:
   - Renter pays the advance percentage snapshot (default 20%) plus the security deposit:
     $$\text{ADVANCE\_PAID} = (\text{Rental} + \text{GST} + \text{Platform Fee}) \times \text{advance\_percent\_snapshot} + \text{Security Deposit}$$
   - Escrow status updates to `ADVANCE_HELD`. Booking status becomes `PENDING`.
2. **FINAL Payment (Before Handover)**:
   - Renter pays the remaining portion:
     $$\text{FINAL\_PAID} = (\text{Rental} + \text{GST} + \text{Platform Fee}) \times (1 - \text{advance\_percent\_snapshot})$$
   - Escrow status updates to `FULL_HELD`. Booking status becomes `IN_USE` after owner records handover.

### 4.2 Webhook & Ledger Idempotency
* **Signature Verification**: Every incoming webhook payload must be validated using the `RAZORPAY_WEBHOOK_SECRET` HMAC signature check.
* **Idempotency Guard**: Both `confirmPaymentAction` and the Webhook listener must verify that the `razorpay_payment_id` does not already exist in `public.payments` before updating status or posting to the ledger.

### 4.3 Refund Policy & Logic
Refunds must be processed immediately on booking cancellations:
* **OWNER or SYSTEM Cancellation**: 100% advance rental + 100% security deposit.
* **CUSTOMER Cancellation**:
  - **>72 Hours Before Start**: 100% advance rental + 100% security deposit.
  - **24–72 Hours Before Start**: 50% advance rental + 100% security deposit.
  - **<24 Hours Before Start**: 0% advance rental + 100% security deposit.

#### Refund Execution Sequence:
1. Call Razorpay Refund API with the idempotency header `X-Refund-Idempotency` set to `ref_${bookingId}`.
2. Insert a row in `public.refund_outbox` with status `REFUNDED` (or `PENDING` if API timed out for retry processing).
3. Insert double-entry rows reversing the initial entries in `public.ledger_transactions` for the `RENTER_ESCROW` and `SECURITY_DEPOSIT` accounts.
4. Set `bookings.escrow_status = 'REFUNDED'` and booking status to `CANCELLED`.

### Verification Checklist
- [ ] Test owner cancel on a small live booking (e.g. ₹100) and verify a full refund is routed back to the card/UPI source.
- [ ] Test customer cancel in each time band and verify the refund engine correctly retains the appropriate fee percentage.
- [ ] Validate that all `refund_outbox` statuses and ledger values match the Razorpay merchant dashboard.

---

## 5. Ledger & Escrow Integrity Checks

Every transaction must result in balanced accounting entries in `public.ledger_transactions`.

### 5.1 Escrow State Machine
Verify that bookings progress through expected states:
* **Happy Path**: `PENDING` $\rightarrow$ `ADVANCE_HELD` $\rightarrow$ `FULL_HELD` $\rightarrow$ `READY_FOR_PAYOUT` $\rightarrow$ `PAID_OUT`.
* **Disputed Path**: If a dispute is opened via Renter Dashboard, `bookings.status` immediately changes to `'DISPUTED'` and `bookings.escrow_status` updates to `'ON_HOLD'`, locking all funds.
* **Refunded Path**: Cancellation triggers a transition of `bookings.escrow_status` to `'REFUNDED'`.

### 5.2 Ledger Balances
For any given booking, the net total of the transaction splits must resolve to zero upon final payout or refund:
$$\sum (\text{credits}) - \sum (\text{debits}) = 0$$

### Verification Checklist
- [ ] Run one happy-path transaction end-to-end and execute queries to confirm the ledger nets to 0.
- [ ] Run one cancellation-refund flow and confirm the ledger reverses to 0.
- [ ] Verify that opening a dispute blocks the payout service from transferring funds.

---

## 6. Payouts Strategy (Closed Beta)

To prevent financial exposure during the closed beta, automated RazorpayX routing is **disabled**. All payouts will be handled through a manual verification and settlement process.

### Manual Payout Process
1. **Balance Export**: Every Monday at 10:00 AM IST, the Finance Admin runs the manual payout query in the Appendix (see **SQL 4: Identify Bookings Ready for Manual Payout**) to export all bookings in `READY_FOR_PAYOUT` status with their corresponding `OWNER_ESCROW` net balances.
2. **Identity Match**: Cross-reference the booking's `owner_id` with `owner_kyc_applications` to ensure the owner's status remains `APPROVED`.
3. **Manual Settlement**: Transfer the net payout amount (rental amount + security deposit refund, minus platform fees and GST deductions) to the owner's registered bank account via IMPS/NEFT/UPI.
4. **Database Record**:
   - Insert an entry in `public.payouts` setting `status = 'SUCCESS'`, `rp_payout_id = 'manual_UTR_NUMBER'` (storing the manual bank transaction reference), and recording the transaction details.
   - Post two balancing transactions to `public.ledger_transactions`:
     - Debit `OWNER_ESCROW` (decreases balance).
     - Credit `BANK_SETTLEMENT` (records platform outflow).
   - Update `bookings.escrow_status = 'PAID_OUT'`.

### Verification Checklist
- [ ] Add the following disclaimer to store owner onboarding documents: *"Owner payouts are settled manually every Tuesday. Please allow up to 48 hours for bank clearance."*
- [ ] Designate a primary reviewer and a secondary auditor for weekly payout validation.
- [ ] If RazorpayX is activated in the future, ensure it runs under dry-run logging on staging before live deployment.

---

## 7. Monitoring & Alerting for Beta

Proactive logging is mandatory to catch transaction failures immediately.

### 7.1 Operations to Monitor
* **Edge Logs**: Monitor Next.js edge runtime output for token failures, JWT desync loops, and header spoofing block events.
* **API Calls**: Track all calls made to `/api/payments/webhook` and the outcomes of `confirmPaymentAction`.
* **Database Triggers**: Log any errors raised by trigger functions during status transitions.

### 7.2 Critical Alerts & Thresholds
* **Immediate Alerts (Zero Tolerance)**:
  - Any payment webhook webhook signature/HMAC verification failure.
  - Any webhook processing call that returns a non-2xx status code.
  - Any HTTP `4xx` or `5xx` response returned by Razorpay API calls.
* **Delayed Alerts**:
  - Any row in `public.refund_outbox` with status `PENDING` for more than **30 minutes**.
* **Accounting Audits**:
  - Daily ledger integrity cron runs at **23:00 IST** to scan for ledger imbalances per booking, raising an immediate alert if any discrepancy is found.

### Verification Checklist
- [ ] Set up basic logging (such as Vercel Log Drains or console streaming) for the production-beta project.
- [ ] Verify that a mock payment failure successfully triggers an alert to the designated ops channel.
- [ ] Run a daily integrity check query at 23:00 IST to detect ledger imbalances.

---

## 8. Operational Procedures

Follow these runbook checklists during beta operations:

### 8.1 Before Turning On Live Payments
- [ ] Run a full end-to-end sandbox booking, refund, and dispute flow.
- [ ] Confirm all database migrations are applied and active.
- [ ] Double check that no hardcoded test keys exist in the codebase.
- [ ] Toggle environment variables to enable live payments (`NEXT_PUBLIC_PAYMENTS_ENABLED=true` and `RAZORPAY_LIVE_MODE=true`).

### 8.2 Onboarding a New Beta Store Owner
- [ ] Audit the uploaded documents in the Admin KYC dashboard. Confirm Aadhaar and store documents are legible.
- [ ] Change the application status to `APPROVED`.
- [ ] Create a live dummy listing with a ₹10 price tag. Have a test account book the item, complete the advance payment, verify ledger records, and then trigger a refund to confirm gateway routing.
- [ ] Verify the owner receives the verification notification.

### 8.3 Incident Playbook
* **Systemic Payment Failures**:
  - Immediately toggle `NEXT_PUBLIC_PAYMENTS_ENABLED` to `false` and redeploy.
  - Return a graceful "Maintenance Mode: Payments Temporarily Disabled" alert to renters at checkout.
  - Leave browsing and messaging active.
* **Webhook Processing Failures**:
  - Fix the underlying parser or database bug.
  - Re-trigger failed events from the Razorpay Merchant Dashboard using the webhook retry interface.
* **Refund Failures**:
  - Manually trigger the refund via the Razorpay Merchant Dashboard.
  - Manually update `public.refund_outbox` status to `REFUNDED` and write the corresponding ledger reversal rows.
* **Severe Financial Leak/Attack**:
  - Switch the env variable live key back to test keys (`RAZORPAY_LIVE_MODE=false`) to instantly disable live card captures.
  - Revoke Vercel deployments if necessary.

---

## 9. Exit Criteria: Closed Beta $\rightarrow$ Public Launch

Before removing the "Beta" restrictions and allowing public onboarding, the following quantitative goals must be met:

1. **Transaction Count**: Minimum of **30 completed live bookings** processed end-to-end without ledger discrepancies.
2. **Refund Stability**: Zero unresolved `PENDING` states in the `refund_outbox` older than 24 hours.
3. **Audit Compliance**: Zero ledger discrepancies or double-spending events.
4. **System Stability**: 30 consecutive days of operational beta with zero critical payment gateway issues or unhandled service-level exceptions.
5. **Payout Reconciliation**: At least two complete manual payout cycles completed with verified owner bank deposits matching internal ledger balances.

---

## 10. Appendix: SQL Commands & Snippets

Use these snippets to audit database consistency:

### SQL 1: Verify Ledger Balance per Booking

```sql
-- PREREQUISITE: Ensure public.ledger_transactions.direction column exists 
-- and all rows are fully populated before running this check.
-- Run: SELECT COUNT(*) FROM public.ledger_transactions WHERE direction IS NULL;
-- Expected: 0

SELECT 
    booking_id,
    COALESCE(SUM(amount), 0) AS total_ledger_balance
FROM 
    public.ledger_transactions
GROUP BY 
    booking_id
HAVING 
    SUM(amount) != 0;
```
*(An empty result set indicates that all booking ledgers are perfectly balanced).*

### SQL 2: Find Bookings in Mismatched Escrow States
Lists bookings where payment status is captured but escrow status has not updated, or bookings that are completed but payouts have not been queued.

```sql
SELECT 
    id, 
    status, 
    payment_status, 
    escrow_status,
    total_amount 
FROM 
    public.bookings
WHERE 
    (payment_status = 'CAPTURED' AND escrow_status = 'PENDING')
    OR (status = 'RETURNED' AND escrow_status NOT IN ('READY_FOR_PAYOUT', 'PAID_OUT', 'ON_HOLD'));
```

### SQL 3: Verify Refund Outbox Queue
Identifies stuck refunds that need operational retries or manual intervention.

```sql
SELECT 
    id, 
    booking_id, 
    amount, 
    status, 
    last_error, 
    next_retry_at 
FROM 
    public.refund_outbox
WHERE 
    status = 'PENDING'
ORDER BY 
    created_at DESC;
```

### SQL 4: Identify Bookings Ready for Manual Payout
Identifies bookings that have reached the completed stage, joining listing ownership details to retrieve the correct owner profile name and calculating the net balance in the owner's escrow account.

```sql
-- All bookings ready for manual payout
SELECT
  b.id AS booking_id,
  l.owner_id,
  u.full_name AS owner_name,
  SUM(lt.amount) FILTER (WHERE lt.account = 'OWNER_ESCROW' AND lt.direction = 'CREDIT') -
  SUM(lt.amount) FILTER (WHERE lt.account = 'OWNER_ESCROW' AND lt.direction = 'DEBIT') AS net_owner_escrow_paise
FROM public.bookings b
JOIN public.listings l ON l.id = b.listing_id
JOIN public.ledger_transactions lt ON lt.booking_id = b.id
JOIN public.users u ON u.id = l.owner_id
WHERE b.escrow_status = 'READY_FOR_PAYOUT'
GROUP BY b.id, l.owner_id, u.full_name
HAVING (
  SUM(lt.amount) FILTER (WHERE lt.account = 'OWNER_ESCROW' AND lt.direction = 'CREDIT') -
  SUM(lt.amount) FILTER (WHERE lt.account = 'OWNER_ESCROW' AND lt.direction = 'DEBIT')
) > 0;
```

---

## 11. Beta Renter Communication Policy

This section governs the expectations and guidelines communicated directly to the renters during the closed beta phase.

### 11.1 Key Customer Commitments
* **Refund Timelines**:
  - Renters must be informed that refunds for cancelled bookings target **24–48 hours** for UPI/Net Banking settlements and **5–7 business days** for card-based refunds.
* **Owner Payout Timeline**:
  - Renters and owners must be notified that owner payouts are processed manually and will be credited to the store owners within **7 business days** of successful booking completion.
* **Support Contact Escalation**:
  - If a renter’s refund does not settle within the expected window, they must be instructed to reach out to the dedicated support channel (WhatsApp number defined in `NEXT_PUBLIC_SUPPORT_WHATSAPP` or the platform support email).

### 11.2 Scripted Guidance for Ops
* Ensure that the automatic transactional emails sent upon booking cancellation explicitly specify these timelines to prevent customer inquiry overhead.
* Support teams should have manual access to the Razorpay Dashboard to check transaction refund logs before escalating to engineering.
