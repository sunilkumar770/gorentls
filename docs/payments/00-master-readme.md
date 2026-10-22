# GoRentls Vehicle Payments Engine — Master Architectural Specification

**Document Version:** `1.2.0`  
**Effective Date:** 2026-10-21  
**Classification:** Confidential & Proprietary — Engineering, Legal & Finance  
**Target Domain:** Commercial Motor Vehicle Rentals (Rent-a-Cab Scheme, 1989 / Rent-a-Motor Cycle Scheme, 1997)

---

## 1. Executive Summary & Core Objective

The GoRentls Vehicle Payments Engine provides an immutable, legally certified, double-entry financial accounting and escrow release infrastructure for commercial self-drive vehicle rentals. It eliminates financial leakage and statutory non-compliance by enforcing:

1. **Integer-Paise Arithmetic**: Absolute elimination of floating-point math; all monetary transactions are calculated and recorded in integer paise ($₹1.00 = 100 \text{ paise}$).
2. **Four-Gate Pre-Flight Verification**: Every quote and checkout must satisfy four strict gates: store KYC approval, commercial yellow-on-black registration, active listing status, and payment sub-merchant enablement.
3. **Effective-Dated Statutory Tax Engine**: Dynamic computation of SAC 997311 GST, Section 194-O Income-tax TDS (incorporating PAN-less penalties, ₹5,00,000 Individual/HUF exemptions, and fiscal year catch-up withholding), and Section 52 GST TCS ($0.5\%$).
4. **PostgreSQL Kernel GiST Concurrency Lock**: Physical double-booking prevention using PostgreSQL's `btree_gist` index extension on time ranges (`TSTZRANGE`).
5. **PostgreSQL Double-Entry Balanced Ledger**: Zero-variance debit/credit balancing enforced at database commit time via deferred constraint triggers (`trg_enforce_balanced_ledger_journal`).
6. **Payment Aggregator Escrow Integration**: Strict compliance with RBI Master Directions on Regulation of Payment Aggregators via capture-only Route escrow holds (`on_hold = true`) released only upon verified physical handover ($T_s$).

---

## 2. Eight-Phase Operational Roadmap

```mermaid
flowchart TD
    P0["[Phase 0: Professional Sign-Offs & Statutory Config Freeze]"]
    P1["[Phase 1: Money Utility (Paise), 4-Gate State Machine & Consents]"]
    P2["[Phase 2: Effective-Dated Tax Engine (Sec 194-O TDS & Sec 52 TCS)]"]
    P3["[Phase 3: PostgreSQL Double-Entry Ledger & GiST Double-Booking Lock]"]
    P4["[Phase 4: Payment Aggregator Integration (Capture-Only, Route Escrow Hold)]"]
    P5["[Phase 5: Automated Refunds & Security Deposit Release Mechanism]"]
    P6["[Phase 6: Net Store Settlement Release & Statutory Tax Withholding]"]
    P7["[Phase 7: Controlled 2–5 Store Pilot with Dual-Control Payout Review]"]

    P0 --> P1 --> P2 --> P3 --> P4 --> P5 --> P6 --> P7
```

### The Three Operational Tracks
- **Track A (Statutory & Legal Clearance)**: Phase 0 statutory freeze, formal sign-off register (`14-signoff-register.md`), API contracts (`06-api-contracts.md`), 3-way reconciliation invariant (`11-reconciliation.md`), and security/retention rules (`12-security.md`).
- **Track B (Foundations & Core Engineering)**: Phases 1–3 internal engine development, integer-paise math (`money.ts`), core state machine and tax calculation (`vehiclePaymentsEngine.ts`), database migrations (`20261021000000_vehicle_payments_engine_core.sql`), and golden test verification (`vehicle-payments-golden.test.mjs`, 8/8 PASS).
- **Track C (Gateway Integration & Operations)**: Phases 4–7 live payment rails, timing-safe webhook ingestion, outbox workers, physical handover services, and controlled pilot rollout (`15-launch-runbook.md`).

---

## 3. Mandatory Phase Gates

| Phase Gate | Scope | Hard Invariant |
| :--- | :--- | :--- |
| **Gate 0 (Statutory Freeze)** | Legal, CA & Payment Aggregator | No live settlement payouts or hardcoded rates may be deployed until Chartered Accountant, Legal Counsel, and PA sign off on open items in `14-signoff-register.md`. Default: `ca_approval_status = 'PENDING'`. |
| **Gates 1–3 (Engineering Core)** | Database, Tax & Ledger Engine | All database migrations, GiST exclusion constraints, and balanced ledger triggers must pass automated golden test verification (`node --test vehicle-payments-golden.test.mjs`, 8/8 PASS) before connecting live rails. |
| **Gates 4–6 (Provider & Settlement)**| Payment Aggregator Escrow | Customer funds settle strictly into an RBI-regulated PA Escrow account. Automated settlement releases remain disabled (`SETTLEMENT_PAYOUT_ENABLED = false`) until tax netting is verified in shadow mode. |
| **Gate 7 (Controlled Pilot)** | 2–5 Commercial Stores | Launch with 2 to 5 verified commercial stores under a 14-day manual Dual-Control payout review by Finance and Engineering. |

---

## 4. Documentation Index

1. [`00-master-readme.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/payments/00-master-readme.md): Executive summary, 8-phase roadmap, and architecture guide.
2. [`06-api-contracts.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/payments/06-api-contracts.md): REST & OpenAPI specifications for Quote, Checkout, Webhook, Handover, and Return.
3. [`11-reconciliation.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/payments/11-reconciliation.md): Daily 06:00 IST 3-way financial reconciliation invariant.
4. [`12-security.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/payments/12-security.md): Global kill-switch, PII payload masking, and statutory document retention policies.
5. [`14-signoff-register.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/payments/14-signoff-register.md): Mandatory sign-off register for CA, Legal Counsel, and Payment Aggregator.
6. [`15-launch-runbook.md`](file:///c:/Users/sunil/Downloads/gorentls/docs/payments/15-launch-runbook.md): Controlled pilot execution runbook with dual-control payout protocol.
