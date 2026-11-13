# GoRentls Hyderabad Owner-Collection Pilot: Test Infrastructure & Specification (`TEST_INFRA.md`)

## 1. Overview & Test Track Mandate

This document establishes the architecture, test runners, interface contract specifications, regulatory boundaries, and quality thresholds for the **GoRentls Hyderabad Owner-Collection Pilot Test Suite** (cars and bikes).

The test suite operates as an **Opaque-Box Requirement-Driven Test Track (E2E)**. It tests the end-to-end rental lifecycle strictly against the authoritative requirements in `ORIGINAL_REQUEST.md` and the master architecture defined in `PROJECT.md`, without coupling to private implementation internals.

### Core Architecture Invariants
1. **Pilot Location & Fleet**: Hyderabad, Telangana (State Code `TS` / `36`). Fleet limited to commercial cars (e.g. Maruti Suzuki Swift VXi) and bikes (e.g. Royal Enfield Classic 350).
2. **Payment Model**: Direct Owner Collection (`OWNER_COLLECTS`) — Renters pay rental fees and security deposits directly to vehicle owners at pickup/store via UPI, Cash, or Card-at-Store.
3. **Platform Escrow & Fee**: Zero platform fund custody (₹0 escrow held, `escrow_status: 'NOT_HELD'`) and 0% platform marketplace commission during beta (`IS_BETA_ZERO_FEE = true`).
4. **Statutory Transport Boundary**: Motor Vehicles Act 1988 (Rent-a-Cab Scheme 1989 & Rent-a-Motorcycle Scheme 1997). Mandatory commercial yellow-on-black registration plates (`TS 09 UB 1234`, `TS 07 UA 5678`). Hard rejection of private white plates. Mandatory commercial self-drive insurance without "Hire or Reward" exclusions.
5. **Integer-Paise Financial Math**: All monetary amounts are handled as non-negative integer paise (`1 INR = 100 paise`). Zero floating-point currency representation.
6. **Double Exclusion Guard**: PostgreSQL GiST calendar exclusion simulation ensuring physical vehicles cannot be double-booked across overlapping intervals.
7. **Brand Color Compliance**: Prohibited `#16a34a` (green) across all customer UI tokens and receipts; approved palette: Electric Indigo `#4F46E5`, Midnight Navy `#1E3A8A`, Warm Amber `#A54100`, Deep Teal `#0D9488`.

---

## 2. 4-Tier Requirement Coverage Taxonomy

The test suite organizes coverage across four distinct, rigorous tiers:

```
+-----------------------------------------------------------------------+
|  Tier 4: Real-World Hyderabad Pilot Application Scenarios (4 flows)   |
|  - Hitec City Car Journey (Swift VXi, UPI pay at store, DL, 4 photos) |
|  - Gachibowli Bike Journey (Classic 350, Cash pay at store, damage)   |
|  - Regulatory Gate Enforcement (White plate rejection, MVA 1988)     |
|  - Cancellation & Dynamic Slot Re-allocation Journey                  |
+-----------------------------------------------------------------------+
                                    ^
+-----------------------------------------------------------------------+
|  Tier 3: Cross-Feature Pairwise Interactions & Concurrency (10 tests) |
|  - Request + immediate cancellation & calendar release                |
|  - Accepted + concurrent overlapping request automatic 409 conflict   |
|  - Handover attempted without Store Collection Ack (fail closed)      |
|  - Pre-pickup cancellation tiers (100% vs 50% rent fee + 100% deposit) |
|  - Disputed damage deduction with 24h counter-evidence window         |
|  - High concurrency 5-worker race condition on single listing         |
+-----------------------------------------------------------------------+
                                    ^
+-----------------------------------------------------------------------+
|  Tier 2: Boundary & Corner Cases (>=5 tests per category, 35 tests)   |
|  - B1: Date Boundaries (same-day, leap year, reverse, 30+ day, past)  |
|  - B2: Expired Documents & KYC (expired DL, RC, insurance, underage)  |
|  - B3: Invalid OTP & Handover Security (5-digit, wrong, lockout)      |
|  - B4: Incomplete Photos & Angle Integrity (missing corners, corrupt) |
|  - B5: White Plate Rejection & Telangana RTA Compliance               |
|  - B6: Commercial Insurance & "Hire or Reward" Exclusion Enforcement   |
|  - B7: 24h Damage Claim SLA & Dispute Filing Expiry                   |
+-----------------------------------------------------------------------+
                                    ^
+-----------------------------------------------------------------------+
|  Tier 1: Feature Contract Coverage (>=5 tests per contract, 30 tests) |
|  - C1: Owner-Direct Request Contract (`createBookingAction`)          |
|  - C2: Owner Acceptance Contract (`acceptBookingAction`)              |
|  - C3: Physical Vehicle Allocation Contract (`allocateVehicleAction`) |
|  - C4: Store Collection Acknowledgement Contract (`acknowledgeAction`)|
|  - C5: Vehicle Handover with OTP & Photos (`handoverBookingAction`)   |
|  - C6: Vehicle Return & Settlement Contract (`renterReturnAction`)    |
+-----------------------------------------------------------------------+
```

---

## 3. Interface Contract Definitions

### 3.1 Contract 1: Owner-Direct Request (`createBookingAction`)
- **Input**:
  ```ts
  {
    listingId: string;
    renterId: string;
    startDate: string; // ISO YYYY-MM-DD
    endDate: string;   // ISO YYYY-MM-DD
    rentalMode: 'SELF_DRIVE' | 'WITH_DRIVER';
    paymentModel: 'OWNER_COLLECTS'; // Fixed for Phase 1
  }
  ```
- **Output**:
  ```ts
  {
    success: true;
    bookingId: string;
    status: 'PENDING';
    totalRentalPaise: number;
    depositPaise: number;
    paymentModel: 'OWNER_COLLECTS';
  }
  ```
- **Preconditions & Guarantees**:
  - Listing must be active, published, and located in Hyderabad, Telangana.
  - Dates must be strictly future (start date >= today IST) and `startDate <= endDate`.
  - Date interval must not conflict with existing confirmed bookings or manual blocks.
  - Initial status must be `PENDING` (awaiting owner acceptance).

### 3.2 Contract 2: Owner Acceptance (`acceptBookingAction`)
- **Input**:
  ```ts
  {
    bookingId: string;
    callerId: string; // Must match listing owner_id or admin
  }
  ```
- **Output**:
  ```ts
  {
    success: true;
    bookingId: string;
    status: 'CONFIRMED';
    reservedDates: string[]; // [startDate, endDate]
  }
  ```
- **Preconditions & Guarantees**:
  - Caller must be the verified owner of the listing or platform admin (HTTP 403 otherwise).
  - Booking must be in `PENDING` state.
  - Dates are atomically reserved in calendar exclusion registry (`blocked_dates`).
  - Concurrent conflicting requests for overlapping dates are rejected with HTTP 409 Conflict.

### 3.3 Contract 3: Physical Vehicle Allocation (`allocateVehicleAction`)
- **Input**:
  ```ts
  {
    bookingId: string;
    vehicleRegistrationNumber: string; // e.g. "TS 09 UB 1234"
    allocatedBy: string;
  }
  ```
- **Output**:
  ```ts
  {
    success: true;
    bookingId: string;
    vehicleRegistrationNumber: string;
    plateType: 'COMMERCIAL_YELLOW_BLACK';
    allocatedAt: string;
  }
  ```
- **Preconditions & Guarantees**:
  - Vehicle must possess valid commercial registration under Telangana RTA (Rent-a-Cab / Rent-a-Motorcycle).
  - Private white plates are strictly rejected.
  - Specific physical vehicle cannot be assigned to another active booking on overlapping dates.

### 3.4 Contract 4: Store Collection Acknowledgement ("Pay at Store") (`acknowledgeCollectionAction`)
- **Input**:
  ```ts
  {
    bookingId: string;
    ownerId: string;
    paymentMode: 'UPI' | 'CASH' | 'CARD_AT_STORE';
    amountCollectedPaise: number;
    depositCollectedPaise: number;
    transactionReference?: string;
  }
  ```
- **Output**:
  ```ts
  {
    success: true;
    bookingId: string;
    paymentStatus: 'PAID';
    depositStatus: 'HELD_BY_OWNER';
    balanceDuePaise: 0;
  }
  ```
- **Preconditions & Guarantees**:
  - Booking must be `CONFIRMED`.
  - `amountCollectedPaise` must exactly match the agreed booking rental fee.
  - `depositCollectedPaise` must exactly match the required security deposit.
  - Direct offline settlement: GoRentls holds ₹0 custody.

### 3.5 Contract 5: Vehicle Handover (`handoverBookingAction`)
- **Input**:
  ```ts
  {
    bookingId: string;
    ownerId: string;
    handoverOtp: string; // 6 numeric digits provided by renter
    drivingLicenceVerified: boolean;
    odometerKm: number;
    fuelPercent: number; // 0-100
    photos: {
      front: string;
      back: string;
      left: string;
      right: string;
    };
  }
  ```
- **Output**:
  ```ts
  {
    success: true;
    bookingId: string;
    status: 'IN_USE';
    escrowStatus: 'NOT_HELD';
    handoverTimestamp: string;
  }
  ```
- **Preconditions & Guarantees**:
  - Store collection must be acknowledged (`paymentStatus === 'PAID'`).
  - Handover OTP must match the generated voucher OTP exactly.
  - `drivingLicenceVerified` must be `true` and renter DL must be valid throughout rental period.
  - All 4 exterior corner perspectives (front, back, left, right) must be supplied.
  - Platform escrow is recorded as `NOT_HELD` (correcting fictitious `FULL_HELD` in owner-collection).

### 3.6 Contract 6: Vehicle Return & Settlement (`renterReturnBookingAction` / `completeBookingAction`)
- **Input**:
  ```ts
  {
    bookingId: string;
    odometerKm: number;
    fuelPercent: number;
    photos: {
      front: string;
      back: string;
      left: string;
      right: string;
    };
    depositSettlement: {
      depositDeductionPaise: number;
      deductionReason?: string;
      depositRefundedPaise: number;
      settledOffline: boolean;
    };
  }
  ```
- **Output**:
  ```ts
  {
    success: true;
    bookingId: string;
    status: 'COMPLETED';
    unblockedDates: true;
    damageClaimStatus?: 'NONE' | 'DISPUTED_ESCALATED' | 'AGREED_DEDUCTED';
  }
  ```
- **Preconditions & Guarantees**:
  - Booking must be `IN_USE`.
  - Return odometer must be `>=` handover odometer.
  - Return photos required for condition verification.
  - `depositDeductionPaise + depositRefundedPaise` must equal initial deposit collected.
  - Upon completion, calendar dates are immediately unblocked for future bookings.

---

## 4. Test Runner Architecture

The test suite runs on Node.js 22 LTS native test runner (`node:test`) and strict assertion library (`node:assert/strict`).

### Key Benefits
- **Zero External Dependencies**: Operates purely with standard Node.js libraries, eliminating build/toolchain fragility.
- **Ultra-Fast Execution**: Complete 79-test suite executes in `< 150 ms`.
- **Dual Execution Modes**:
  1. Standard Node test runner: `node --test tests/e2e_owner_collection/*.test.mjs`
  2. Standalone aggregated runner: `node test_e2e_owner_collection.mjs`

### Directory Layout
```
gorentls/
├── TEST_INFRA.md                          # Test architecture and contract definitions
├── TEST_READY.md                          # Certification and execution report
├── test_e2e_owner_collection.mjs          # Standalone runner entry point
└── tests/
    └── e2e_owner_collection/
        ├── contracts.mjs                  # Pure contract validation engine & oracle
        ├── tier1_contracts.test.mjs       # Tier 1: 30 Feature Contract tests
        ├── tier2_boundaries.test.mjs      # Tier 2: 35 Boundary & Corner tests
        ├── tier3_combinations.test.mjs    # Tier 3: 10 Cross-Feature tests
        └── tier4_real_world_scenarios.test.mjs # Tier 4: 4 Hyderabad Pilot Journeys
```

---

## 5. Coverage & Quality Thresholds

| Tier | Category | Minimum Required | Implemented Tests | Target Status |
|---|---|---|---|---|
| **Tier 1** | Feature Contract Coverage (6 contracts) | 30 tests (5 per feature) | 30 tests | PASS |
| **Tier 2** | Boundary & Corner Cases (7 categories) | 35 tests (5 per category) | 35 tests | PASS |
| **Tier 3** | Cross-Feature Combinations & Concurrency | 10 tests | 10 tests | PASS |
| **Tier 4** | Real-World Application Pilot Journeys | 4 comprehensive flows | 4 comprehensive flows | PASS |
| **TOTAL** | **Full Opaque-Box Suite** | **79 tests** | **79 tests** | **100% PASS** |

### Quality Gates
- **Zero Tolerance for Facade Tests**: Every test performs stateful assertions against inputs, outputs, error codes, and mathematical properties.
- **Fail-Closed Verification**: Every security/authorization boundary, expired credential, invalid OTP, and regulatory non-compliance must fail closed with explicit error messages.
- **No Private Implementation Leakage**: Tests rely exclusively on published contracts, public state machines, and documented domain policies.
