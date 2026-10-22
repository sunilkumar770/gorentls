# GoRentls Vehicle Payments Engine — Daily 3-Way Reconciliation Invariant

**Document Version:** `1.2.0`  
**Execution Schedule:** Daily at 06:00 IST (`00:30 UTC`)  
**Target Window:** $[T-1 \text{ 00:00:00 IST}, T-1 \text{ 23:59:59 IST}]$  
**Alert Priority:** `P0_RECON_MISMATCH`

---

## 1. The Core Reconciliation Invariant

Every morning at 06:00 IST, the automated reconciliation engine executes an immutable three-way cross-verification across:
1. **Gateway Ingestion**: Payment Aggregator (Razorpay) captured transaction settlement files.
2. **PostgreSQL Ledger**: Cumulative journal postings in `public.ledger_postings`.
3. **Application State**: Database order receipts in `public.vehicle_bookings`.

$$\boxed{\text{PA\_Captured\_Paise} = \sum \text{Debit}(\text{PA\_ESCROW\_CLEARING}) = \sum \text{grossCustomerPaymentPaise}}$$

$$\boxed{\text{Net\_Settlement} + \text{TDS\_194O} + \text{TCS\_GST} + \text{Platform\_Fee} = \text{Base\_Rental} + \text{Rental\_GST}}$$

---

## 2. Invariant Breakdown & Zero-Variance Rules

### Invariant 1: External Gateway vs Internal Escrow Inflow
- The sum of all payments marked `captured` in the gateway API for day $T-1$ must equal the sum of debits to account `PA_ESCROW_CLEARING`.
- Any difference $\ne 0 \text{ paise}$ indicates a missed webhook, unacknowledged outbox event, or unauthorized gateway transaction.

### Invariant 2: Booking Gross vs Double-Entry Journal Distribution
- For each booking confirmed on day $T-1$:
  $$\text{grossCustomerPaymentPaise} = \text{baseRentalPaise} + \text{totalRentalGstPaise} + \text{refundableDepositPaise}$$
- Credit postings must balance perfectly:
  $$\text{Debit}(\text{PA\_ESCROW\_CLEARING}) = \text{Credit}(\text{UNEARNED\_RENTAL\_ESCROW}) + \text{Credit}(\text{REFUNDABLE\_DEPOSIT\_ESCROW\_LIABILITY})$$

### Invariant 3: Handover Delivery vs Tax Netting
- Upon physical vehicle delivery ($T_s$), Journal #2 releases unearned escrow:
  $$\text{Debit}(\text{UNEARNED\_RENTAL\_ESCROW}) = \text{Credit}(\text{STORE\_PAYABLE\_NET}) + \text{Credit}(\text{TDS\_194O}) + \text{Credit}(\text{TCS\_GST}) + \text{Credit}(\text{PLATFORM\_FEE})$$
- The sum of credits to `STORE_PAYABLE_NET` plus statutory government withholdings must exactly equal the total rental earnings including GST.

---

## 3. Anomaly Escalation & Automated Hold Protocol

```mermaid
flowchart TD
    CRON["Cron 06:00 IST: Run 3-Way Reconciliation"] --> CHECK{"Any Invariant Variance != 0 paise?"}
    CHECK -- "No (Zero Variance)" --> PASS["Mark Window T-1 RECONCILED"]
    CHECK -- "Yes (Variance Detected)" --> ALERT["Emit P0_RECON_MISMATCH Alert (PagerDuty / Slack)"]
    ALERT --> HOLD["Set Store Status: RECON_MISMATCH_HOLD"]
    HOLD --> BLOCK["Block Automated Route Settlement Releases"]
    BLOCK --> AUDIT["Finance & SRE Review Discrepancy Journal"]
```

1. If any ledger discrepancy $> 0\text{ paise}$ is detected:
   - A `P0_RECON_MISMATCH` alert is immediately dispatched to Engineering and Finance on-call channels.
   - The affected store and booking IDs are placed on `RECON_MISMATCH_HOLD`.
   - The Payment Aggregator payout queue for that store is instantly suspended (`on_hold = true` remains locked).
2. Payouts may only be resumed after manual dual-control sign-off by Finance and Engineering.
