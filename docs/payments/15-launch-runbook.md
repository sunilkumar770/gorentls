# GoRentls Vehicle Payments Engine — Controlled Pilot Launch Runbook (Phase 7)

**Document Version:** `1.2.0`  
**Target Scope:** Controlled 2–5 Store Commercial Pilot  
**Mandatory Enforcement:** Dual-Control Payout Authorization for 14 Days

---

## 1. Pilot Pre-Flight Verification Checklist

Before onboarding any pilot store or vehicle:
- [ ] **Gate 0 Sign-Offs**: All checkboxes in `14-signoff-register.md` signed by CA, Legal Counsel, and Payment Aggregator.
- [ ] **Automated Test Verification**: `node --test vehicle-payments-golden.test.mjs` executed in CI/CD with 8/8 suites passing.
- [ ] **Commercial Vehicle Inspection**:
  - Plate physical style verified as Black plate with Yellow lettering (`BLACK_WITH_YELLOW_COMMERCIAL`).
  - Self-drive commercial insurance without "Hire or Reward" exclusion verified.
  - Fitness certificate, commercial permit, road tax token, and PUC verified with expiry date $> 30\text{ days}$ in the future.
- [ ] **Sub-Merchant Linked Account**: Razorpay Route account activated and verified via Penny-Drop.
- [ ] **Kill Switch & Flag Configuration**:
  - `VEHICLE_PAYMENTS_ENABLED = true` (scoped to pilot store IDs only).
  - `SETTLEMENT_PAYOUT_ENABLED = false` (automated payouts disabled).
  - `AUTO_SETTLEMENT_RELEASE = false` (all payouts require manual dual-control).

---

## 2. Daily Dual-Control Payout Operational Procedure

For the first 14 days of the controlled pilot:

```mermaid
sequenceDiagram
    autonumber
    participant Engine as 06:00 IST Recon Job
    participant Finance as Finance Lead (Reviewer 1)
    participant Eng as Engineering On-Call (Reviewer 2)
    participant PA as Payment Aggregator (Route API)

    Engine->>Finance: Deliver 3-Way Reconciliation Report (Zero Variance)
    Finance->>Finance: Verify Net Settlement = Base + GST - TDS - TCS
    Finance->>Eng: Submit Dual-Control Authorization Token
    Eng->>Eng: Verify No P0 Alerts & No Overlapping GiST Conflicts
    Eng->>PA: Co-sign Daily Route Payout Batch Release (on_hold = false)
    PA-->>Eng: Route Transfers Executed
```

1. **Step 1: Daily Recon Verification (06:00 IST)**
   - Finance verifies that the daily 3-way reconciliation job ran with zero variance across all pilot stores.
   - Confirm: $\text{PA\_Captured} = \text{Ledger\_Debits} = \text{Booking\_Gross}$.
2. **Step 2: Dual-Control Authorization**
   - Reviewer 1 (Finance Lead): Inspects itemized tax withholding schedule (TDS Challan ITNS 281 and TCS GSTR-8 accruals).
   - Reviewer 2 (Engineering On-Call): Verifies that physical handover OTP and DL verification logs exist for all eligible bookings.
   - Both reviewers sign the daily release manifest in the admin compliance console.
3. **Step 3: Route Transfer Execution**
   - The backend dispatches batch release commands to the Payment Aggregator Route API, setting `on_hold = false` for the authorized net settlement amounts.

---

## 3. Emergency Incident & Rollback Triggers

Immediate rollback to `SETTLEMENT_PAYOUT_ENABLED = false` and `PAYMENTS_KILL_SWITCH = true` will occur if:
1. Any transaction exhibits a $> 0\text{ paise}$ reconciliation variance between gateway captured funds and ledger debits.
2. A customer reports vehicle handover failure without an OTP prompt.
3. Any tax withholding calculation deviates from statutory formula by $\ge 1\text{ paise}$.
