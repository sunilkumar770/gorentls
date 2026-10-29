# 02 — Architecture, State Machines & Data Flow

**Document ID:** GO-RENTLS-ARCH-02  
**Scope:** Architectural blueprint, database entity relationships, operational state machines, data classification, and RLS/Grant security matrix for the GoRentls Owner flow.  

---

## 1. Route & API Catalogue (Owner Surface)

| Path / Endpoint | Method | Role / Auth Guard | Component / Route Handler | Primary Purpose | Database Tables Touched |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `/dashboard` | GET | Authenticated (`OWNER`) | [`(dashboard)/dashboard/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/page.tsx) | Canonical Owner Command Center | `users`, `user_profiles`, `owner_kyc_applications`, `payout_methods`, `bookings`, `listings` |
| `/dashboard/listings` | GET | Authenticated (`OWNER`) | [`(dashboard)/dashboard/listings/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/listings/page.tsx) | Re-exports owner listings page | `listings` |
| `/owner/listings` | GET | Authenticated (`OWNER`) | [`(dashboard)/owner/listings/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/listings/page.tsx) | Inventory management, publish, archive | `listings`, `owner_payout_accounts` |
| `/owner/listings/[id]/edit` | GET | Authenticated (`OWNER`) | `src/app/(dashboard)/owner/listings/[id]/edit/page.tsx` | Listing edit form | `listings` |
| `/create-listing` | GET | Authenticated (`OWNER` or any user) | [`(protected)/create-listing/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/create-listing/page.tsx) | 5-step listing creation wizard | `listings` |
| `/dashboard/bookings` | GET | Authenticated (`OWNER` / `RENTER`) | [`(dashboard)/dashboard/bookings/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/bookings/page.tsx) | Owner Operations Console | `bookings`, `listings`, `users`, `blocked_dates` |
| `/owner/bookings` | GET | Authenticated (`OWNER`) | [`(dashboard)/owner/bookings/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/bookings/page.tsx) | Redirect to `/dashboard/bookings` | None |
| `/owner/payouts` | GET | Authenticated (`OWNER`) | [`(dashboard)/owner/payouts/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx) | Payout setup & balances (**Broken**) | `owner_payout_accounts` (fails), `bookings` (fails) |
| `/owner/verification` | GET | Authenticated (`OWNER`) | [`(dashboard)/owner/verification/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/verification/page.tsx) | Mounts `StoreOnboardingWizard` | `store_onboarding_profiles` |
| `/owner-verification` | GET | Public | [`(public)/owner-verification/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/owner-verification/page.tsx) | Public document checklist & landing | None |
| `/dashboard/kyc` | GET | Authenticated (`OWNER`) | [`(dashboard)/dashboard/kyc/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/kyc/page.tsx) | Legacy 3-step KYC Wizard wrapper | `owner_kyc_applications`, `kyc_drafts` |
| `/api/owner/onboarding/draft` | GET / POST / PATCH | Session Authenticated | [`src/app/api/owner/onboarding/draft/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/draft/route.ts) | Draft saving with optimistic locking | `owner_onboarding_drafts` |
| `/api/owner/onboarding/status` | GET | Session Authenticated | [`src/app/api/owner/onboarding/status/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/status/route.ts) | Reads onboarding & compliance status | `owner_accounts`, `owner_compliance_decisions` |
| `/api/owner/onboarding/submit` | POST | Session Authenticated | [`src/app/api/owner/onboarding/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts) | Dual-branch atomic onboarding submission | `store_onboarding_profiles`, `owner_consent_logs` (failing), `owner_accounts`, `owner_kyc_applications` |
| `/api/owner/onboarding/verify-bank` | POST | Session Authenticated | [`src/app/api/owner/onboarding/verify-bank/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-bank/route.ts) | Penny-drop / mock bank verification | `owner_verification_results`, `owner_bank_accounts` |
| `/api/owner/onboarding/verify-gstin` | POST | Session Authenticated | [`src/app/api/owner/onboarding/verify-gstin/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-gstin/route.ts) | GSTIN regex & embedded PAN check | `owner_verification_results` |
| `/api/owner/onboarding/documents/sign-upload` | POST | Session Authenticated | [`src/app/api/owner/onboarding/documents/sign-upload/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/documents/sign-upload/route.ts) | Presigned upload for compliance docs | `owner_documents`, Storage: `owner-compliance-documents` |
| `/api/owner/kyc/draft` | GET / POST | Session Authenticated | [`src/app/api/owner/kyc/draft/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/draft/route.ts) | Legacy draft persistence | `kyc_drafts` |
| `/api/owner/kyc/submit` | POST | Session Authenticated | [`src/app/api/owner/kyc/submit/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/submit/route.ts) | Legacy 3-step KYC submission | `kyc_declarations`, `owner_tax_profile`, `payout_methods`, `owner_kyc_applications`, `user_profiles` |
| `/api/owner/listings` | GET / POST | Session Authenticated (`OWNER`) | [`src/app/api/owner/listings/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/route.ts) | List inventory; create listing | `listings`, `bookings`, `users` |
| `/api/owner/listings/[id]` | GET / PATCH / DELETE | Session Authenticated (`OWNER`) | `src/app/api/owner/listings/[id]/route.ts` | Retrieve, edit, soft-delete listing | `listings` |
| `/api/owner/listings/[id]/publish` | PATCH | Session Authenticated (`OWNER`) | [`src/app/api/owner/listings/[id]/publish/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/listings/[id]/publish/route.ts) | Activation gate evaluation & publish | `listings`, `owner_accounts`, `owner_compliance_decisions` |
| `/api/owner/listings/[id]/archive` | PATCH | Session Authenticated (`OWNER`) | `src/app/api/owner/listings/[id]/archive/route.ts` | Archive listing | `listings` |
| `/api/owner/listings/[id]/restore` | PATCH | Session Authenticated (`OWNER`) | `src/app/api/owner/listings/[id]/restore/route.ts` | Unarchive listing | `listings` |
| `/api/owner/metrics` | GET | Token Authenticated (`OWNER`) | [`src/app/api/owner/metrics/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/metrics/route.ts) | Real-time dashboard analytics | `listings`, `bookings`, `users` |
| `/api/owner/setup-fund-account` | POST | Token Authenticated (`OWNER`) | [`src/app/api/owner/setup-fund-account/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts) | RazorpayX contact and fund account | `user_profiles`, `owner_payout_accounts` |
| `/api/invoices/[id]/pdf` | GET | Authenticated (Participant) | [`src/app/api/invoices/[id]/pdf/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/invoices/[id]/pdf/route.ts) | Generates vector invoice PDF | `bookings`, `listings`, `users` |
| `/api/jobs/generate-invoices` | GET | Cron Secret Header | [`src/app/api/jobs/generate-invoices/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/jobs/generate-invoices/route.ts) | Asynchronous invoice cron (**Broken**) | `invoice_generation_jobs`, `bookings`, `users` (fails) |

---

## 2. Entity Relationship Diagram (Owner Tables)

```mermaid
erDiagram
    users ||--o| user_profiles : "has profile"
    users ||--o| user_settings : "has settings"
    users ||--o| owner_accounts : "maps to"
    users ||--o| owner_tax_profile : "legacy tax profile"
    users ||--o| payout_methods : "receives upi"
    users ||--o| owner_payout_accounts : "bank account (legacy)"
    users ||--o{ listings : "owns"
    users ||--o{ owner_kyc_applications : "applies for kyc"
    users ||--o{ kyc_declarations : "signs declarations"
    users ||--o| store_onboarding_profiles : "registers store"

    owner_accounts ||--o| owner_tax_profiles : "encrypted tax profile"
    owner_accounts ||--o{ owner_gst_registrations : "registers gstin"
    owner_accounts ||--o{ owner_bank_accounts : "encrypted bank accounts"
    owner_accounts ||--o{ owner_compliance_decisions : "evaluated under"
    owner_accounts ||--o{ owner_documents : "uploads"
    owner_accounts ||--o{ owner_consents : "grants consents"
    owner_accounts ||--o| owner_onboarding_drafts : "autosaves draft"

    store_onboarding_profiles ||--o{ owner_consent_logs : "records consents"

    listings ||--o{ bookings : "booked under"
    listings ||--o{ blocked_dates : "calendar locks"

    bookings ||--o{ payments : "paid through"
    bookings ||--o{ handover_logs : "tracks handover"
    bookings ||--o{ damage_reports : "claims damage"
    bookings ||--o{ invoice_generation_jobs : "triggers invoice"

    users {
        uuid id PK
        varchar email UK
        varchar user_type "RENTER | OWNER | ADMIN"
        varchar full_name
        varchar phone
        boolean is_active
    }

    user_profiles {
        uuid id PK
        uuid user_id FK
        varchar kyc_status "PENDING | SUBMITTED | APPROVED | REJECTED"
        varchar gst_number
        text address
        varchar city
        varchar state
    }

    owner_accounts {
        uuid id PK
        uuid user_id FK
        text legal_name
        varchar entity_type "INDIVIDUAL | HUF | PARTNERSHIP | LLP | COMPANY"
        varchar onboarding_status "DRAFT | SUBMITTED | UNDER_REVIEW | APPROVED | REJECTED | SUSPENDED"
        varchar marketplace_status "PENDING | ACTIVE | SUSPENDED | DEACTIVATED"
    }

    store_onboarding_profiles {
        uuid store_id PK
        uuid owner_user_id FK
        text store_slug UK
        text store_display_name
        text legal_entity_name
        text entity_type
        text tax_status
        text pan_number "PLAINTEXT VULNERABILITY"
        text gstin
        text bank_account_holder_name
        text bank_account_number_masked
        text bank_ifsc_code
        text onboarding_status
        text payment_status "PAYMENT_DISABLED"
    }

    owner_tax_profiles {
        uuid id PK
        uuid owner_id FK
        text pan_ciphertext "AES-256-GCM"
        text pan_hash
        char pan_last4
        text pan_holder_name
        boolean is_verified
        timestamptz effective_to
    }

    owner_bank_accounts {
        uuid id PK
        uuid owner_id FK
        text account_number_ciphertext "AES-256-GCM"
        text account_number_hash
        char account_number_last4
        text ifsc_code
        text account_holder_name
        text verification_status "UNVERIFIED | PENNY_DROP_PENDING | VERIFIED | REJECTED"
        boolean is_default
    }

    owner_compliance_decisions {
        uuid id PK
        uuid owner_id FK
        varchar rule_version "v1.0"
        varchar decision "APPROVED | REJECTED | CONDITIONAL | SUSPENDED"
        varchar derived_segment "TYPE_A | TYPE_B | TYPE_C | TYPE_D | TYPE_E"
        text reasons
        timestamptz effective_to
    }

    listings {
        uuid id PK
        uuid owner_id FK
        text title
        text description
        text category "cameras | events"
        numeric price_per_day
        numeric security_deposit
        text status "draft | active | archived | deleted"
        boolean is_published
        boolean is_bookable
        boolean owner_kyc_eligible
    }

    bookings {
        uuid id PK
        uuid listing_id FK
        uuid renter_id FK
        date start_date
        date end_date
        numeric rental_amount
        numeric security_deposit
        numeric total_amount
        varchar status "PENDING | CONFIRMED | IN_USE | RETURNED | COMPLETED | CANCELLED"
        varchar booking_status "PENDING_PAYMENT | PENDING | CONFIRMED | IN_USE | RETURNED | COMPLETED | CANCELLED"
        varchar escrow_status "PENDING | ADVANCE_HELD | FULL_HELD | RELEASED | REFUNDED"
    }
```

---

## 3. Operational State Machines

### A. Owner Onboarding & Compliance State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT : Account Created / Switch Role
    DRAFT --> SUBMITTED : Submit Complete Onboarding
    SUBMITTED --> UNDER_REVIEW : Compliance Desk Pick-up
    UNDER_REVIEW --> CHANGES_REQUESTED : Document Rejection / Detail Correction
    CHANGES_REQUESTED --> SUBMITTED : Re-submit Corrected Data
    UNDER_REVIEW --> APPROVED : Admin Approves KYC & Compliance
    UNDER_REVIEW --> REJECTED : Fraudulent / Blocked PAN
    APPROVED --> SUSPENDED : Chargeback / Compliance Revocation
    SUSPENDED --> APPROVED : Reinstated by Admin
    REJECTED --> [*]
```

### B. Listing Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> draft : Create Listing (Default)
    draft --> active : Publish (Gate Passed: KYC Approved + Category Allowed)
    draft --> draft : Publish Attempt (Gate Failed: Remains Draft)
    active --> offline : Owner Toggles Unpublish / Available False
    offline --> active : Owner Toggles Available True
    active --> archived : Owner Archives / Vehicle Moratorium Scrub
    archived --> active : Owner Restores (Gate Re-evaluated)
    active --> deleted : Owner Soft-Deletes (No in-flight bookings)
    offline --> deleted : Owner Soft-Deletes
    draft --> deleted : Owner Soft-Deletes
    deleted --> [*]
```

### C. Booking & Escrow State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT : Renter Initiates Checkout
    PENDING_PAYMENT --> CANCELLED : 15-Min Order Expiry
    PENDING_PAYMENT --> PENDING : Payment Captured (Auto-Approve False, ADVANCE_HELD)
    PENDING_PAYMENT --> CONFIRMED : Payment Captured (Auto-Approve True, ADVANCE_HELD)
    PENDING --> CONFIRMED : Owner Accepts Request (blocked_dates locked)
    PENDING --> CANCELLED : Owner Rejects Request (Auto-Refund via refund_outbox)
    CONFIRMED --> IN_USE : Gear Handover (Full payment paid, FULL_HELD)
    CONFIRMED --> CANCELLED : Cancelled Before Handover (Refund Policy Applied)
    IN_USE --> RETURNED : Gear Returned (Inspection Period Starts)
    RETURNED --> DISPUTED : Owner Files Damage Report
    DISPUTED --> COMPLETED : Dispute Arbitrated by Admin
    RETURNED --> COMPLETED : Owner Completes Rental (Deposit Returned, Escrow Released)
    COMPLETED --> [*]
```

---

## 4. Data Classification Map

| Classification Level | Field / Data Element | Storage Location | Encryption at Rest | Masking in UI / Logs | Compliance Rationale |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **CRITICAL PII** | Owner PAN Number | `store_onboarding_profiles.pan_number` | **NO (Plaintext)** | Masked to `••••••••1234` in UI | **VULN-01:** IT Act & DPDP Act violation; plain PAN stored in database. |
| **RESTRICTED FINANCIAL** | Bank Account Number | `owner_payout_accounts.account_number` | **NO (Plaintext)** | None in table | **VULN-02:** RBI storage guidelines violated; full plaintext account stored. |
| **COMPLIANT PII** | Owner PAN Number | `owner_tax_profiles.pan_ciphertext` | **YES (AES-256-GCM)** | `pan_last4` only | Complies with DPDP Act 2023 via `crypto.ts`. |
| **COMPLIANT FINANCIAL** | Bank Account Number | `owner_bank_accounts.account_number_ciphertext` | **YES (AES-256-GCM)** | `account_number_last4` only | Proper cryptographic isolation. |
| **SENSITIVE KYC DOC** | Aadhaar Front Scan | Storage Bucket `kyc-documents` | Server-Side Storage SSE | Pre-signed URL with 3600s TTL | DPDP Act: Raw Aadhaar numbers should never be collected or stored. |
| **SENSITIVE KYC DOC** | Compliance Documents | Storage Bucket `owner-compliance-documents` | Server-Side Storage SSE | Pre-signed URL with 3600s TTL | Private storage, authenticated admin only. |
| **BUSINESS IDENTITY** | GSTIN | `store_onboarding_profiles.gstin` | Plaintext | Full GSTIN displayed | Public statutory identifier under GST Rules. |
| **OPERATIONAL PII** | Owner Full Name, Phone | `users.full_name`, `users.phone` | Plaintext | Hidden from public search | Exposed to confirmed renters only on booking confirmation. |
| **PUBLIC MARKETPLACE** | Listing Title, Images, Price | `listings.*` | None | Publicly accessible | Unrestricted read access for marketplace browsing. |

---

## 5. Row-Level Security (RLS) & Grant Matrix

| Table Name | RLS Enabled? | `anon` Access | `authenticated` (Owner) | `authenticated` (Renter) | `service_role` | Key Security Policies |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `public.users` | YES | None | SELECT own, UPDATE own | SELECT own | ALL | Strips sensitive fields via `tighten_rls_pii.sql`. |
| `public.user_profiles` | YES | None | SELECT own, UPDATE own | SELECT own | ALL | Public view `users_public` exposes sanitized subset. |
| `public.owner_accounts` | YES | None | SELECT own (`user_id = auth.uid()`) | None | ALL | Enforced in `phase1_owner_compliance_database.sql`. |
| `public.owner_tax_profiles` | YES | None | SELECT own | None | ALL | Trigger `guard_versioned_append_only()` prevents in-place mutation. |
| `public.owner_tax_profile` | YES | None | SELECT own | None | ALL | Single row per user; authenticated read-only. |
| `public.store_onboarding_profiles`| YES | None | SELECT own, INSERT own (payments locked), UPDATE draft | None | ALL | Locked `payment_status = 'PAYMENT_DISABLED'`. |
| `public.owner_consent_logs` | YES | None | SELECT own, INSERT own | None | ALL | Append-only consent logging. |
| `public.kyc_declarations` | YES | None | SELECT own, INSERT own | None | ALL | Trigger `enforce_append_only()` blocks UPDATE/DELETE. |
| `public.owner_bank_accounts` | YES | None | SELECT own | None | ALL | Encrypted at application layer. |
| `public.owner_payout_accounts` | YES | None | SELECT own, ALL own | None | ALL | **Exposes plaintext bank account to authenticated session.** |
| `public.listings` | YES | SELECT (4-gate active) | SELECT own, INSERT own, UPDATE own, DELETE own | SELECT (4-gate active) | ALL | 4-gate: `is_published AND owner_kyc_eligible AND status='active' AND is_bookable`. |
| `public.bookings` | YES | None | SELECT involved, UPDATE involved | SELECT involved, INSERT own | ALL | Restricted to listing owner and booking renter. |
| `public.blocked_dates` | YES | SELECT all | ALL if owner of listing | SELECT all | ALL | Listing owners manage manual blocks. |
| `storage.objects` (`kyc-documents`) | YES | None | INSERT own folder (`user_id/*`) | None | ALL | Signed URLs generated via service role. |
| `storage.objects` (`owner-compliance-documents`) | YES | None | INSERT own folder, SELECT own | None | ALL | Private signed URL access only. |

---

## 6. Domain Engineering Review: Vehicle & Listing Lifecycle, Market Integrity & Operational Controls

An expert domain audit of GoRentls as a peer-to-peer and commercial rental marketplace was conducted, focusing on physical asset inventory management, statutory motor vehicle classification, operational lifecycle gating, temporal calendar reservations, photo processing privacy, pricing mechanics, and auditability.

### 6.1 Vehicle Record Fields Needed for Statutory Legal & Tax Classification

Under Indian Motor Vehicles Act 1988, Rent-a-Cab Scheme 1989, Motor Vehicles Rules, and GST Council HSN/SAC classifications (SAC 997311 for rental of transport vehicles), operating a vehicle rental marketplace mandates specific statutory metadata that must be linked to each vehicle listing record:

| Required Legal / Tax Asset Field | Statutory / Tax Authority Mandate | Presence in `public.listings` Table Schema | Presence in Listing Creation / Edit UI | Domain Risk & Compliance Deficiency |
| :--- | :--- | :---: | :---: | :--- |
| **Vehicle Registration Number** | Section 39 Motor Vehicles Act (Mandatory commercial registration number, e.g. TS 09 UA 1234) | **MISSING** | **MISSING** | `listings` lacks registration number column. The platform cannot verify whether a vehicle is registered as a commercial transport vehicle (yellow plate) or illegal private vehicle (white plate). |
| **Vehicle Category & Fuel Type** | Central Motor Vehicles Rules (CMVR) & GST classification (Petrol, Diesel, CNG, Electric / EV) | **MISSING** (shoved into generic `specs JSONB`) | **MISSING** in `create-listing` | Essential for EV state subsidies, fuel surcharge arbitration, and GST rate determination (5% vs 18% vs 28%). |
| **Engine Capacity (cc)** | GST Council Tax Slabs: Sub-1200cc petrol / Sub-1500cc diesel vs Luxury (>1500cc) | **MISSING** | **MISSING** | Vehicle rental taxation and compensation cess rates vary based on engine cubic capacity. Cannot be computed without structured field. |
| **Vehicle Length (mm)** | GST Classification: Sub-4 meter vs >4 meter vehicles | **MISSING** | **MISSING** | Determines applicable GST cess tiers for passenger vehicles. |
| **Seating Capacity** | Transport Department Permit (e.g. 5-seater, 7-seater, 12-seater Maxi-cab) | **MISSING** | **MISSING** | Defines permit scope under Section 74 of Motor Vehicles Act (Contract Carriage Permit). |
| **Commercial Vehicle Class** | Motor Vehicle Class (LPV, MMV, HMV, Two-Wheeler / Motor-Cab) | **MISSING** | Generic category only | Fails to enforce valid operator licence mapping (e.g. Rent-a-Motorcycle Scheme 1997 vs Rent-a-Cab Scheme 1989). |
| **Transport Permit Coverage** | Rent-a-Cab Scheme 1989 Permit or All India Tourist Permit (AITP) | **MISSING** on listing (stored only on store profile) | **MISSING** on individual asset | Store-level licence is recorded, but individual vehicle permit coverage is never validated. An approved store can list unpermitted personal vehicles. |
| **Fitness Certificate Expiry Date** | Section 56 Motor Vehicles Act (Commercial vehicle fitness certificate validity) | **MISSING** | **MISSING** | A vehicle whose fitness certificate has lapsed is legally deemed unregistered under Sec 56; renting it exposes both owner and platform to severe legal liability. |
| **Commercial Insurance Policy & Expiry** | Section 146 Motor Vehicles Act (Mandatory comprehensive commercial rental insurance) | **MISSING** | **MISSING** | If a customer crashes a vehicle with lapsed or private-only third-party insurance, victims are uncompensated and platform faces joint liability. |
| **Pollution Under Control (PUC) Expiry** | CMVR Rule 115(7) | **MISSING** | **MISSING** | Statutory requirement for operating in metropolitan jurisdictions (e.g. Hyderabad / Telangana). |

**Architectural Finding:** Table `public.listings` was architected as a generic e-commerce catalog (`title`, `price_per_day`, `specifications JSONB`) rather than a specialized vehicle and regulated equipment asset registry.

---

### 6.2 Publication Gate Sequence & Ongoing Validity Lifecycle

```mermaid
flowchart TD
    A["Owner Requests Publication"] --> B{"Master Feature Flag Active?"}
    B -- "OFF (Prod Default)" --> C["Bypass All Checks: Allowed"]
    B -- "ON" --> D{"Category Whitelisted?"}
    D -- "Vehicle / Disallowed" --> E["Hard Reject: Moratorium"]
    D -- "Cameras / Events" --> F{"owner_compliance_decisions Approved?"}
    F -- "No / Empty" --> G["Reject: KYC Not Approved"]
    F -- "Approved" --> H{"owner_tax_profiles Exists?"}
    H -- "No" --> I["Reject: Tax Status Incomplete"]
    H -- "Yes" --> J["Permit Publication: is_published = true"]
    
    K["Runtime Event: KYC Revoked"] --> L["Trigger sync_listing_kyc_eligible()"]
    L --> M["Automatically Unpublish All Listings"]
    
    N["Runtime Event: Document or Licence Expires"] --> O["NO AUTOMATED TRIGGER OR CRON"]
    O --> P["CRITICAL GAP: Listings Remain Live & Bookable"]
```

#### Detailed Lifecycle Transitions:
1. **Gate Evaluation Sequence:**
   - Evaluated in `src/lib/compliance/gates.ts` via `evaluateListingActivationGate(ownerId, stateCode)`.
   - Gate 1: Master Feature Flag (`OWNER_COMPLIANCE_ONBOARDING`). If false, fails open.
   - Gate 2: Category Whitelist. If category is vehicles and moratorium active, fails with `CATEGORY_UNVERIFIED`.
   - Gate 3: Compliance Decision. Checks `owner_compliance_decisions.status === 'APPROVED'`.
   - Gate 4: Tax Profile. Checks `owner_tax_profiles.tax_status` exists and is non-empty.
2. **What Happens When Owner KYC is Revoked or Suspended:**
   - In [`supabase/migrations/20260719000000_listing_kyc_visibility_guard.sql:19-41`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260719000000_listing_kyc_visibility_guard.sql#L19-L41), trigger `trg_sync_listing_kyc_eligible` fires on update of `user_profiles.kyc_status`.
   - If new status is not `'APPROVED'` (e.g. `'SUSPENDED'`, `'REJECTED'`, `'CHANGES_REQUESTED'`), it executes:
     ```sql
     UPDATE public.listings 
     SET owner_kyc_eligible = false,
         is_published = false
     WHERE owner_id = NEW.user_id;
     ```
   - **Live Listings:** All live listings for the owner are immediately unpublished and hidden from public search.
   - **Existing Bookings:** The database trigger **does not touch `public.bookings`**! Any confirmed (`CONFIRMED`) or active (`IN_USE`) rentals remain active. No automated notification or cancellation is issued to scheduled renters.
3. **What Happens When an Operator Licence or Document Expires:**
   - **CRITICAL GAP:** Table `store_onboarding_profiles` stores `operator_licence_expiry TIMESTAMPTZ`. However, **zero database triggers, pg_cron jobs, or Vercel cron workers monitor this timestamp**.
   - When an owner's transport licence expires past its date, `user_profiles.kyc_status` remains `'APPROVED'`, `owner_kyc_eligible` remains `true`, and listings remain published. The platform continues transacting vehicle or equipment rentals without a valid commercial licence.
4. **What Happens When GST Status Changes:**
   - If an owner crosses the ₹20L statutory turnover threshold and switches from `unregistered` to `registered`, there is no automatic re-verification pipeline. Listings continue showing legacy tax collection modes until manual admin intervention.

---

### 6.3 Availability Calendar, Overlap Prevention & Temporal Controls

1. **Atomic Temporal Conflict Prevention:**
   - GoRentls prevents double-booking using a two-tier locking model:
     - **Database-Level Serializable Row Lock:** [`create_booking_transaction`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260627153000_serverless_booking_transactions.sql#L61) executes `SELECT * FROM public.listings WHERE id = p_listing_id FOR UPDATE`, serializing concurrent booking attempts for the same physical asset.
     - **Exclusion Constraint:** `prevent_overlapping_active_bookings` uses PostgreSQL `btree_gist` index on `(listing_id, daterange(start_date, end_date, '[]'))` to physically reject overlapping confirmed bookings at the storage engine level.
2. **Booking Intent Hold Expiry (15-Minute TTL):**
   - When a renter requests checkout, a `booking_intents` row is generated.
   - The stored procedure enforces:
     ```sql
     IF v_intent.created_at < NOW() - INTERVAL '15 minutes' THEN
       RAISE EXCEPTION 'The price quote has expired. Please request a new quote';
     END IF;
     ```
   - In `bookings`, drafts in `PENDING_PAYMENT` older than 15 minutes are excluded from overlap checks, automatically releasing calendar holds without requiring background sweep workers.
3. **Time-Zone & Indian Standard Time (IST) Integrity:**
   - All calendar dates in `bookings` and `blocked_dates` use SQL `DATE` types (`start_date DATE`, `end_date DATE`).
   - By storing plain calendar dates rather than UTC timestamps, the database avoids UTC rollover bugs (e.g. 02:00 AM IST shifting to previous calendar day in UTC).
   - In client and serverless execution, [`src/utils/dateIST.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/utils/dateIST.ts) enforces `Asia/Kolkata` time zone using `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })`.
4. **Pickup & Return Times:**
   - **Deficit:** The platform only tracks whole calendar days. There is no support for specific pickup hours (e.g. 10:00 AM pickup, 06:00 PM return), hourly rental blocks, or late return buffer windows (e.g. 2-hour grace period before charging an extra day).

---

### 6.4 Photo Processing, Storage & Privacy Integrity

1. **Storage Infrastructure:**
   - Gear and vehicle photos are uploaded to the Supabase storage bucket `listing-images`.
   - Access control is **PUBLIC**. Anyone possessing the generated public URL can view or download the image.
2. **Client-Side Compression & EXIF Stripping:**
   - In [`src/lib/image-compressor.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/image-compressor.ts), images are loaded into an HTML5 `Image` element and drawn onto an HTML5 `Canvas` with max dimension 1200px and 0.8 JPEG quality.
   - Drawing onto a canvas reconstructs raw raster pixels, effectively stripping all EXIF metadata (camera serials, aperture, shutter speed, GPS geolocation) for compressed images.
3. **EXIF GPS Geolocation Leak Defect (F-23):**
   - In [`src/lib/image-compressor.ts:16-19`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/image-compressor.ts#L16-L19):
     ```ts
     // If the file is not an image or is extremely small (< 150KB), skip compression
     if (!file.type.startsWith('image/') || file.size < 150 * 1024) {
       console.log(`[ImageCompressor] Skipping compression for "${file.name}"`);
       return file;
     }
     ```
   - **Vulnerability:** When a user uploads an image smaller than 150KB, compression is completely bypassed, and the original raw file is uploaded directly to `listing-images`!
   - **Privacy Impact:** High-resolution mobile thumbnails or optimized photos taken on smartphones embed precise GPS latitude and longitude tags in the EXIF header. Public users scraping listing image URLs can extract the exact residential coordinates or warehouse locations of gear owners.
4. **Automated Content Moderation:**
   - The platform currently has **zero automated image moderation** (no automated NSFW, violence, weapon, or copyright scanning). Uploaded images go live immediately upon listing creation.

---

### 6.5 Pricing, Deposits & Financial Snapshotting

1. **Min / Max Constraints & Rounding:**
   - Base rental rate: minimum ₹1/day, maximum ₹1,00,00,000/day.
   - Security deposit: minimum ₹0, maximum ₹1,00,00,000. For camera gear, security deposit > ₹0 is mandatory.
   - Precision: Stored as `NUMERIC(12,2)` in Rupees. Uses `Math.round((n + Number.EPSILON) * 100) / 100` (`HALF_UP` rounding to 2 decimal places).
2. **Booking Financial Snapshotting:**
   - When a booking is finalized, [`create_booking_transaction`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260627153000_serverless_booking_transactions.sql#L142-L163) permanently snapshots:
     - `rental_amount`: base rental for the full duration.
     - `security_deposit`: refundable deposit.
     - `platform_fee`: 5% platform service charge.
     - `gst_amount`: statutory tax.
     - `advance_amount`: upfront payment collected.
     - `remaining_amount`: balance collected at handover.
   - Future edits to the listing price do not affect already booked or pending reservations.
3. **Missing Price Change History:**
   - When an owner edits `price_per_day` or `security_deposit` on an active listing, `public.listings` is updated directly in-place.
   - There is no `listing_price_history` table. The platform cannot audit historical pricing trends, seasonality adjustments, or price-gouging events during peak rental periods.

---

### 6.6 Duplicate Listing & Vehicle Registration Uniqueness

1. **Zero Registration Uniqueness:**
   - Because `public.listings` has no vehicle registration number column, there is **no unique database constraint** on asset identifiers.
   - Two different owner accounts can create separate listings for the identical physical asset (e.g. using identical registration numbers or identical serial numbers in description text).
2. **Ownership Transfer Mechanism:**
   - The platform provides no operational or database mechanism to handle asset transfer (e.g. when a commercial vehicle or high-end cinema package is sold from Owner A to Owner B).
   - If Owner B attempts to list an asset previously registered by Owner A, the system cannot verify legitimate bill-of-sale transfer or re-assign historical reviews.

---

### 6.7 Edit-After-Publish Rules & Version Auditing

1. **In-Place Mutation Without Re-Review:**
   - Once a listing is approved and active, the owner can navigate to `/owner/listings/[id]/edit` and modify:
     - Title and description.
     - Daily pricing and security deposits.
     - Physical pickup location coordinates and address.
     - Driving options (Self-Drive vs Chauffeur).
   - **Deficit:** These modifications take effect instantly on the live marketplace without triggering administrative re-review, fraud scoring, or compliance re-verification. An owner could obtain approval with benign camera gear and subsequently change the title and description to restricted or prohibited goods.
2. **Absence of Version History & Admin Override Logs:**
   - PostgreSQL contains no listing audit triggers (`trg_audit_listings_changes`).
   - If an administrator modifies or archives an owner's listing via administrative override, no row is written to an admin audit log table.
