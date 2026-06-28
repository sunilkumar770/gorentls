# GoRentls Incident Runbooks — SRE & Operations

This document defines the standard operating procedures (SOPs) for responding to payment gateway failures, ledger imbalances, stuck queues, and webhook anomalies in the serverless GoRentls platform.

---

## 1. Webhook Signature Mismatches `[CRITICAL_ALERT]`
* **Trigger**: Logs show `[CRITICAL_ALERT] Webhook signature verification failed`.
* **Impact**: Payments are not confirmed automatically; bookings stay stuck in `PENDING_PAYMENT` state.
* **Diagnostics**:
  1. Verify the `RAZORPAY_WEBHOOK_SECRET` environment variable in the Vercel dashboard matches the secret configured in the Razorpay Dashboard.
  2. If the secret was recently updated/rotated, verify if the Vercel deployments have been redeployed to pick up the new env variables.
* **Resolution**:
  1. Retrieve the correct webhook secret from the Razorpay Developer console.
  2. Update the environment variable in Vercel.
  3. Replay failed webhooks from the Razorpay Webhook Event log to trigger manual serverless processing.

---

## 2. Stuck Refund Queue
* **Trigger**: Queue Health shows pending/failed refunds older than 2 hours.
* **Diagnostics**:
  * View failed outbox items:
    ```sql
    SELECT * FROM refund_outbox WHERE status = 'FAILED' OR (status = 'PENDING' AND retry_count > 0);
    ```
  * Examine `last_error` to identify API rejections (e.g. insufficient funds in Razorpay merchant balance).
* **Resolution**:
  1. **Insufficient Merchant Balance**: Add funds to the Razorpay account. The cron job will automatically retry on the next run.
  2. **Manual Process**: If the API continues to reject, execute the refund manually via the Razorpay dashboard, then resolve the outbox entry in the database:
     ```sql
     UPDATE refund_outbox
     SET status = 'COMPLETED', notes = 'Refunded manually via gateway panel'
     WHERE id = '<outbox_id>';
     ```

---

## 3. Stuck Payout Queue
* **Trigger**: Queue Health shows pending/failed payouts older than 24 hours.
* **Diagnostics**:
  * View failed payout rows:
    ```sql
    SELECT * FROM payouts WHERE status = 'FAILED' OR (status = 'PENDING' AND created_at < NOW() - INTERVAL '24 hours');
    ```
  * Verify if `fund_account_id` is missing or unverified for the owner.
* **Resolution**:
  1. **Fund Account Issue**: Direct the owner to complete their KYC and verify their bank account details on the onboarding dashboard. Once verified, update the payout row:
     ```sql
     UPDATE payouts
     SET status = 'PENDING', fund_account_id = '<verified_fund_account_id>'
     WHERE id = '<payout_id>';
     ```
  2. The daily `/api/jobs/payout-engine` cron will pick it up and process the bank transfer on the next run.

---

## 4. Ledger Imbalance Alerts `[ALERT_MISMATCH]`
* **Trigger**: Ledger audit system detects an imbalance where debits do not match credits.
* **Critical Diagnosis Queries**:
  * Identify the exact booking with the imbalance:
    ```sql
    SELECT booking_id,
      SUM(CASE WHEN direction = 'DEBIT' THEN amount ELSE 0 END) -
      SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE 0 END) AS imbalance
    FROM ledger_transactions GROUP BY booking_id
    HAVING ABS(
      SUM(CASE WHEN direction = 'DEBIT' THEN amount ELSE 0 END) -
      SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE 0 END)
    ) > 0.01;
    ```
  * Trace transaction history for the booking:
    ```sql
    SELECT * FROM ledger_transactions WHERE booking_id = '<booking_id>' ORDER BY created_at ASC;
    ```
* **Resolution**:
  1. Post a balancing manual entry to correct the discrepancy:
     ```sql
     INSERT INTO ledger_transactions (booking_id, account, direction, amount, description, created_at)
     VALUES ('<booking_id>', '<target_account>', '<DEBIT_OR_CREDIT>', <imbalance_amount>, 'Correction entry posted by admin', NOW());
     ```

---

## 5. Reconciliation Mismatch Resolution
* **Trigger**: Dashboard displays unresolved mismatches in the Reconciliation block.
* **Resolution Steps**:
  1. Navigate to `/admin/operations` and view the alerts feed or reconciliation table.
  2. Cross-reference the mismatch payment ID on the Razorpay Dashboard.
  3. Once resolved, mark the issue as resolved:
     ```sql
     UPDATE payment_reconciliation_issues
     SET resolved_at = NOW(), notes = 'Resolved after confirming status in Razorpay console'
     WHERE id = '<issue_id>';
     ```
