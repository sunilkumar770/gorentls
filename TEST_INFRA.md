# GoRentls End-to-End (E2E) Test Infrastructure & Architecture

## 1. Overview & Testing Philosophy
GoRentls implements a dual-engine architecture consisting of:
1. **Frontend / Edge Layer (`gorentals-frontend`)**: Next.js 16 (App Router), React 19, TypeScript, Supabase SSR Auth, Razorpay Client SDK, Google Maps & Spatial Geocoding.
2. **Backend & Financial Engine (`GORENTALS`)**: Java 21, Spring Boot 3.3.6, Spring Security JWT, Double-entry Ledger (`LedgerService`), ShedLock scheduled payout engine, RazorpayX payouts, WebSocket STOMP messaging.
3. **Database & Identity Layer (`supabase/`)**: PostgreSQL 15, PostGIS spatial indexing, Row Level Security (RLS) policies, Stored Procedures (`SECURITY DEFINER` transactional functions).

To verify total system correctness, data integrity, and regulatory compliance across all execution paths, GoRentls utilizes a **4-Tier Opaque-Box E2E Testing Strategy**. The opaque-box approach treats every component and API boundary from the perspective of external consumers (renters, owners, admins, webhooks, and timer daemons) while enforcing strict interface contracts, database invariants, and financial reconciliation.

---

## 2. 4-Tier Test Classification Matrix

```
┌────────────────────────────────────────────────────────────────────────┐
│                        GoRentls 4-Tier E2E Test Suite                  │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 4: Real-World Application Scenarios                                │
│   • Complete P2P Lifecycle (Search → Quote → Book → Pickup → Return)   │
│   • Dispute & Security Deposit Arbitration                              │
│   • Multi-Item Weekend Extension & Dynamic Pricing                     │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 3: Cross-Feature Combinations                                      │
│   • Owner KYC + Store Setup + Listing Publish + Renter Booking Pipeline │
│   • Booking + Razorpay Payment + Escrow + Double-Entry Ledger + Payout  │
│   • Cancellation + Refund Split Matrix + Notifications                  │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 2: Boundary & Corner Cases                                         │
│   • Date Overlap & Same-Day Handover Collisions                        │
│   • Zero, Negative, Fractional Paise & Extreme Amounts                 │
│   • Concurrency Races & Double-Spend / Double-Refund Prevention         │
│   • Token Expiration, Blacklisting & Session Invalidation               │
│   • Webhook Signature Tampering & Timing-Attack Resistance              │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 1: Feature Coverage (Core Functional Units)                       │
│   • Auth & RBAC (Renter / Owner / Admin)                                │
│   • KYC & Document Verification Pipeline                                │
│   • Listings & PostGIS Spatial Discovery                                │
│   • Booking State Machine Lifecycle                                     │
│   • Razorpay Orders, Checkout & Webhooks                                │
│   • Dispute Arbitration & Evidence Assessment                           │
│   • Escrow Holding, Release & Split Payouts                             │
│   • Geolocation, Reverse Geocoding & Address Parsing                    │
└────────────────────────────────────────────────────────────────────────┘
```

### Tier 1: Feature Coverage (>=5 tests per core feature)
- **1.1 Authentication & RBAC**: Session creation, JWT metadata role derivation (`app_metadata.user_type`), token verification, password recovery with origin filtering, logout cookie clearing.
- **1.2 KYC & Document Verification**: Owner KYC submission, document bucket isolation (`kyc-documents`), admin approval/rejection workflows, unverified owner listing restrictions.
- **1.3 Listings & PostGIS Discovery**: Listing CRUD, draft vs published state isolation, spatial bounding box search, city & category filtering, soft-deletion.
- **1.4 Booking State Machine**: Transitions `PENDING_PAYMENT` -> `CONFIRMED` -> `IN_USE` -> `RETURNED` -> `COMPLETED` / `CANCELLED` / `DISPUTED`.
- **1.5 Razorpay Orders & Checkout**: Order generation with paise conversion, signature validation (`crypto.timingSafeEqual`), idempotent webhook handling, payment failure cancellation.
- **1.6 Dispute Arbitration**: Dispute opening during 24h window, automatic escrow freezing (`ON_HOLD`), admin split/refund resolution, minimum description validation.
- **1.7 Escrow Holding & Split Payouts**: Advance payment held in escrow, balance payment held, automated payout scheduling, double-entry ledger debit/credit balance.
- **1.8 Geolocation & Reverse Geocoding**: High-precision reverse geocoding, India coordinate boundary validation, in-memory caching, offline coordinate fallback.

### Tier 2: Boundary & Corner Cases (>=5 tests per category)
- **2.1 Date Overlap Boundaries**: Identical date collisions, same-day turnover edges, enclosing date intervals, past date rejection, status-aware conflict exclusion (`CONFIRMED`, `IN_USE`, `RETURNED`, `DISPUTED`).
- **2.2 Financial Amounts & Arithmetic**: Zero amount rejection, negative advance prevention, fractional paise rounding (`HALF_UP`), maximum security deposit ceiling, 18% GST calculation.
- **2.3 Concurrency & Race Conditions**: Simultaneous booking attempts on same item slot, concurrent payment confirmations, rapid duplicate webhook deliveries, dispute vs payout race.
- **2.4 Token & Session Expiry**: Expired JWT rejection, invalid signature payload detection, blacklisted token blocking, password reset token expiry, one-time OTP consumption.
- **2.5 Signature Tampering & Security**: Forged Razorpay signature 400 rejection, mismatched order/payment IDs, constant-time comparison timing leak resistance, replay attack timestamp guards.

### Tier 3: Cross-Feature Combinations (>=5 tests per pipeline)
- **3.1 Owner KYC + Listing + Booking Pipeline**: Complete journey from owner registration through KYC verification to listing publishing and renter booking.
- **3.2 Booking + Payment + Escrow + Ledger + Payout Pipeline**: Seamless financial pipeline tracking money across Renter Escrow, Owner Escrow, Platform Fee, GST, and Payout outbox.
- **3.3 Cancellation + Refund Split + Notification**: Multi-tier cancellation policy (free window vs late cancellation penalty) with automatic refund calculation and notification dispatch.

### Tier 4: Real-World Scenarios (>=5 tests per scenario)
- **4.1 Complete P2P Rental Lifecycle**: End-to-end happy path simulating real renter searching, booking, paying advance, picking up, returning, passing dispute window, and triggering automated owner payout.
- **4.2 Dispute Resolution & Security Deposit Arbitration**: End-to-end unhappy path simulating damaged item return, dispute filing, escrow freezing, admin damage appraisal, and split deposit settlement.
- **4.3 Multi-Item Weekend Extension & Dynamic Pricing**: Real-world rental extension with date conflict re-check, incremental payment, and overdue late penalty deductions.

---

## 3. Directory Layout & Test Organization

```
gorentals-frontend/
├── __tests__/
│   ├── helpers/
│   │   ├── mockHarness.ts                  # Shared database, auth, and crypto test helpers
│   │   └── fixtures.ts                     # Standard test users, listings, and bookings
│   ├── tier1-feature-coverage/
│   │   ├── auth.test.ts                    # 6 tests: Auth & RBAC
│   │   ├── kyc.test.ts                     # 6 tests: KYC & Verification
│   │   ├── listings.test.ts                # 6 tests: Listings & PostGIS Discovery
│   │   ├── booking-lifecycle.test.ts       # 6 tests: Booking State Machine
│   │   ├── razorpay-checkout.test.ts       # 6 tests: Razorpay Orders & Webhooks
│   │   ├── dispute-arbitration.test.ts     # 6 tests: Dispute Filing & Settlement
│   │   ├── escrow-payout.test.ts           # 6 tests: Escrow & Ledger Accounting
│   │   └── geolocation.test.ts             # 6 tests: Geocoding & Address Validation
│   ├── tier2-boundary-corner-cases/
│   │   ├── date-overlap-boundary.test.ts   # 6 tests: Booking Date Boundaries
│   │   ├── financial-amounts.test.ts       # 6 tests: Zero/Negative/Paise Boundaries
│   │   ├── concurrency-conflict.test.ts    # 5 tests: Race Conditions & Idempotency
│   │   ├── token-session-expiry.test.ts    # 5 tests: Token Expiry & Tampering
│   │   └── signature-tampering.test.ts     # 5 tests: Cryptographic Signature Guards
│   ├── tier3-cross-feature-combinations/
│   │   ├── owner-kyc-booking.test.ts       # 5 tests: Onboarding → Listing → Booking
│   │   ├── payment-escrow-ledger.test.ts   # 5 tests: Payment → Escrow → Ledger → Payout
│   │   └── cancellation-refund.test.ts     # 5 tests: Cancellation Matrix & Splits
│   └── tier4-real-world-scenarios/
│       ├── complete-p2p-lifecycle.test.ts  # 5 tests: Full End-to-End Happy Path
│       ├── dispute-arbitration-e2e.test.ts # 5 tests: Dispute Damage Settlement Flow
│       └── multi-day-extension.test.ts     # 5 tests: Dynamic Pricing & Rental Extension
```

---

## 4. Test Execution Commands

### Frontend Suite (Vitest)
```bash
# Run full E2E test suite
cd gorentals-frontend
npm run test -- --run

# Run specific tier
npm run test -- __tests__/tier1-feature-coverage/ --run
npm run test -- __tests__/tier2-boundary-corner-cases/ --run
npm run test -- __tests__/tier3-cross-feature-combinations/ --run
npm run test -- __tests__/tier4-real-world-scenarios/ --run

# Run with test coverage report
npm run test:coverage
```

### Backend Suite (Maven / JUnit 5)
```bash
cd GORENTALS
mvn test -Dtest=*Test
```

### Type Checking & Build Integrity
```bash
# Frontend TypeScript check
cd gorentals-frontend
npx tsc --noEmit

# Frontend Next.js production build
npm run build
```
