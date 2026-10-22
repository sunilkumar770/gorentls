# GoRentls Vehicle Payments Engine — Phase 0 Statutory Sign-Off Register

**Document ID:** `GR-STAT-REG-2026-V1.2`  
**Current Status:** `PENDING_REVIEW` (Gate 0 Statutory Freeze Active)  
**Mandatory Enforcement:** No live payouts or hardcoded tax rates may be enabled until all three reviewers sign off.

---

## 1. Chartered Accountant Sign-Off (Direct & Indirect Tax)

| Item Code | Statutory Question | Options / Proposed Setting | Statutory Authority | CA Review Status | Sign-off Date & CA Reg No. |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **CA-01** | Section 194-O TDS Base Resolution Mode | Proposed: `TAXABLE_EXCL_GST`<br/>Option B: `GROSS_INCL_GST` | CBDT Circular No. 17/2020, Q.1 | `PENDING` | `[Pending Sign-Off]` |
| **CA-02** | Section 52 GST TCS on Unregistered Stores | Proposed: `tcsAppliesToUnregistered = false`<br/>Option B: `true` (Report gross under GSTR-8) | Section 52(1), CGST Act, 2017 & Notif. 15/2024-CT | `PENDING` | `[Pending Sign-Off]` |
| **CA-03** | Section 194-O Threshold Enforcement | Strictly ₹5,00,000 (`50,000,000` paise) for Individual/HUF with PAN/Aadhaar | Section 194-O(2), Income-tax Act, 1961 | `PENDING` | `[Pending Sign-Off]` |
| **CA-04** | Section 194-O Catch-Up Withholding | Apply 0.1% on full cumulative FY turnover upon crossing ₹5L, incremental thereafter | Proviso to Sec 194-O(1) & CBDT Guidelines | `PENDING` | `[Pending Sign-Off]` |
| **CA-05** | GoRentls Statutory Tax Registrations | TAN: `[PENDING_TAN]`<br/>GST ECO: `[PENDING_GSTIN]` | ITNS 281 & GSTR-8 Compliance | `PENDING` | `[Pending Sign-Off]` |

---

## 2. Legal Counsel Sign-Off (Regulatory & Consumer Protection)

| Item Code | Legal Question | Proposed Standard | Statutory Authority | Legal Review Status | Sign-off Date & Bar Council ID |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **LEG-01** | Pre-Pickup Customer Cancellation Tiers | $\ge 48\text{h}: 100\%$ rent refund<br/>$24\text{h}-48\text{h}: 50\%$ rent refund<br/>$< 24\text{h}: 0\%$ rent refund<br/>(100% deposit refunded in all tiers) | Consumer Protection (E-Commerce) Rules, 2020 | `PENDING` | `[Pending Sign-Off]` |
| **LEG-02** | Commercial Self-Drive Permitting Compliance | Black plate with yellow lettering strictly required (`BLACK_WITH_YELLOW_COMMERCIAL`); private white-plate vehicles hard-blocked | Rent-a-Cab Scheme, 1989 / Rent-a-Motor Cycle Scheme, 1997 | `PENDING` | `[Pending Sign-Off]` |
| **LEG-03** | Digital Agreement & E-Stamp Duty | State-specific stamp duty on digital motor vehicle rental agreements | Indian Stamp Act, 1899 & State Stamp Acts | `PENDING` | `[Pending Sign-Off]` |
| **LEG-04** | Statutory Grievance Redressal Mechanism | Grievance Officer appointed; 48-hour acknowledgement, 30-day resolution SLA | Rule 3(2), Information Technology (Intermediary Guidelines) Rules, 2021 | `PENDING` | `[Pending Sign-Off]` |

---

## 3. Payment Aggregator Solutions Team Sign-Off (Escrow & Settlement)

| Item Code | Operational Requirement | Proposed Configuration | Regulatory Standard | PA Review Status | Sign-off Date & Partner ID |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **PA-01** | Merchant Category Code (MCC) Approval | MCC 7512 (Automobile Rental Agency) & MCC 7519 (Motor Home/Two-Wheeler Rental) | RBI PA/PG Guidelines, 2020 | `PENDING` | `[Pending Sign-Off]` |
| **PA-02** | Route Sub-Merchant Escrow Hold ($T_s$) | Escrow capture with `on_hold = true`; transfer released only upon Handover OTP submission | RBI Master Direction on Regulation of Payment Aggregators | `PENDING` | `[Pending Sign-Off]` |
| **PA-03** | Maximum Hold Duration Prior to Delivery | Maximum permissible duration between payment capture and Route hold release | RBI Escrow Operation Standards | `PENDING` | `[Pending Sign-Off]` |
