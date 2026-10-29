# 05 — Compliance, Tax & Statutory Classification Engine Forensic Review

**Document ID:** GO-RENTLS-COMPL-05  
**Review Type:** Statutory Compliance, Regulatory Architecture & Tax Forensic Evaluation  
**Auditor / Reviewer:** Compliance & Statutory Classification Engine Reviewer (`worker_r5_compliance`)  
**Date of Audit:** October 2026  
**Applicable Statutes & Legal Frameworks:**  
- Central Goods and Services Tax Act 2017 (CGST Act) & Integrated Goods and Services Tax Act 2017 (IGST Act)
- Section 194-O, Income-tax Act 1961 (TDS by Electronic Commerce Operator — amended by Finance (No. 2) Act 2024)
- Section 206AA, Income-tax Act 1961 (Requirement to furnish Permanent Account Number)
- Section 52, CGST Act 2017 (Tax Collection at Source by E-Commerce Operator — Notification No. 15/2024-Central Tax)
- Motor Vehicles Act 1988 & Telangana Motor Vehicles Rules (Rent-a-Cab Scheme 1989 / Rent-a-Motorcycle Scheme 1997)
- Information Technology Act 2000 (Section 79 Intermediary Guidelines and Digital Media Ethics Code Rules 2021)
- Digital Personal Data Protection Act 2023 (DPDP Act 2023, Sections 6 & 8)
- Reserve Bank of India (RBI) Master Directions on Regulation of Payment Aggregators and Payment Gateways (DPSS.CO.PD.No.1810/02.14.008/2019-20)

> [!IMPORTANT]
> **Statutory Disclaimer & CA/Legal Counsel Reservation:**  
> All tax, legal, and regulatory analyses in this forensic review are staff-level architectural and code evaluations. Every statutory interpretation, tax rate, threshold deduction rule, and legal copy item catalogued herein **must be formally confirmed by a qualified Chartered Accountant (CA) or practicing advocate/legal counsel** prior to production deployment.

---

## 1. Executive Summary & Statutory Risk Profile

GoRentls operates as an **Electronic Commerce Operator (ECO)** / digital marketplace intermediary under Indian law. Facilitating peer-to-peer and commercial rentals places heavy statutory obligations on the platform:
1. **Tax Deduction at Source (TDS) under Section 194-O:** Platform must deduct TDS on gross sales/rentals facilitated through its digital platform. As of October 1, 2024 (Finance (No. 2) Act 2024), the standard TDS rate is **0.1% (10 bps)** for sellers who furnish PAN/Aadhaar, with a **₹5,00,000 threshold exemption restricted exclusively to Individuals and HUFs**. If PAN is absent, Section 206AA mandates **5.0% (500 bps)** TDS with zero exemption.
2. **Tax Collection at Source (TCS) under Section 52 of CGST Act:** Platform must collect TCS on net taxable supplies. As of July 10, 2024 (Notification No. 15/2024-Central Tax), the TCS rate is **0.5% (50 bps)** total (0.25% CGST + 0.25% SGST or 0.5% IGST).
3. **Transport Regulatory Moratorium (MVA 1988):** Commercial vehicle leasing without an operator (self-drive) requires a valid Rent-a-Cab Scheme 1989 or Rent-a-Motorcycle Scheme 1997 license. Private non-transport vehicles (white number plates) are strictly illegal to rent commercially.
4. **Digital Personal Data Protection Act 2023 (DPDP Act):** Mandatory unbundled, explicit, affirmative consent for each specific processing purpose (D1–D8), supported by immutable, tamper-proof audit trails. Under Section 6(7), the burden of proof rests entirely on the Data Fiduciary.

### Forensic Audit Risk Scorecard

| Area | Status | Severity | Core Vulnerability |
| :--- | :---: | :---: | :--- |
| **Listing Activation Gate** | Broken | **CRITICAL** | Fails open when feature flag is OFF (default); permanently freezes 100% of approved owners when flag is ON due to schema decoupling. |
| **DPDP Consent Audit Logs** | Broken | **CRITICAL** | API insert attempts pass invalid column names into `owner_consent_logs`, failing on PostgreSQL schema check; 100% of consents are lost. |
| **Classifier Decision Persistence** | Broken | **CRITICAL** | `submit/route.ts` and `action/route.ts` insert legacy segment names rejected by database check constraint; decisions fail silently. |
| **Turnover Tracking (Sec 194-O)** | Non-Compliant | **HIGH** | Cumulative turnover is aggregated per `store_id` rather than PAN-wide, enabling multi-store owners to evade statutory TDS thresholds. |
| **Composition Scheme GST** | Non-Compliant | **HIGH** | Composition taxpayers are permitted to onboard and treated as regular registered sellers, violating Section 10(2)(d) of CGST Act. |
| **Entity-Type Differentiation** | Non-Compliant | **HIGH** | Core classifier ignores entity type; ₹5L TDS exemption is erroneously available to Companies and LLPs. |
| **Vehicle Domain Dissonance** | Conflicted | **HIGH** | Category restrictions ban vehicles in listings, but onboarding wizards and payment engines actively solicit and process vehicles. |
| **Separation of Concerns** | Conflated | **HIGH** | Listing publication is gated on payment collection setup, preventing unmonetized/direct-collection listings. |
| **Multi-State GSTIN Architecture** | Deficient | **MEDIUM** | `store_onboarding_profiles` provides only 1 GSTIN/State column, breaking compliance for multi-location stores across state borders. |
| **Statutory Rates & Citations** | Stale/Hardcoded | **MEDIUM** | Hardcoded 0% vs 18% GST contradictions; stale citations of 1% TDS and 1% TCS throughout documentation and code comments. |
| **Consent Pre-selection** | Non-Compliant | **MEDIUM** | Consents D2, D3, and D4 are auto-selected based on field inputs without affirmative user checkbox action, violating Section 6(1) DPDP Act. |

---

## 2. Classifier Determinism, Rule Versioning & Database Synchronization

### 2.1 Pure Classifier Determinism Evaluation
The core classification logic is housed in [`gorentals-frontend/src/lib/compliance/classifier.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/classifier.ts).
- **Purity:** `deriveOwnerCompliance(facts: OwnerComplianceFacts)` is a pure, synchronous TypeScript function. It accepts input facts and returns an immutable decision object without reading external global variables, performing network/database I/O, or invoking time-dependent routines (`Date.now()`).
- **Determinism:** Given identical `OwnerComplianceFacts`, the function outputs identical `OwnerComplianceDecisionResult` across all runs.
- **Rule Versioning:** Outputs `ruleVersion: COMPLIANCE_RULE_VERSION` (`'owner-compliance-v2'`).
- **Friendly Labels:** Maps internal classifications to user-friendly labels via `getFriendlySegmentLabel()` (e.g., `'Unregistered owner, direct rental collection'`), avoiding leakage of internal technical tags (`TYPE_A`, `TYPE_C`).

### 2.2 Database Immutability & Constraint Synchronization Breakdown

While the pure function is mathematically sound, the **persistence and synchronization layers are broken by severe schema drift**:

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Store Owner
    participant API as /api/owner/onboarding/submit
    participant Engine as deriveOwnerCompliance()
    participant DB as PostgreSQL (owner_compliance_decisions)

    Owner->>API: Submits Onboarding Facts (PAN, GSTIN, Bank, etc.)
    API->>Engine: Evaluates pure facts
    Engine-->>API: Returns segment: "REGISTERED_OWNER_COLLECTS"
    Note over API: Line 354 maps derived segment<br/>to legacy string: "GST_REGISTERED_PROPRIETOR"
    API->>DB: INSERT into owner_compliance_decisions<br/>(derived_segment = "GST_REGISTERED_PROPRIETOR")
    Note over DB: Constraint owner_compliance_decisions_derived_segment_check<br/>permits ONLY 6 domain segments!
    DB-->>API: ERROR: violates check constraint (42703)
    Note over API: Line 501 catches error with console.warn<br/>and returns 200 OK to owner!
    API-->>Owner: { success: true, onboardingStatus: "SUBMITTED" }
    Note over DB: No decision row was inserted!<br/>Owner record is left unclassified in DB.
```

#### Detailed Evidence of Constraint Conflict:
1. Migration [`supabase/migrations/20261008120001_segment_alignment_and_reconciliation.sql#L88-L97`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261008120001_segment_alignment_and_reconciliation.sql#L88-L97) explicitly modified the database CHECK constraint on `owner_compliance_decisions`:
   ```sql
   ALTER TABLE public.owner_compliance_decisions 
       ADD CONSTRAINT owner_compliance_decisions_derived_segment_check 
       CHECK (derived_segment IN (
           'UNREGISTERED_OWNER_COLLECTS',
           'REGISTERED_OWNER_COLLECTS',
           'REGISTERED_PLATFORM_COLLECTS',
           'UNREGISTERED_PLATFORM_COLLECTS',
           'UNSUPPORTED_BY_POLICY',
           'REVIEW_REQUIRED'
       )) NOT VALID;
   ```
2. However, in [`gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L352-L370`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L352-L370), the API server actively transforms the valid domain segment into obsolete strings:
   ```ts
   // Map derived segment to database check constraint values:
   // 'MICRO_INDIVIDUAL' | 'GST_REGISTERED_PROPRIETOR' | 'CORPORATE_ENTERPRISE' | 'EXEMPTED_SUPPLIER' | 'HIGH_RISK'
   let dbSegment: 'MICRO_INDIVIDUAL' | 'GST_REGISTERED_PROPRIETOR' | 'CORPORATE_ENTERPRISE' | 'EXEMPTED_SUPPLIER' | 'HIGH_RISK';
   if (decisionResult.segment.startsWith('REGISTERED')) {
     if (
       facts.legalEntityType === 'PRIVATE_LIMITED' ||
       facts.legalEntityType === 'PUBLIC_LIMITED' ||
       facts.legalEntityType === 'LLP'
     ) {
       dbSegment = 'CORPORATE_ENTERPRISE';
     } else {
       dbSegment = 'GST_REGISTERED_PROPRIETOR';
     }
   } else if (decisionResult.monitoringRisk === 'HIGH' || decisionResult.segment === 'REVIEW_REQUIRED') {
     dbSegment = 'HIGH_RISK';
   } else {
     dbSegment = 'MICRO_INDIVIDUAL';
   }
   ```
3. At line 488, `adminClient.from('owner_compliance_decisions').insert({ ... derived_segment: dbSegment })` executes with `'GST_REGISTERED_PROPRIETOR'`, which **violates the check constraint and fails on every single submission**.
4. The error is silently swallowed at line 502:
   ```ts
   } catch (decisionErr) {
     console.warn('[submit] Compliance decision persistence error:', decisionErr);
   }
   ```
5. An identical defect exists in the admin approval action route [`gorentals-frontend/src/app/api/admin/compliance/[ownerId]/action/route.ts#L138`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/admin/compliance/%5BownerId%5D/action/route.ts#L138):
   ```ts
   const derivedSegment = prevDecision?.derived_segment || 'MICRO_INDIVIDUAL';
   ```
   If no previous decision exists, the admin action attempts to insert `'MICRO_INDIVIDUAL'` and crashes with a 500 error.

---

## 3. GST Segment Matrix & Status Permutations

### 3.1 Status Matrix Coverage Analysis

The GoRentls compliance architecture recognizes three distinct status dimensions:
1. **Declared GST Status (`DeclaredGstStatus`):** The initial declaration provided by the owner.
2. **Effective GST Status (`EffectiveGstStatus`):** Backend verified status derived from GSTIN verification and turnover thresholds.
3. **Derived Segment (`DerivedSegment`):** Final operational segment combining GST status, payment settlement model, and policy flags.

| Declared GST Status | Verification State | Turnover Scope | Effective GST Status | Payment Model | Derived Segment | Legacy Tag |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `UNREGISTERED` | N/A | Below ₹20L & PAN confirmed | `UNREGISTERED_ELIGIBLE` | `OWNER_COLLECTS` | `UNREGISTERED_OWNER_COLLECTS` | `TYPE_A` |
| `UNREGISTERED` | N/A | Below ₹20L & PAN confirmed | `UNREGISTERED_ELIGIBLE` | `GORENTLS_COLLECTS` (Flag OFF) | `UNSUPPORTED_BY_POLICY` | `NONE` |
| `UNREGISTERED` | N/A | Below ₹20L & PAN confirmed | `UNREGISTERED_ELIGIBLE` | `GORENTLS_COLLECTS` (Flag ON) | `UNREGISTERED_PLATFORM_COLLECTS` | `NONE` |
| `UNREGISTERED` | N/A | Missing PAN scope / Incomplete | `UNREGISTERED_DECLARED` | Any | `REVIEW_REQUIRED` | `REVIEW_REQUIRED` |
| `REGISTERED` | Active & Verified | N/A | `REGISTERED_ACTIVE` | `OWNER_COLLECTS` | `REGISTERED_OWNER_COLLECTS` | `TYPE_B` |
| `REGISTERED` | Active & Verified | All 5 prerequisites met | `REGISTERED_ACTIVE` | `GORENTLS_COLLECTS` | `REGISTERED_PLATFORM_COLLECTS` | `TYPE_C` |
| `REGISTERED` | Active & Verified | Prerequisites missing | `REGISTERED_ACTIVE` | `GORENTLS_COLLECTS` | `REVIEW_REQUIRED` | `REVIEW_REQUIRED` |
| `REGISTERED` | Inactive | N/A | `REGISTERED_INACTIVE` | Any | `REVIEW_REQUIRED` | `REVIEW_REQUIRED` |
| `REGISTERED` | Pending / Manual Review | N/A | `REGISTERED_PENDING_VERIFICATION` | Any | `REVIEW_REQUIRED` | `REVIEW_REQUIRED` |
| `REGISTRATION_PENDING` | Confirmed Application | N/A | `REGISTRATION_PENDING` | Any | `REVIEW_REQUIRED` | `REVIEW_REQUIRED` |
| `UNSURE` | Unconfirmed | N/A | `REVIEW_REQUIRED` | Any | `REVIEW_REQUIRED` | `REVIEW_REQUIRED` |

### 3.2 Statutory Deficiencies in GST Coverage

1. **Omission of Composition Scheme Restrictions (Section 10(2)(d), CGST Act):**  
   Under Section 10(2)(d) of the CGST Act 2017, registered persons supplying services are **ineligible for the composition levy if they supply services through an electronic commerce operator** who is required to collect tax at source under Section 52.  
   Furthermore, composition taxpayers cannot collect GST from customers (Rule 5 of CGST Rules) and cannot claim Input Tax Credit (ITC).  
   In [`gorentals-frontend/src/lib/compliance/classifier.ts#L42-L68`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/classifier.ts#L42-L68), `deriveEffectiveGstStatus` **does not check `reg.taxRegime === 'COMPOSITION'`**. A composition dealer with a verified GSTIN is classified as `REGISTERED_ACTIVE`, allowing them to activate platform-collected rental listings. This creates direct statutory exposure for GoRentls under Section 122(1)(vii) of the CGST Act.
2. **Lack of Distinct `SUSPENDED` and `CANCELLED` Handling:**  
   Under Section 29 of the CGST Act read with Rule 21A, a suspended GSTIN is prohibited from making any taxable supply or issuing tax invoices. The classifier lumps suspended GSTINs into `REGISTERED_INACTIVE`. The system lacks a dedicated webhook or polling mechanism to detect GSTIN suspension or cancellation in real-time.
3. **Schema Vocabulary Divergence:**  
   `store_onboarding_profiles.tax_status` in migration `20261022140000` defines 8 statuses:
   `('GST_UNREGISTERED_DECLARED', 'GST_UNREGISTERED_VERIFIED', 'GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE', 'GST_REGISTRATION_PENDING', 'GST_SUSPENDED', 'GST_CANCELLED', 'GST_REVIEW_REQUIRED')`.  
   These 8 values do not match `EffectiveGstStatus` in `types.ts` (7 values) or `DerivedSegment` (6 values). There is no automated bridge between the store onboarding table and the compliance classifier.

---

## 4. Entity Type Handling & TDS/TCS Withholding Under Section 194-O / 52

### 4.1 Section 194-O Entity Type Differentiation

Under Section 194-O of the Income-tax Act 1961:
- **Individual or HUF:** TDS is deductible at **0.1%** (amended from 1% effective Oct 1, 2024) ONLY IF gross amount of sales/services during the financial year exceeds **₹5,00,000**, AND the person has furnished their PAN or Aadhaar (Section 194-O(2)).
- **Company / LLP / Partnership Firm / AOP / BOI:** The ₹5,00,000 threshold **does NOT apply**. TDS must be deducted at **0.1% on the very first rupee** of transaction value.
- **Absence of PAN / Aadhaar:** Under Section 206AA(1) proviso, TDS must be deducted at **5.0% (500 bps)** from Rupee 1, irrespective of entity type or turnover.

```mermaid
flowchart TD
    Start["Booking Settled for Store"] --> CheckPAN{"PAN / Aadhaar Furnished?"}
    
    CheckPAN -- "NO" --> TDS5["Apply Section 206AA:<br>5.0% TDS from Rupee 1 (No Threshold)"]
    
    CheckPAN -- "YES" --> CheckEntity{"Entity Type = INDIVIDUAL or HUF?"}
    
    CheckEntity -- "YES" --> CheckThresh{"PAN Cumulative Gross > ₹5,00,000?"}
    CheckThresh -- "NO" --> TDS0["0% TDS (Exempt under Sec 194-O(2))"]
    CheckThresh -- "YES (Crossed)" --> TDSCatch["0.1% Standard TDS + Catch-up on prior ₹5L<br>(CBDT Circular 17/2020)"]
    
    CheckEntity -- "NO (Company/LLP/Firm)" --> TDS01["0.1% Standard TDS from Rupee 1<br>(Threshold Exemption Ineligible)"]
```

### 4.2 Code Reality vs Statutory Mandate

1. **In `classifier.ts`:**  
   `facts.legalEntityType` is declared in `types.ts#L127`, but **never evaluated in `deriveOwnerCompliance`**. The classifier completely fails to differentiate between an individual freelancer renting a camera and a private limited fleet enterprise for statutory monitoring.
2. **In `vehiclePaymentsEngine.ts`:**  
   [`gorentals-frontend/src/lib/payments/vehiclePaymentsEngine.ts#L67-L93`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/payments/vehiclePaymentsEngine.ts#L67-L93) contains a mathematically rigorous implementation of Section 194-O:
   ```ts
   const isIndividualOrHuf = store.entityType === 'INDIVIDUAL' || store.entityType === 'HUF';
   const hasTaxId = store.panFurnished || store.aadhaarFurnished;
   ...
   if (!hasTaxId) {
     const targetCumulativeTds = roundHalfUpPaise(updatedCumulativeGrossPaiseFy * config.tdsNoPanRateBps, 10000);
     incomeTaxTdsPaise = Math.max(0, targetCumulativeTds - store.netTdsDeductedPaiseFy);
   } else if (isIndividualOrHuf && updatedCumulativeGrossPaiseFy <= config.individualHufThresholdPaise) {
     incomeTaxTdsPaise = 0;
   } else {
     if (isIndividualOrHuf && store.cumulativeGrossPaiseFy <= config.individualHufThresholdPaise) {
       tdsCatchUpApplied = true;
     }
     const targetCumulativeTds = roundHalfUpPaise(updatedCumulativeGrossPaiseFy * config.tdsStandardRateBps, 10000);
     incomeTaxTdsPaise = Math.max(0, targetCumulativeTds - store.netTdsDeductedPaiseFy);
   }
   ```
   **The Critical Defect:** This logic is **isolated exclusively to `vehiclePaymentsEngine.ts`** and operates only on the `vehicle_bookings` table. It is **completely disconnected** from standard equipment bookings (`bookings` table) and Razorpay webhook settlements ([`src/app/api/webhooks/razorpay/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/webhooks/razorpay/route.ts)).

---

## 5. PAN-GSTIN Verification, State Code Prefix & Multi-State Architecture

### 5.1 PAN & GSTIN Structural Validation Integrity

| Validation Gate | Implementation Location | Method / Logic | Compliance Assessment |
| :--- | :--- | :--- | :--- |
| **PAN Format Regex** | [`schemas.ts#L49-L53`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/schemas.ts#L49-L53) | `^[A-Z]{5}[0-9]{4}[A-Z]{1}$` | Compliant |
| **PAN 4th Character (Entity)** | [`storeOnboardingValidator.ts#L121-L151`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/storeOnboardingValidator.ts#L121-L151) | `P`=Individual, `C`=Company, `F`=Firm/LLP, `H`=HUF | Compliant |
| **GSTIN Format Regex** | [`gstin.ts#L4`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gstin.ts#L4) | `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$` | Compliant |
| **GSTIN Mod 36 Checksum** | [`gstin.ts#L89-L114`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gstin.ts#L89-L114) | ISO/IEC 7064 Mod 36,36 equivalent alternating weights (1, 2) | Compliant |
| **GSTIN Embedded PAN** | [`gstin.ts#L203`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gstin.ts#L203) & DB constraint | Characters 3-12 (`substring(gstin, 2, 12)`) === `panNumber` | Compliant |
| **State Code Consistency** | [`gstin.ts#L10-L49`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gstin.ts#L10-L49) | Full 37 States & UTs mapping table (`01` to `97`) | Compliant |
| **DB Constraint Enforcement** | Migration `20261022140000#L51-L54` | `chk_gstin_matches_pan_and_state` | Compliant |

### 5.2 Multi-State Architecture Trap for Multi-Location Stores

A critical architectural flaw exists in the newly landed `store_onboarding_profiles` schema:
- In migration [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L31-L32`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L31-L32):
  ```sql
  state_code TEXT NOT NULL CHECK (state_code ~ '^[0-9]{2}$'),
  gstin TEXT CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  ```
- The table stores **exactly one state code and one GSTIN per store**.
- Under Section 22 and Section 25 of the CGST Act, a supplier must obtain a distinct GST registration in **every State or Union Territory** from where they make taxable supplies.
- In [`gorentals-frontend/src/lib/compliance/gates.ts#L206-L222`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts#L206-L222), the listing activation gate enforces:
  ```ts
  const stateRegistration = (gstRegistrations || []).find(
    (g) => g.state_code === stateCode && g.verification_status === 'VERIFIED'
  );
  if (!stateRegistration) {
    return {
      allowed: false,
      reason: `Owner is registered under GST but has no active verified GSTIN for listing state ${stateCode}`,
  ```
- **The Defect:** If a rental store owner based in Hyderabad (State `36`) opens a branch in Bangalore (State `29`), they have no mechanism in the onboarding wizard or `store_onboarding_profiles` to register their Karnataka GSTIN (`29...`). When they create a listing located in Bangalore, the activation gate evaluates against their single Telangana GSTIN and **permanently blocks the listing**.

---

## 6. Turnover Tracking & Statutory Threshold Alerting

### 6.1 PAN-Wide Turnover Evasion Hazard

Under Section 194-O(2) of the Income-tax Act, the ₹5,00,000 threshold applies to the **aggregate gross amount of sales or services of an individual or HUF across all their digital storefronts in a financial year**.

In migration [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L61-L69`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L61-L69):
```sql
CREATE TABLE IF NOT EXISTS public.store_fy_tax_accumulators (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL,
    financial_year VARCHAR(10) NOT NULL, -- e.g. '2026-27'
    cumulative_gross_paise_fy BIGINT NOT NULL DEFAULT 0 CHECK (cumulative_gross_paise_fy >= 0),
    net_tds_deducted_paise_fy BIGINT NOT NULL DEFAULT 0 CHECK (net_tds_deducted_paise_fy >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_store_fy UNIQUE (store_id, financial_year)
);
```

#### Evasion Vulnerability Demonstration:
1. Seller "Ramesh Kumar" (PAN: `ABCDE1234F`, Individual) registers **Store A** (Camera Gear) and **Store B** (Audio Equipment) under the same user ID/PAN.
2. In FY 2026–27:
   - Store A achieves gross sales of ₹4,00,000 (40,000,000 paise). Accumulator for `store_id_A` = ₹4,00,000 < ₹5,00,000. **TDS deducted = ₹0**.
   - Store B achieves gross sales of ₹4,00,000 (40,000,000 paise). Accumulator for `store_id_B` = ₹4,00,000 < ₹5,00,000. **TDS deducted = ₹0**.
3. **Statutory Reality:** Total turnover for Ramesh Kumar across GoRentls is ₹8,00,000. The ₹5L exemption was breached at ₹5,00,001. GoRentls was statutorily required to deduct 0.1% TDS on the remaining ₹3,00,000 (plus catch-up).
4. **Statutory Liability for GoRentls:** Under Section 201(1) of the Income-tax Act, GoRentls will be deemed an **"assessee in default"**, liable to pay the unwithheld tax along with mandatory interest at 1% per month under Section 201(1A) and penalty under Section 271C.

### 6.2 Absence of Real-Time Statutory Threshold Alerting

The codebase contains **zero alerting mechanisms** for statutory threshold crossing:
- When an unregistered owner approaches ₹20,00,000 (₹10,00,000 in Special Category States) in aggregate turnover, Section 22 of the CGST Act mandates GST registration within 30 days. No notification or webhook is triggered.
- When an individual seller approaches ₹5,00,000 in turnover, no proactive alert warns them that statutory TDS withholding will commence on subsequent payouts.

---

## 7. Vehicle Regulatory Moratorium & Compliance Gates

### 7.1 The Great Architectural Paradox

The GoRentls codebase exhibits a profound structural contradiction between two competing product mandates:

```
[BANNED & SCRUBBED]                                     [ACTIVE CODE & NEW FEATURES]
Migration 20261013143000                                StoreOnboardingWizard.tsx (Oct 22, 2026)
"Scrub legacy vehicle listings... platform operates     Prompts for COMMERCIAL_VEHICLES & BOTH;
strictly as Equipment Marketplace"                      Collects Rent-a-Cab licence numbers.
       ▲                                                       │
       │                        VS                             ▼
Listings API (owner/listings/route.ts)                  VehiclePaymentsEngine.ts (Oct 21, 2026)
"Only Cameras & Event Equipment listings                Tracks A, B, C: fuel deposits, kilometer rates,
are allowed... Vehicles restricted"                     GiST exclusion locks on vehicle_bookings.
```

1. **The Regulatory Moratorium (Equipment-Only):**
   - Migration [`supabase/migrations/20261013143000_scrub_legacy_vehicle_listings.sql`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261013143000_scrub_legacy_vehicle_listings.sql) explicitly archived and unpublished all vehicle listings across the platform to avoid criminal penalties under the Telangana Motor Vehicles Rules.
   - [`src/app/api/owner/listings/route.ts#L164`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/route.ts#L164) enforces `const ALLOWED_CATEGORIES = ['cameras', 'events'];`.
   - [`src/app/api/owner/listings/[id]/publish/route.ts#L62-L72`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/%5Bid%5D/publish/route.ts#L62-L72) rejects publishing with: *"Vehicle listings cannot be activated pending Telangana transport regulatory clearance."*
2. **The Active Infrastructure (Vehicles Live in Code):**
   - Onboarding Wizard [`StoreOnboardingWizard.tsx#L532-L568`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L532-L568) explicitly prompts users:
     `Commercial Vehicle Fleet (Rent-a-Cab / Rent-a-Motorcycle)` and requires entering `rentACabOrMotorcycleLicenceNumber` and expiry.
   - Migration [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql) created dedicated vehicle payment tables (`vehicle_bookings`, `tax_rule_configs`, GiST exclusion constraints).
   - Constants [`src/constants/index.ts#L1-L6`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/constants/index.ts#L1-L6) still advertises `cars` and `bikes`.

### 7.2 Missing Vehicle Compliance Gates

If the platform intends to lift the vehicle moratorium, the following mandatory statutory gates are **completely missing from the listing and booking validation engines**:

1. **Private (White-Plate) Vehicle Rejection Gate:**  
   Under Section 66 of the Motor Vehicles Act 1988, using a private motor vehicle for commercial hire without a transport permit is a punishable offence. The listing creation schema ([`src/app/api/owner/listings/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/route.ts)) contains **zero fields for vehicle registration number, commercial plate color, or RC verification**.
2. **Operator License Expiry Gate for Published Listings:**  
   While `storeOnboardingValidator.ts` validates that `rentACabOrMotorcycleLicenceExpiryIso` is in the future at onboarding time, **no cron or database trigger exists to unpublish vehicle listings if the operator license expires** during the listing lifecycle.
3. **Mandatory Commercial Fleet Insurance & Fitness Verification:**  
   Transport vehicles require annual Fitness Certificates (Section 56, MVA) and Commercial Third-Party & Passenger Liability Insurance (Section 146, MVA). Zero document upload or automated verification exists for vehicle fitness or commercial insurance.
4. **Chauffeur Service Exclusion Gate:**  
   Rent-a-Cab Scheme 1989 licenses apply strictly to self-drive vehicle hire. Providing a driver without a Contract Carriage / Taxi permit violates state permit conditions. The booking and listing schemas contain no disclaimer or restriction preventing owners from offering chauffeur-driven services.

---

## 8. Separation of Concerns Across the 5 Lifecycle Gates

A compliant rental marketplace must enforce **strict independence and sequential integrity** across 5 distinct operational gates:

```mermaid
flowchart LR
    G1["Gate 1: Owner KYC<br>(PAN, Identity, DPDP)"] --> G2["Gate 2: Vehicle Eligibility<br>(Commercial RC, Permit, Insurance)"]
    G2 --> G3["Gate 3: Listing Publication<br>(Marketplace Visibility)"]
    G3 --> G4["Gate 4: Payment Enablement<br>(Bank Vaulted, Razorpay Route)"]
    G4 --> G5["Gate 5: Booking Clearance<br>(Overlapping Locks, Escrow Hold)"]
```

### Forensic Audit of Separation of Concerns:

| Gate | Target Domain | Current System Implementation | Conflation / Breach Identified |
| :--- | :--- | :--- | :--- |
| **Gate 1: Owner KYC** | Identity & Legal Entity | `owner_kyc_applications`, `store_onboarding_profiles` | **Broken:** Admin approval (`verifyUserKYCAction`) approves `owner_kyc_applications` but fails to update `owner_accounts` or `owner_compliance_decisions`. |
| **Gate 2: Vehicle Eligibility** | Vehicle Permits & RC | Completely missing at vehicle level | **Bypassed:** Relies solely on store-level operator licence text field; no vehicle RC verification. |
| **Gate 3: Listing Publication** | Marketplace Search Index | `evaluateListingActivationGate()` in `gates.ts` | **Conflated:** Gate blocks listing publication if bank account or payment provider account is missing, conflating listing publication with payment enablement. |
| **Gate 4: Payment Enablement** | Payouts & Settlement | `store_onboarding_profiles.payment_status = 'PAYMENT_DISABLED'` | **Compliant:** Successfully locked at database schema level by default. |
| **Gate 5: Booking Clearance** | Checkout & Reservation | `evaluateCheckoutGate()` & GiST exclusion lock | **Decoupled:** Protected by PostgreSQL GiST exclusion lock `no_overlapping_vehicle_bookings`. |

---

## 9. Statutory Hardcoding vs Effective-Dated Configuration & Stale Citations

### 9.1 Hardcoded Values Inventory

| File Citation | Line Numbers | Hardcoded Value | Statutory Context & Defect |
| :--- | :--- | :--- | :--- |
| [`pricing.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/pricing.ts#L9-L13) | Lines 9–13 | `GST_RATE: 0.00`, `PLATFORM_FEE_RATE: 0.05` | Hardcodes 0% GST and 5% fee; ignores category-specific rates (e.g. 18% on camera rentals, 18%–28% on vehicles). |
| [`invoicing.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts#L41-L42) | Lines 41–42 | `platformFee * 0.18 * 100` | Hardcodes 18% GST on platform fee in application logic instead of fetching from tax rule config. |
| [`classifier.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/classifier.ts#L17) | Line 17 | `STATUTORY_TURNOVER_THRESHOLD_INR = 2_000_000` | Hardcodes ₹20 Lakhs; ignores ₹10 Lakh statutory threshold for Special Category States (Section 22(1), CGST Act). |
| [`vehiclePaymentsEngine.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/payments/vehiclePaymentsEngine.ts#L39) | Line 39 | `SAC 997311` | Cites SAC code in code comment without database table linkage for SAC-level GST rate lookups. |

### 9.2 Stale Statutory Citations in Codebase & Documentation

1. **Stale Section 194-O TDS Rate (1% vs 0.1%):**  
   Multiple documentation files (including the draft of this review) state:  
   *"Platform must deduct 1% TDS on gross sales/rentals if seller turnover exceeds ₹5,00,000"*.  
   **Statutory Correction:** The Finance (No. 2) Act 2024 amended Section 194-O(1) with effect from **October 1, 2024**, reducing the statutory TDS rate from **1% to 0.1%**.
2. **Stale Section 52 GST TCS Rate (1% vs 0.5%):**  
   Legacy comments cite 1% TCS (0.5% CGST + 0.5% SGST).  
   **Statutory Correction:** Notification No. 15/2024-Central Tax (effective **July 10, 2024**) reduced the TCS rate to **0.5% total** (0.25% CGST + 0.25% SGST, or 0.5% IGST).

### 9.3 Evaluation of Effective-Dated Configuration

- Migration [`20261021000000_vehicle_payments_engine_core.sql#L21-L35`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L21-L35) created `tax_rule_configs` with `effective_from` and `effective_to` fields, representing an exemplary pattern.
- **Defect:** `tax_rule_configs` is utilized **only** by `vehiclePaymentsEngine.ts`. The main frontend pricing engine (`pricing.ts`), invoice generation (`invoicing.ts`), and compliance classifier (`classifier.ts`) **do not read `tax_rule_configs`**. They remain entirely dependent on hardcoded constants.

---

## 10. Statutory Consent Logging & DPDP Act 2023 Compliance

### 10.1 The Catastrophic Consent Logging Failure

Under Section 6(7) of the Digital Personal Data Protection Act 2023:
> *"The Data Fiduciary shall bear the burden of proving that notice was given and consent was given in accordance with this Act."*

The platform's consent logging pipeline suffers from a **fatal schema mismatch bug that causes 100% of consent records to be dropped**:

```mermaid
flowchart TD
    API["API Route: submit/route.ts (Lines 122-132)"] -->|Inserts Object with Keys:<br>owner_user_id, store_id, consent_version,<br>consent_type, consented, consent_hash,<br>ip_address_hash, user_agent_hash, consented_at| PG["PostgreSQL Table: owner_consent_logs<br>(Defined in Migration 20261022140000)"]
    
    PG -->|ERROR: column 'consent_type' of relation<br>'owner_consent_logs' does not exist| Fail["Insert Rejected by Database"]
    
    Fail --> Catch["API catches error with console.warn (Line 134):<br>'Warning recording consent log'"]
    Catch --> OK["Returns HTTP 200 OK to User<br>Zero Consents Saved to Database!"]
```

#### Grounded Code Proof:
In [`gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L109-L137`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L109-L137):
```ts
const consentEntries = [
  { type: 'D1_BUSINESS_IDENTITY', consented: body.consents.d1BusinessIdentity },
  { type: 'D2_GST_UNREGISTERED', consented: body.consents.d2GstUnregistered },
  ...
];

for (const entry of consentEntries) {
  try {
    await adminClient.from('owner_consent_logs').insert({
      owner_user_id: context.ownerId,
      store_id: storeId,
      consent_version: body.consents.consentVersion || 'v1.0-2026-10-22',
      consent_type: entry.type,        // <-- DOES NOT EXIST IN TABLE
      consented: Boolean(entry.consented), // <-- DOES NOT EXIST IN TABLE
      consent_hash: body.consents.consentSha256Hash || 'sha256-verified', // <-- DOES NOT EXIST
      ip_address_hash: ipHash,         // <-- DOES NOT EXIST
      user_agent_hash: uaHash,         // <-- DOES NOT EXIST
      consented_at: nowIso,            // <-- DOES NOT EXIST
    });
  } catch (cErr) {
    console.warn('[submit:consent_logs] Warning recording consent log:', entry.type, cErr);
  }
}
```
Contrast this with the actual table definition in [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126):
```sql
CREATE TABLE IF NOT EXISTS public.owner_consent_logs (
  consent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID REFERENCES public.store_onboarding_profiles(store_id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL,
  consent_version TEXT NOT NULL DEFAULT 'v1.0-2026-10-22',
  d1_business_identity BOOLEAN NOT NULL DEFAULT false,
  d2_gst_unregistered BOOLEAN NOT NULL DEFAULT false,
  d3_gst_registered BOOLEAN NOT NULL DEFAULT false,
  d4_commercial_vehicle_compliance BOOLEAN NOT NULL DEFAULT false,
  d5_payment_and_tds_authorisation BOOLEAN NOT NULL DEFAULT false,
  d6_marketplace_intermediary_role BOOLEAN NOT NULL DEFAULT false,
  d7_refund_and_damage_rules BOOLEAN NOT NULL DEFAULT false,
  d8_dpdp_privacy_notice_unbundled BOOLEAN NOT NULL DEFAULT false,
  consent_sha256_hash TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```
**Conclusion:** The table is designed to store **one wide row** per submission with boolean columns (`d1_business_identity`, etc.). The API attempts to insert **8 normalized rows** with columns (`consent_type`, `consented`) that do not exist.  
**Result:** In production, `owner_consent_logs` is completely empty. GoRentls cannot substantiate compliance with the DPDP Act in a regulatory audit.

### 10.2 Absence of Append-Only Trigger Guard
Unlike `owner_consents` (which has `trg_guard_append_only_consents` executing `private.enforce_append_only()`), `owner_consent_logs` **has no database trigger preventing UPDATE or DELETE**. Rows can be modified or deleted without raising an exception, violating the audit trail immutability requirement.

---

## 11. UI Legal & Tax Copy Catalogue (`needs CA or lawyer confirmation`)

Every user-facing statement making a statutory, tax, or legal claim has been extracted from the codebase and tagged below:

| UI / File Location | Verbatim User-Facing Text | Applicable Statute / Area | Statutory Risk & Action Needed |
| :--- | :--- | :--- | :--- |
| [`StoreOnboardingWizard.tsx#L285`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L285) | *"Compliant with Indian IT Act, GSTN, and Digital Personal Data Protection Act, 2023."* | IT Act 2000, CGST Act, DPDP Act | `needs CA or lawyer confirmation`: Blanket compliance claim exposes platform to deceptive trade practice claims if consents or GST checks fail. |
| [`StoreOnboardingWizard.tsx#L514-L516`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L514-L516) | *"GST Composition Scheme"* | Section 10(2)(d), CGST Act 2017 | `needs CA or lawyer confirmation`: Composition service suppliers are statutorily prohibited from operating via an ECO; option must be removed or strictly gated. |
| [`StoreOnboardingWizard.tsx#L579`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L579) | *"Direct Payout Routing Escrow Vault"* | RBI Payment Aggregator Guidelines | `needs CA or lawyer confirmation`: Use of term "Escrow" implies RBI Trustee/Nodal account regulation. Must verify if Razorpay Route arrangement qualifies as escrow under RBI guidelines. |
| [`StoreOnboardingWizard.tsx#L638`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L638) | *"Under India's Digital Personal Data Protection Act, 2023 (DPDP Act), consents must be unbundled, explicit, and revocable. We never store raw Aadhaar numbers."* | Section 6, DPDP Act 2023 | `needs CA or lawyer confirmation`: Accurate legal summary, but mechanism for consent revocation is missing in the dashboard. |
| [`StoreOnboardingWizard.tsx#L646`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L646) | *"D1: Business Identity & Legal Authority — I declare that all business names, PAN, and identity details provided belong to my authorized entity."* | Section 7, DPDP Act / Contract Act | `needs CA or lawyer confirmation`: Wording acceptable; requires confirmation on binding authority for corporate officers. |
| [`StoreOnboardingWizard.tsx#L651`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L651) | *"D5: Payout Routing & Statutory Tax Withholding — I authorize GoRentls to route automated escrow disbursements and withhold statutory TDS/TCS where applicable."* | Section 194-O, IT Act & Sec 52, CGST Act | `needs CA or lawyer confirmation`: Statutory withholding authorization must explicitly reference Section 194-O and Section 52. |
| [`StoreOnboardingWizard.tsx#L656`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L656) | *"D6: Marketplace Intermediary Recognition — I acknowledge that GoRentls operates as an intermediary marketplace platform under Section 79 of the IT Act, 2000."* | Section 79, IT Act 2000 & 2021 Rules | `needs CA or lawyer confirmation`: Crucial for safe-harbour protection. Must be confirmed against current Intermediary Guidelines. |
| [`StoreOnboardingWizard.tsx#L661`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L661) | *"D7: Cancellation & Security Deposit Dispute Rules — I agree to abide by GoRentls automated cancellation refund tiers (48h/24h) and 7-day damage arbitration rules."* | Consumer Protection (E-Commerce) Rules 2020 | `needs CA or lawyer confirmation`: Must confirm whether 7-day unilateral arbitration clause is enforceable under the Arbitration and Conciliation Act 1996. |
| [`StoreOnboardingWizard.tsx#L666`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L666) | *"D8: DPDP Act 2023 Privacy Notice & Document Security — I consent to the encrypted verification of uploaded KYC documents stored in private buckets without raw Aadhaar storage."* | Sections 6 & 8, DPDP Act 2023 | `needs CA or lawyer confirmation`: Notice must link to the full privacy notice containing Data Fiduciary identity and grievance officer details. |
| [`terms/page.tsx#L16`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/terms/page.tsx#L16) | *"GoRentls... is not a party to the rental transaction itself — we provide the platform and escrow services only."* | RBI PA/PG Master Directions & Contract Act | `needs CA or lawyer confirmation`: Advertising "escrow services" without an RBI license may violate Section 4 of the Payment and Settlement Systems Act 2007. |
| [`terms/page.tsx#L32`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/terms/page.tsx#L32) | *"Platform fees are non-refundable once a booking is confirmed by the owner."* | Consumer Protection Act 2019 (Unfair Contract Terms) | `needs CA or lawyer confirmation`: Non-refundable fee clause on cancellations where owner defaults may be challenged as an unfair contract term. |
| [`terms/page.tsx#L40`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/terms/page.tsx#L40) | *"Our liability is limited to the total fees paid by you in the 12 months preceding the claim."* | Section 73, Indian Contract Act 1872 | `needs CA or lawyer confirmation`: Standard limitation of liability clause; requires confirmation under Indian contract jurisprudence. |
| [`privacy/page.tsx#L9-L38`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/privacy/page.tsx#L9-L38) | Entire Privacy Policy document | Section 5 & Section 8, DPDP Act 2023 | `needs CA or lawyer confirmation`: Current privacy policy omits mandatory statutory disclosures: Data Fiduciary contact, Grievance Officer, right to withdraw, right to nominate, Data Protection Board redressal. |

---

## 12. Exhaustive Decision-Table Test Matrix

The following comprehensive matrix details the statutory and operational outcomes for all permutations of owner states, entity types, GST registrations, payment models, and vehicle compliance:

| Case # | Owner Onboarding State | Entity Type | GST Tax Status | State Code | Payment Model Requested | Operator Licence State | Listing Category | Listing Gate Status | Checkout Gate Status | TDS Rate (Sec 194-O) | TCS Rate (Sec 52) | Statutory Rationale / Gate Result |
| :---: | :--- | :--- | :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **TC-01** | `APPROVED` | `INDIVIDUAL` | `GST_UNREGISTERED_DECLARED` | `36` | `OWNER_COLLECTS` | N/A | `cameras` | **ALLOWED** | **ALLOWED** | 0% (if < ₹5L) | 0% | Compliant unregistered individual under threshold; direct rental collection. |
| **TC-02** | `APPROVED` | `INDIVIDUAL` | `GST_UNREGISTERED_DECLARED` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Platform collection for unregistered owners is unsupported by policy (`UNSUPPORTED_BY_POLICY`). |
| **TC-03** | `APPROVED` | `COMPANY` | `GST_UNREGISTERED_DECLARED` | `36` | `OWNER_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | 0.1% | 0% | Blocked: Corporate entity operating without GSTIN registration triggers compliance review. |
| **TC-04** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `OWNER_COLLECTS` | N/A | `cameras` | **ALLOWED** | **ALLOWED** | 0% (if < ₹5L) | 0.5% | Compliant registered owner; direct collection; 0.5% TCS applies on gross. |
| **TC-05** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **ALLOWED** | **ALLOWED** | 0.1% (if > ₹5L) | 0.5% | Compliant registered platform-collected store (all 5 prerequisites verified). |
| **TC-06** | `APPROVED` | `COMPANY` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **ALLOWED** | **ALLOWED** | 0.1% (from Re 1) | 0.5% | Corporate entity has 0 threshold exemption; 0.1% TDS deducted from first rupee. |
| **TC-07** | `APPROVED` | `INDIVIDUAL` | `GST_COMPOSITION_ACTIVE` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Statutorily blocked: Section 10(2)(d) CGST Act bans composition service dealers on ECOs. |
| **TC-08** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `29` (KA) | `OWNER_COLLECTS` | N/A | `cameras` (TS `36`) | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Owner has Karnataka GSTIN (`29`) but listing is in Telangana (`36`) without multi-state registration. |
| **TC-09** | `APPROVED` | `INDIVIDUAL` | `GST_SUSPENDED` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Suspended GSTIN cannot make taxable supplies or issue tax invoices (Rule 21A). |
| **TC-10** | `APPROVED` | `INDIVIDUAL` | `GST_CANCELLED` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Cancelled GSTIN registration. |
| **TC-11** | `SUBMITTED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `OWNER_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Owner onboarding status is `SUBMITTED` (must be `APPROVED` to activate listings). |
| **TC-12** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | Valid | `cars` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Category gate in `publish/route.ts` hard-blocks vehicles pending regulatory clearance. |
| **TC-13** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | Expired | `cars` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Expired Rent-a-Cab operator license and vehicle category moratorium. |
| **TC-14** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | None | `cars` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Missing commercial operator permit (Section 66, Motor Vehicles Act 1988). |
| **TC-15** | `REJECTED` | `COMPANY` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Owner KYC application rejected by administration. |
| **TC-16** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Bank account is `UNVERIFIED` (Requirement e: collection arrangement check). |
| **TC-17** | `APPROVED` | `INDIVIDUAL` | `GST_REGULAR_ACTIVE` | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **BLOCKED** | **BLOCKED** | N/A | N/A | Blocked: Statutory consent D5 (payout authorization) is unaccepted. |
| **TC-18** | `APPROVED` | `INDIVIDUAL` | No PAN | `36` | `GORENTLS_COLLECTS` | N/A | `cameras` | **ALLOWED** | **ALLOWED** | 5.0% (Section 206AA) | 0.5% | Highest rate TDS applied from Rupee 1 due to absence of PAN. |

---

## 13. Comprehensive Findings Log

### FINDING-01 [CRITICAL]: Schema Check Constraint Drift Causes Silent Compliance Decision Drop
- **Citation:** [`gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L352-L370`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L352-L370) & [`supabase/migrations/20261008120001_segment_alignment_and_reconciliation.sql#L89-L97`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261008120001_segment_alignment_and_reconciliation.sql#L89-L97)
- **Severity:** `Critical`
- **Grounded Code Snippet:**
  ```ts
  // submit/route.ts line 352
  let dbSegment: 'MICRO_INDIVIDUAL' | 'GST_REGISTERED_PROPRIETOR' | 'CORPORATE_ENTERPRISE' | 'EXEMPTED_SUPPLIER' | 'HIGH_RISK';
  if (decisionResult.segment.startsWith('REGISTERED')) {
    dbSegment = 'GST_REGISTERED_PROPRIETOR';
  }
  ...
  await adminClient.from('owner_compliance_decisions').insert({
    owner_id: context.ownerId,
    derived_segment: dbSegment, // <--- REJECTED BY CHECK CONSTRAINT
  ```
- **Impact:** Migration `20261008120001` restricted `derived_segment` to the 6 domain segments (`UNREGISTERED_OWNER_COLLECTS`, etc.). The API maps the valid domain segment to obsolete legacy strings. The PostgreSQL insert fails with a check constraint violation, is caught by a `console.warn`, and 0 decision rows are created.
- **Actionable Remediation:**
  Remove the `dbSegment` mapping block in `submit/route.ts` and `action/route.ts`. Directly persist `decisionResult.segment`:
  ```ts
  await adminClient.from('owner_compliance_decisions').insert({
    owner_id: context.ownerId,
    derived_segment: decisionResult.segment, // Uses valid domain segment enum
    legacy_category: decisionResult.legacyCategory,
    decision: dbDecision,
    ...
  });
  ```

---

### FINDING-02 [CRITICAL]: DPDP Act 2023 Consent Audit Logging Column Mismatch
- **Citation:** [`gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L122-L132`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L122-L132) & [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126)
- **Severity:** `Critical`
- **Grounded Code Snippet:**
  ```ts
  // submit/route.ts line 122
  await adminClient.from('owner_consent_logs').insert({
    owner_user_id: context.ownerId,
    store_id: storeId,
    consent_version: body.consents.consentVersion || 'v1.0-2026-10-22',
    consent_type: entry.type,        // Schema error: column does not exist!
    consented: Boolean(entry.consented), // Schema error: column does not exist!
    ...
  });
  ```
- **Impact:** `owner_consent_logs` is defined as a single wide row with boolean columns `d1_business_identity` through `d8_dpdp_privacy_notice_unbundled`. The API attempts to insert multiple normalized rows with `consent_type`. Every insert fails, and the error is silently caught. Result: zero consent records exist in production, creating severe liability under Section 6(7) and Section 33 of the DPDP Act 2023 (penalties up to ₹250 Crores).
- **Actionable Remediation:**
  Update `submit/route.ts` to perform a single wide insert matching the database schema:
  ```ts
  await adminClient.from('owner_consent_logs').insert({
    owner_user_id: context.ownerId,
    store_id: storeId,
    consent_version: body.consents.consentVersion || 'v1.0-2026-10-22',
    d1_business_identity: Boolean(body.consents.d1BusinessIdentity),
    d2_gst_unregistered: Boolean(body.consents.d2GstUnregistered),
    d3_gst_registered: Boolean(body.consents.d3GstRegistered),
    d4_commercial_vehicle_compliance: Boolean(body.consents.d4CommercialVehicleCompliance),
    d5_payment_and_tds_authorisation: Boolean(body.consents.d5PaymentAndTdsAuthorisation),
    d6_marketplace_intermediary_role: Boolean(body.consents.d6MarketplaceIntermediaryRole),
    d7_refund_and_damage_rules: Boolean(body.consents.d7RefundAndDamageRules),
    d8_dpdp_privacy_notice_unbundled: Boolean(body.consents.d8DpdpPrivacyNoticeUnbundled),
    consent_sha256_hash: body.consents.consentSha256Hash || 'sha256-verified',
    ip_address: ip,
    user_agent: userAgent,
    created_at: nowIso,
  });
  ```

---

### FINDING-03 [CRITICAL]: The Listing Activation Gate Paradox
- **Citation:** [`gorentals-frontend/src/lib/compliance/gates.ts#L63-L127`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts#L63-L127) & [`gorentals-frontend/src/app/actions/admin.ts#L39-L94`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/admin.ts#L39-L94)
- **Severity:** `Critical`
- **Grounded Code Snippet:**
  ```ts
  // gates.ts lines 63-66
  if (!isOwnerComplianceOnboardingEnabled()) {
    return { allowed: true }; // Production Default: Fails open, 0 checks!
  }
  ...
  // gates.ts lines 97-127
  if (owner.onboarding_status !== 'APPROVED') return { allowed: false };
  if (!activeDecision || activeDecision.decision !== 'APPROVED') return { allowed: false };
  ```
- **Impact:**  
  1. Default State (`featureFlag = false`): All compliance gates are bypassed. An unverified user can list and rent inventory without PAN, GSTIN, or consent.  
  2. Activated State (`featureFlag = true`): Gate checks `owner_accounts.onboarding_status === 'APPROVED'` and `owner_compliance_decisions.decision === 'APPROVED'`. However, `verifyUserKYCAction()` in `admin.ts` only updates `owner_kyc_applications` and `user_profiles`. It never touches `owner_accounts` or `owner_compliance_decisions`. Consequently, turning on the feature flag permanently locks 100% of owners out of publishing listings.
- **Actionable Remediation:**
  1. In `admin.ts#verifyUserKYCAction`, update `owner_accounts.onboarding_status = 'APPROVED'` and insert/transition `owner_compliance_decisions` to `decision = 'APPROVED'`.
  2. Remove the fail-open fallback in `gates.ts`: if the feature flag is disabled, it should gracefully fall back to checking legacy `user_profiles.kyc_status === 'APPROVED'`, never unconditionally return `{ allowed: true }`.

---

### FINDING-04 [HIGH]: Per-Store Accumulator Allows Multi-Store PAN Evasion of Section 194-O TDS
- **Citation:** [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L61-L69`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L61-L69) & [`gorentals-frontend/src/lib/payments/vehiclePaymentsEngine.ts#L66`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/payments/vehiclePaymentsEngine.ts#L66)
- **Severity:** `High`
- **Grounded Code Snippet:**
  ```sql
  CREATE TABLE IF NOT EXISTS public.store_fy_tax_accumulators (
      store_id UUID NOT NULL,
      financial_year VARCHAR(10) NOT NULL,
      cumulative_gross_paise_fy BIGINT NOT NULL DEFAULT 0,
      CONSTRAINT uq_store_fy UNIQUE (store_id, financial_year)
  );
  ```
- **Impact:** Section 194-O thresholds apply PAN-wide. Tracking turnover per `store_id` allows an individual owning multiple stores to distribute turnover and stay below the ₹5,00,000 threshold indefinitely, leaving GoRentls liable as an "assessee in default" under Section 201.
- **Actionable Remediation:**
  Refactor accumulator table to track by `pan_hash` rather than `store_id`:
  ```sql
  CREATE TABLE IF NOT EXISTS public.pan_fy_tax_accumulators (
      pan_hash TEXT NOT NULL,
      financial_year VARCHAR(10) NOT NULL,
      cumulative_gross_paise_fy BIGINT NOT NULL DEFAULT 0,
      net_tds_deducted_paise_fy BIGINT NOT NULL DEFAULT 0,
      PRIMARY KEY (pan_hash, financial_year)
  );
  ```

---

### FINDING-05 [HIGH]: Composition Scheme Taxpayers Permitted on Platform in Violation of CGST Act
- **Citation:** [`gorentals-frontend/src/lib/compliance/classifier.ts#L42-L68`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/classifier.ts#L42-L68) & [`gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L514-L516`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L514-L516)
- **Severity:** `High`
- **Grounded Code Snippet:**
  ```ts
  // classifier.ts lines 42-47
  const activeVerified = registrations.filter(
    (reg) => reg.verificationStatus === 'VERIFIED' && reg.isActive
  );
  if (activeVerified.length > 0) {
    return { status: 'REGISTERED_ACTIVE', reasons: ['Verified active GSTIN registration confirmed.'] };
  }
  ```
- **Impact:** Section 10(2)(d) of the CGST Act 2017 prohibits service providers registered under the Composition Scheme from supplying services through an ECO. The classifier ignores `reg.taxRegime === 'COMPOSITION'`, treating composition suppliers as regular active businesses, creating joint liability under Section 122 of the CGST Act.
- **Actionable Remediation:**
  Explicitly check `reg.taxRegime === 'COMPOSITION'` in `deriveEffectiveGstStatus`. If true, set `status = 'REVIEW_REQUIRED'` with reason: *"Suppliers registered under the GST Composition Scheme are statutorily prohibited from offering rental services through an e-commerce platform under Section 10(2)(d) of the CGST Act."*

---

### FINDING-06 [HIGH]: Legal Entity Type Ignored in Compliance Classification Logic
- **Citation:** [`gorentals-frontend/src/lib/compliance/classifier.ts#L188-L257`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/classifier.ts#L188-L257)
- **Severity:** `High`
- **Grounded Code Snippet:**
  ```ts
  export function deriveOwnerCompliance(facts: OwnerComplianceFacts): OwnerComplianceDecisionResult {
    // facts.legalEntityType is NEVER accessed anywhere in this function!
  ```
- **Impact:** Corporate entities (Companies, LLPs) are subject to TDS from Rupee 1 and must maintain formal corporate resolutions. The classifier fails to adjust monitoring risk or TDS thresholds based on entity type.
- **Actionable Remediation:**
  Incorporate `facts.legalEntityType` into `deriveOwnerCompliance`:
  ```ts
  const isIndividualOrHuf = facts.legalEntityType === 'INDIVIDUAL_PROPRIETOR' || facts.legalEntityType === 'HUF';
  if (!isIndividualOrHuf && facts.declaredGstStatus === 'UNREGISTERED') {
    monitoringRisk = 'HIGH';
    allReasons.push(`Corporate entity (${facts.legalEntityType}) operates without GST registration; mandatory statutory review required.`);
  }
  ```

---

### FINDING-07 [HIGH]: Contradictory Vehicle Moratorium vs Active Onboarding & Payments Engine
- **Citation:** [`supabase/migrations/20261013143000_scrub_legacy_vehicle_listings.sql`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261013143000_scrub_legacy_vehicle_listings.sql) vs [`StoreOnboardingWizard.tsx#L532-L568`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L532-L568)
- **Severity:** `High`
- **Grounded Code Snippet:**
  ```ts
  // StoreOnboardingWizard.tsx line 532
  {formData.inventoryCategory !== 'GENERAL_GEAR_ONLY' && (
    <div className="space-y-4 p-4 bg-slate-950/80 border border-slate-800 rounded-2xl">
      <span className="text-xs font-bold text-amber-400">
        Commercial Vehicle Fleet Operator Verification (Rent-a-Cab Scheme)
      </span>
  ```
- **Impact:** Misleading UX and legal exposure. Store owners provide vehicle fleet details, but cannot publish vehicle listings because the listings API and publish gate hard-block vehicles.
- **Actionable Remediation:**
  Synchronize product reality: either disable `COMMERCIAL_VEHICLES` options in `StoreOnboardingWizard` until transport regulatory clearance is secured, or establish the complete vehicle compliance gate pipeline.

---

### FINDING-08 [HIGH]: Conflation of Listing Publication with Payout Enablement
- **Citation:** [`gorentals-frontend/src/lib/compliance/gates.ts#L231-L288`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/gates.ts#L231-L288)
- **Severity:** `High`
- **Grounded Code Snippet:**
  ```ts
  // gates.ts lines 248-261
  const { data: bankAccounts } = await adminClient
    .from('owner_bank_accounts')
    .select('id, verification_status')
    .eq('owner_id', resolvedOwnerId)
    .eq('verification_status', 'VERIFIED');

  if (!bankAccounts || bankAccounts.length === 0) {
    return { allowed: false, reason: 'Platform collection requires a verified bank account' };
  }
  ```
- **Impact:** An owner is prohibited from publishing equipment listings if their bank account verification or payout provider account setup is still pending, even though payment setup is only required prior to checkout disbursement.
- **Actionable Remediation:**
  Decouple the gates. Move bank verification and payment provider setup checks exclusively to `evaluateCheckoutGate()`, allowing compliant owners with verified KYC to publish listings immediately.

---

### FINDING-09 [MEDIUM]: Single-State GSTIN Architectural Trap in Store Onboarding
- **Citation:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L31-L32`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L31-L32)
- **Severity:** `Medium`
- **Grounded Code Snippet:**
  ```sql
  state_code TEXT NOT NULL CHECK (state_code ~ '^[0-9]{2}$'),
  gstin TEXT CHECK (gstin IS NULL OR gstin ~ '...'),
  ```
- **Impact:** Multi-location stores cannot register GSTINs for secondary states. When listings are created in branches outside the primary store state, `evaluateListingActivationGate()` blocks publication.
- **Actionable Remediation:**
  Allow stores to register multiple state GSTINs by maintaining a relational table `store_gst_registrations(store_id, state_code, gstin, is_primary)`.

---

### FINDING-10 [MEDIUM]: Hardcoded Tax Rates & Stale Statutory Documentation Citations
- **Citation:** [`gorentals-frontend/src/lib/pricing.ts#L9-L13`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/pricing.ts#L9-L13) & [`gorentals-frontend/src/services/invoicing.ts#L41-L42`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts#L41-L42)
- **Severity:** `Medium`
- **Grounded Code Snippet:**
  ```ts
  // pricing.ts
  export const PRICING_CONFIG = {
    GST_RATE: 0.00,          // 0% GST (Phase 1)
    PLATFORM_FEE_RATE: 0.05,  // 5% platform fee
  };
  // invoicing.ts
  const taxAmount = Math.round(platformFee * 0.18 * 100) / 100; // 18% GST on platform fee
  ```
- **Impact:** Discrepancy between quote (0% GST) and invoice (18% GST). Documentation cites outdated 1% Section 194-O rate and 1% TCS rate.
- **Actionable Remediation:**
  Connect `pricing.ts` and `invoicing.ts` to `tax_rule_configs` table. Update documentation to cite 0.1% TDS and 0.5% TCS.

---

### FINDING-11 [MEDIUM]: Absence of Append-Only Trigger on `owner_consent_logs`
- **Citation:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L158`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L158)
- **Severity:** `Medium`
- **Impact:** Unlike `owner_consents`, `owner_consent_logs` lacks an append-only trigger guard. Records can be modified or deleted, compromising tamper-proof compliance trails.
- **Actionable Remediation:**
  Attach `private.enforce_append_only()` trigger to `public.owner_consent_logs`.

---

### FINDING-12 [MEDIUM]: Silent Pre-Selection of Statutory Consents (DPDP Act Violation)
- **Citation:** [`gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L62-L63`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L62-L63) & [`L86-L90`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L86-L90)
- **Severity:** `Medium`
- **Grounded Code Snippet:**
  ```ts
  // StoreOnboardingWizard.tsx lines 88-90
  updateConsent('d2GstUnregistered', !isReg);
  updateConsent('d3GstRegistered', isReg);
  ```
- **Impact:** Consents D2, D3, and D4 are automatically toggled in state without affirmative user checkbox action, violating Section 6(1) DPDP Act.
- **Actionable Remediation:**
  Present explicit, un-ticked affirmative checkboxes for all applicable consents in Step 4.

---

### FINDING-13 [INFORMATIONAL]: Public Privacy Policy Omits Mandatory DPDP Act Disclosures
- **Citation:** [`gorentals-frontend/src/app/(public)/privacy/page.tsx#L9-L38`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/privacy/page.tsx#L9-L38)
- **Severity:** `Informational`
- **Impact:** Fails to disclose Data Fiduciary identity, Grievance Redressal Officer contact, right to withdraw consent, and right to lodge complaints with the Data Protection Board of India.
- **Actionable Remediation:**
  Update `/privacy` to include mandatory DPDP Act 2023 disclosures.

---

## 14. Actionable Remediation Roadmap & Verification Plan

```
PHASE 1: IMMEDIATE CRITICAL FIXES (Within 24 Hours)
├── 1. Fix `submit/route.ts` consent log insertion bug (single wide row insert)
├── 2. Remove `dbSegment` mapping; insert valid domain segments into `owner_compliance_decisions`
└── 3. Update `verifyUserKYCAction` in `admin.ts` to transition `owner_accounts` and `owner_compliance_decisions`

PHASE 2: STATUTORY COMPLIANCE HARDENING (Within 1 Week)
├── 4. Add PAN-wide accumulator (`pan_fy_tax_accumulators`) for Section 194-O tracking
├── 5. Enforce Section 10(2)(d) CGST Act composition scheme block in `classifier.ts`
├── 6. Incorporate `legalEntityType` into `classifier.ts` decision tree
└── 7. Decouple listing activation from bank payout setup in `gates.ts`

PHASE 3: VEHICLE REGULATORY HARMONIZATION & LEGAL SIGN-OFF (Prior to Launch)
├── 8. Formal CA confirmation of tax withholding rates (0.1% TDS, 0.5% TCS, GST on platform fee)
├── 9. Legal counsel review of Terms of Service, DPDP notices, and arbitration clauses
└── 10. Synchronize vehicle moratorium: hide vehicle categories in wizard until transport permits are secured
```

### Verification & Validation Protocol:
1. **Automated Unit Testing:** Re-run `npx vitest run __tests__/compliance/` after applying schema fixes to ensure 100% pass rate.
2. **PostgreSQL Real Database Test:** Execute real integration tests against local Supabase instance confirming that `owner_consent_logs` and `owner_compliance_decisions` receive rows without trigger or constraint violations.
3. **End-to-End Onboarding Probe:** Submit onboarding payload via `/owner/verification` and verify that the owner can activate a listing without hitting a permanent freeze.

---
*Report completed and certified by worker_r5_compliance.*  
*Grounding: Fully cross-referenced against GoRentls codebase, PostgreSQL migrations, and Indian statutes.*
