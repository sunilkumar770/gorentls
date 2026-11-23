# 06 — Forensic Frontend UX, Forms & Owner Dashboard Review

**Document ID:** GO-RENTLS-FE-06-FORENSIC  
**Auditor Roles:** Senior Frontend Engineer, Client Security Architect & Accessibility (WCAG 2.2 AA) Specialist  
**Framework Stack:** Next.js 16.2.11 (App Router), React 19.2.4, Tailwind CSS 4.2.2, Lucide Icons, Zod 3.24.1, Supabase Client 2.49.1  
**Scope:** Owner Onboarding Wizard, Canonical KYC Stepper, Phase 1 Compliance Wizard, Listing Creation/Edit Forms, Payouts, Inventory Lifecycle, and Owner Dashboard UI  
**Execution Baseline:** `npx tsc --noEmit` passing (0 errors across 91 routes); Vitest owner test suite 36/36 passing green  

---

## 1. Executive Summary & Forensic Architecture Map

An exhaustive, execution-grounded forensic audit was conducted across the GoRentls frontend repository (`gorentals-frontend/src/`), cross-referencing all client state managers, Zod schemas, form controllers, storage interactions, and UI components against backend API route handlers and PostgreSQL migration schemas (`supabase/migrations/`).

### Route & Component Topography

The owner surface area spans multiple parallel workflows, revealing severe architectural fragmentation across three distinct onboarding wizards:

```
gorentals-frontend/src/app/(dashboard)/
├── layout.tsx                                # Root dashboard shell & navigation guards
├── dashboard/
│   ├── page.tsx                             # Canonical Owner Command Center (Server Component RSC)
│   ├── bookings/                            # Operations console (Pending, Upcoming, Active, Returns)
│   ├── listings/                            # Inventory manager (mounts owner/listings)
│   ├── kyc/                                 # Canonical 4-Step KYC Wizard:
│   │   ├── page.tsx                         # Step 1: Physical Store & Address (re-exports owner/kyc/page)
│   │   ├── gst/page.tsx                     # Step 2: Statutory GST Declaration & Tax Status
│   │   ├── payout/page.tsx                  # Step 3: Direct UPI Settlement Details
│   │   └── review/page.tsx                  # Step 4: Final Consent & Multi-Table Submission
│   └── messages/                            # Real-time WebSocket owner-renter messaging
├── owner/
│   ├── page.tsx                             # Legacy redirect to /dashboard
│   ├── listings/
│   │   ├── page.tsx                         # Inventory Grid, Tab Filtering (Live/Offline/Draft), Kebab Menu
│   │   └── [id]/edit/page.tsx               # Listing Edit Form (Specs, Address, Car Modes, Availability)
│   ├── drafts/page.tsx                      # Unpublished listing draft catalog
│   ├── payouts/page.tsx                     # Bank settlement & escrow ledger dashboard (FATAL CRASHES)
│   ├── verification/page.tsx                # Mounts StoreOnboardingWizard (Real-Data Pilot)
│   ├── onboarding/page.tsx                  # Redirects to /dashboard/kyc
│   ├── onboarding/kyc/page.tsx              # Redirects to /owner/kyc
│   ├── kyc/page.tsx                         # Unified KYC Page (45KB monolith)
│   └── compliance/
│       ├── page.tsx                         # Redirects to /dashboard/kyc
│       └── ComplianceWizard.tsx             # Orphaned Phase 1 Compliance Wizard (with OCC & 800ms debounce)
├── (protected)/
│   └── create-listing/page.tsx              # 4-Step Listing Creation Wizard (Cameras & Event Equipment)
└── (public)/
    └── owner-verification/page.tsx          # Public informational landing page linking to /dashboard/kyc
```

### Critical High-Level Findings Summary
1. **Listing Activation Gate Bypass via Client RLS UPDATE:** The PostgreSQL RLS policy on `public.listings` permits an authenticated owner to directly update ANY listing column (`supabase.from('listings').update(...)`). Owners can bypass the server activation gate (`evaluateListingActivationGate`) to self-publish listings directly as `status = 'active'` and `is_published = true` without verified KYC.
2. **Fatal Crash on Owner Payouts Dashboard:** `/owner/payouts/page.tsx` executes queries targeting non-existent database columns (`owner_payout_accounts.user_id` instead of `owner_id`; `bookings.owner_id` which does not exist in `bookings`), throwing unhandled PostgREST exceptions and locking the escrow ledger at ₹0.
3. **Storage Bucket & Upload Fragmentation:** Three separate KYC document buckets exist across migrations and code (`kyc-documents`, `kyc-documents-private`, and `owner-compliance-documents`). Direct browser upload bypassing server-side token validation is actively used in `owner/kyc/page.tsx`.
4. **Idempotency Key Invalidation & Replay Traps:** `Step4Review.tsx` regenerates a fresh random UUID on every submission retry, completely defeating backend idempotency. Simultaneously, `StoreOnboardingWizard.tsx` and `KycReviewStepPage.tsx` send zero idempotency keys, permitting duplicate append-only log insertions on rapid double-clicks.
5. **PII Leakage in Unencrypted LocalStorage:** Full store owner contact details, physical coordinates, PAN, GSTIN, and UPI settlement identifiers are written to plain `localStorage` under `gorentls_kyc_*` keys without encryption or session expiry.

---

## 2. 100% Comprehensive Field-to-Column Database Mapping Table

Every single input field across owner onboarding wizards, verification flows, and listing management forms has been traced to its database schema target.

### A. Store Onboarding Wizard ([`StoreOnboardingWizard.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx))

| Wizard Step | UI Input Field | Client State Property | TypeScript / Validation Type | Target Postgres Table | Target Postgres Column | Column Data Type & Constraints | Parity & Integrity Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Step 1: Identity** | Store Public Name | `formData.storeName` | `string` (min 3 chars) | `public.store_onboarding_profiles` | `store_display_name` | `TEXT NOT NULL CHECK (char_length(trim(store_display_name)) >= 3)` | Full parity. Client regex and SQL constraint match. |
| **Step 1: Identity** | Auto Store Slug | Derived from `storeName` | `string` (slugified + user prefix) | `public.store_onboarding_profiles` | `store_slug` | `TEXT UNIQUE NOT NULL` | Generated on server from `body.storeName` + `ownerId.substring(0,8)`. |
| **Step 1: Identity** | Legal Entity Name | `formData.legalEntityName` | `string` (min 3 chars) | `public.store_onboarding_profiles` | `legal_entity_name` | `TEXT NOT NULL CHECK (char_length(trim(legal_entity_name)) >= 3)` | Full parity. Auto-syncs to `bankAccountHolderName` if unchanged. |
| **Step 1: Identity** | Legal Entity Type | `formData.entityType` | `StoreEntityType` enum | `public.store_onboarding_profiles` | `entity_type` | `TEXT NOT NULL CHECK (entity_type IN ('INDIVIDUAL', 'HUF', 'PARTNERSHIP', 'LLP', 'COMPANY'))` | Full parity. |
| **Step 1: Identity** | Permanent Account Number | `formData.panNumber` | `string` (`^[A-Z]{5}[0-9]{4}[A-Z]{1}$`) | `public.store_onboarding_profiles` | `pan_number` | `TEXT NOT NULL CHECK (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$')` | Client enforces 4th letter parity (`P` for Individual, `C` for Company). |
| **Step 1: Identity** | State Code | `formData.stateCode` | `string` (2-digit numeric) | `public.store_onboarding_profiles` | `state_code` | `TEXT NOT NULL CHECK (state_code ~ '^[0-9]{2}$')` | Defaults to '36' (Telangana). Matches GSTN state prefix. |
| **Step 1: Identity** | Store City | `formData.city` | `string` | `public.store_onboarding_profiles` | `city` | `TEXT NOT NULL DEFAULT 'Hyderabad'` | Full parity. Defaults to 'Hyderabad'. |
| **Step 1: Identity** | Store Pincode | `formData.pincode` | `string` (`^[1-9][0-9]{5}$`) | `public.store_onboarding_profiles` | `pincode` | `TEXT NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$')` | Full parity. Standard 6-digit Indian PIN regex. |
| **Step 2: Tax & Fleet** | Inventory Category | `formData.inventoryCategory` | `StoreInventoryCategory` enum | `public.store_onboarding_profiles` | `inventory_category` | `TEXT NOT NULL CHECK (inventory_category IN ('GENERAL_GEAR_ONLY', 'COMMERCIAL_VEHICLES', 'BOTH'))` | Full parity. |
| **Step 2: Tax & Fleet** | GST Tax Regime | `formData.taxStatus` | `StoreTaxStatus` enum | `public.store_onboarding_profiles` | `tax_status` | `TEXT NOT NULL CHECK (tax_status IN ('GST_UNREGISTERED_DECLARED', ...))` | Full parity. Auto-toggles D2/D3 consent states. |
| **Step 2: Tax & Fleet** | GSTIN Number | `formData.gstin` | `string` (15-char regex) | `public.store_onboarding_profiles` | `gstin` | `TEXT CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')` | Database enforces `chk_gstin_matches_pan_and_state`. Client validates prefix. |
| **Step 2: Tax & Fleet** | Transport Permit No | `formData.rentACabOrMotorcycleLicenceNumber` | `string` (required if fleet) | `public.store_onboarding_profiles` | `operator_licence_number` | `TEXT` | Required by client when `inventoryCategory !== 'GENERAL_GEAR_ONLY'`. |
| **Step 2: Tax & Fleet** | Permit Expiry Date | `formData.rentACabOrMotorcycleLicenceExpiryIso` | `string` (ISO timestamp) | `public.store_onboarding_profiles` | `operator_licence_expiry` | `TIMESTAMPTZ` | Client verifies `exp.getTime() > Date.now()`. |
| **Step 3: Settlement** | Bank Account Holder | `formData.bankAccountHolderName` | `string` | `public.store_onboarding_profiles` | `bank_account_holder_name` | `TEXT NOT NULL` | Client validates token overlap against legal name. |
| **Step 3: Settlement** | Masked Account No | `formData.bankAccountNumberMasked` | `string` (min 4 chars) | `public.store_onboarding_profiles` | `bank_account_number_masked` | `TEXT NOT NULL` | Stores plain last 4 digits. Full number vaulted externally. |
| **Step 3: Settlement** | Bank IFSC Code | `formData.bankIfscCode` | `string` (`^[A-Z]{4}0[A-Z0-9]{6}$`) | `public.store_onboarding_profiles` | `bank_ifsc_code` | `TEXT NOT NULL CHECK (bank_ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$')` | Full parity. Standard RBI IFSC regex. |
| **Step 4: DPDP Consents** | D1: Business Identity | `formData.consents.d1BusinessIdentity` | `boolean` (must be true) | `public.owner_consent_logs` | `d1_business_identity` | `BOOLEAN NOT NULL DEFAULT false` | Recorded in unbundled consent log table. |
| **Step 4: DPDP Consents** | D2: GST Unregistered | `formData.consents.d2GstUnregistered` | `boolean` | `public.owner_consent_logs` | `d2_gst_unregistered` | `BOOLEAN NOT NULL DEFAULT false` | Mutually exclusive with D3. |
| **Step 4: DPDP Consents** | D3: GST Registered | `formData.consents.d3GstRegistered` | `boolean` | `public.owner_consent_logs` | `d3_gst_registered` | `BOOLEAN NOT NULL DEFAULT false` | Mutually exclusive with D2. |
| **Step 4: DPDP Consents** | D4: Vehicle Compliance | `formData.consents.d4CommercialVehicleCompliance`| `boolean` | `public.owner_consent_logs` | `d4_commercial_vehicle_compliance`| `BOOLEAN NOT NULL DEFAULT false` | True when inventory includes vehicles. |
| **Step 4: DPDP Consents** | D5: Payment & TDS Auth | `formData.consents.d5PaymentAndTdsAuthorisation` | `boolean` (must be true) | `public.owner_consent_logs` | `d5_payment_and_tds_authorisation`| `BOOLEAN NOT NULL DEFAULT false` | Required for payout routing. |
| **Step 4: DPDP Consents** | D6: Intermediary Role | `formData.consents.d6MarketplaceIntermediaryRole`| `boolean` (must be true) | `public.owner_consent_logs` | `d6_marketplace_intermediary_role`| `BOOLEAN NOT NULL DEFAULT false` | IT Act 2000 Section 79 safe harbor acknowledgment. |
| **Step 4: DPDP Consents** | D7: Cancellation/Damage | `formData.consents.d7RefundAndDamageRules` | `boolean` (must be true) | `public.owner_consent_logs` | `d7_refund_and_damage_rules` | `BOOLEAN NOT NULL DEFAULT false` | Deposit arbitration agreement. |
| **Step 4: DPDP Consents** | D8: DPDP Privacy Notice | `formData.consents.d8DpdpPrivacyNoticeUnbundled` | `boolean` (must be true) | `public.owner_consent_logs` | `d8_dpdp_privacy_notice_unbundled`| `BOOLEAN NOT NULL DEFAULT false` | DPDP Act 2023 unbundled consent notice. |
| **Step 4: DPDP Consents** | Consent Version Tag | `formData.consents.consentVersion` | `string` (`'v1.0-2026-10-22'`) | `public.owner_consent_logs` | `consent_version` | `TEXT NOT NULL DEFAULT 'v1.0-2026-10-22'` | Version-stamped legal terms. |
| **Step 4: DPDP Consents** | Consent SHA-256 Hash | `formData.consents.consentSha256Hash` | `string` (hex hash) | `public.owner_consent_logs` | `consent_sha256_hash` | `TEXT NOT NULL` | Verifiable digest of agreed declaration text. |

---

### B. Canonical Owner KYC Stepper ([`owner/kyc/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx) & [`dashboard/kyc/*`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/kyc/))

| Wizard Step | UI Input Field | Client State Property | TypeScript / Validation Type | Target Postgres Table | Target Postgres Column | Column Data Type & Constraints | Parity & Integrity Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Step 1: Store & Address** | Store Public Name | `storeName` | `string` (required) | `public.owner_kyc_applications` | `store_name` | `VARCHAR(255) NOT NULL` | Required. |
| **Step 1: Store & Address** | Store Contact Phone | `storePhone` | `string` (10-digit numeric) | `public.owner_kyc_applications` | `store_phone` | `VARCHAR(50) NOT NULL` | Client cleans digits. |
| **Step 1: Store & Address** | Store Contact Email | `storeEmail` | `string` (email regex) | `public.owner_kyc_applications` | `store_email` | `VARCHAR(255) NOT NULL` | Standard RFC email regex. |
| **Step 1: Store & Address** | Store Category Type | `storeType` | `string` enum | `public.owner_kyc_applications` | `store_type` | `VARCHAR(100) NOT NULL` | Values: CAR_BIKE_STORE, CAMERA_STORE, etc. |
| **Step 1: Store & Address** | Address Line 1 | `addressLine1` | `string` (required) | `public.owner_kyc_applications` | `store_address_line1` | `VARCHAR(255) NOT NULL` | Verified via Google Places or manual. |
| **Step 1: Store & Address** | Address Line 2 | `landmark` / `locality` | `string` (optional) | `public.owner_kyc_applications` | `store_address_line2` | `VARCHAR(255)` | Optional floor/suite. |
| **Step 1: Store & Address** | Store City | `city` | `string` (required) | `public.owner_kyc_applications` | `store_city` | `VARCHAR(100) NOT NULL` | Extracted from Places address components. |
| **Step 1: Store & Address** | Store State | `state` | `string` (required) | `public.owner_kyc_applications` | `store_state` | `VARCHAR(100) NOT NULL` | Full state name or 2-letter abbreviation. |
| **Step 1: Store & Address** | Store Postal Code | `pincode` | `string` (6-digit PIN) | `public.owner_kyc_applications` | `store_pincode` | `VARCHAR(20) NOT NULL` | Required by address validator. |
| **Step 1: Store & Address** | Google Formatted Address| `formattedAddress` | `string` | `public.owner_kyc_applications` | `formatted_address` | `TEXT` | Canonical Google Maps formatted string. |
| **Step 1: Store & Address** | Google Place ID | `placeId` | `string` | `public.owner_kyc_applications` | `place_id` | `VARCHAR(255)` | Google Maps unique location identifier. |
| **Step 1: Store & Address** | Map Coordinates | `latitude`, `longitude` | `number \| null` | `public.owner_kyc_applications` | `latitude`, `longitude` | `NUMERIC(10,7)` | Used for PostGIS radius matching. |
| **Step 1: Store & Address** | Google Maps URL | `mapUrl` | `string` | `public.owner_kyc_applications` | `map_url` | `TEXT` | Shortlink to location coordinates. |
| **Step 1: Store & Address** | Address Verified Flag | `isAddressVerified` | `boolean` | `public.owner_kyc_applications` | `is_address_verified` | `BOOLEAN DEFAULT false` | True when selected from Google autocomplete. |
| **Step 1: Store & Address** | Inventory Description | `productsDescription` | `string` (required) | `public.owner_kyc_applications` | `products_description` | `TEXT NOT NULL` | Minimum descriptive text enforced. |
| **Step 1: Store & Address** | Equipment Quantities | `productsQuantitySummary`| `string` (required) | `public.owner_kyc_applications` | `products_quantity_summary` | `TEXT NOT NULL` | e.g. "5 Sony bodies, 12 lenses". |
| **Step 1: Store & Address** | Aadhaar Front File | `aadhaarFront` | `File` (max 10MB) | `storage.objects` (bucket: `kyc-documents`) | `name` / `path` | `TEXT` (path: `{user_id}/aadhaar_front_{ts}.ext`) | **BUCKET MISMATCH:** Uploads to `kyc-documents` rather than `kyc-documents-private`. |
| **Step 2: GST Declaration**| GST Registration Status | `gstStatus` | `'registered' \| 'unregistered'` | `public.owner_tax_profile` | `gst_status` | `TEXT NOT NULL CHECK (gst_status IN ('registered', 'unregistered'))` | Full parity. Toggling unregistered purges GSTIN. |
| **Step 2: GST Declaration**| 15-Digit GSTIN | `gstin` | `string` (15 alphanumeric) | `public.owner_tax_profile` & `public.user_profiles` | `gstin` & `gst_number` | `TEXT CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')` | Synchronized across both tables. |
| **Step 2: GST Declaration**| Tax Collection Mode | `taxCollection` | `'collecting' \| 'not_collecting' \| 'none'` | `public.owner_tax_profile` | `tax_collection` | `TEXT NOT NULL CHECK ((gst_status = 'unregistered' AND tax_collection = 'none') OR ...)` | Full parity. |
| **Step 2: GST Declaration**| Non-Collection Reason | `nonCollectionReason` | `NonCollectionReason` enum | `public.owner_tax_profile` | `non_collection_reason` | `TEXT` | Valid when `taxCollection === 'not_collecting'`. |
| **Step 2: GST Declaration**| Non-Collection Note | `nonCollectionNote` | `string` | `public.owner_tax_profile` | `non_collection_note` | `TEXT` | Explanatory remarks. |
| **Step 2: GST Declaration**| GST Declaration Key | Derived (U1, R1, or R2) | `'U1' \| 'R1' \| 'R2'` | `public.kyc_declarations` | `declaration_key` | `TEXT NOT NULL CHECK (declaration_key IN ('U1', 'R1', 'R2', 'P1', 'FINAL_CONSENT'))` | Strictly append-only table. |
| **Step 2: GST Declaration**| Legal Signer Name | `signedName` | `string` (required) | `public.kyc_declarations` | `signed_name` | `TEXT NOT NULL` | Electronic signature name. |
| **Step 3: Payout Method** | Primary UPI VPA | `primaryUpiId` | `string` (`^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$`) | `public.payout_methods` | `upi_id` | `TEXT NOT NULL CHECK (upi_id ~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$')` | Verified via regex. |
| **Step 3: Payout Method** | Backup UPI VPA | `backupUpiId` | `string` (optional UPI ID) | **NONE (DROPPED)** | **NONE (DATA LOSS)** | N/A | **DATA LOSS DEFECT:** Collected in form, validated, saved in draft, but discarded on submit. |
| **Step 3: Payout Method** | Account Holder Name | `holderName` | `string` | `public.payout_methods` | `holder_name` | `TEXT` | Defaults to legal signed name. |
| **Step 3: Payout Method** | Payout Declaration | `declarationAccepted` | `boolean` (must be true) | `public.kyc_declarations` | `declaration_key = 'P1'` | Append-only declaration record. |
| **Step 4: Final Consent** | Statutory Final Consent | `finalConsentAccepted` | `boolean` (must be true) | `public.kyc_declarations` | `declaration_key = 'FINAL_CONSENT'` | Enforces final submission agreement. |
| **Submission Metadata** | Client IP & User Agent | Inferred from headers | `string` | `public.kyc_declarations` | `ip`, `user_agent` | `TEXT` | Captured from `x-forwarded-for` and `user-agent`. |
| **Submission Lifecycle** | Application Status | Server-set `'SUBMITTED'` | Constant | `public.owner_kyc_applications` | `status` | `TEXT NOT NULL CHECK (status IN ('SUBMITTED', 'VIDEO_CALL_SCHEDULED', 'APPROVED', 'REJECTED'))` | Trigger mirrors to `user_profiles.kyc_status`. |
| **Submission Lifecycle** | Submission Timestamp | Server-set `now()` | `TIMESTAMPTZ` | `public.owner_kyc_applications` | `submitted_at` | `TIMESTAMPTZ` | Protected by trigger `protect_kyc_status_update()`. |

---

### C. Listing Creation & Edit Form ([`create-listing/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/create-listing/page.tsx) & [`[id]/edit/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/listings/[id]/edit/page.tsx))

| Listing Form Field | Client State Property | TypeScript / Validation Type | Target Postgres Table | Target Postgres Column | Column Data Type & Constraints | Parity & Integrity Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Title** | `form.title` | `string` (3–120 characters) | `public.listings` | `title` | `VARCHAR(255) NOT NULL` | Full parity across client and server. |
| **Description** | `form.description` | `string` (min 20 characters) | `public.listings` | `description` | `TEXT` | Server enforces min 20 chars. |
| **Category** | `form.category` | `'cameras' \| 'events'` | `public.listings` | `category` | `VARCHAR(100) NOT NULL` | **GATE ENFORCED:** Server route strictly limits to 'cameras' and 'events'. |
| **Subcategory / Type** | `form.specs.brand` / `subcategory` | `string` | `public.listings` | `type` | `VARCHAR(100) NOT NULL` | Stored in `type` column. |
| **Daily Rental Rate** | `form.pricePerDay` | `number` (₹1 to ₹1,00,00,000) | `public.listings` | `price_per_day` | `NUMERIC(12,2) NOT NULL` | Server validates positive and <= 10,000,000. |
| **Security Deposit** | `form.securityDeposit` | `number` (₹0 to ₹1,00,00,000) | `public.listings` | `security_deposit` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Mandatory > ₹0 for cameras. |
| **Pickup Location** | `form.location` | `string` (address line) | `public.listings` | `location` | `VARCHAR(255)` | Primary street address. |
| **City** | `form.city` | `string` | `public.listings` | `city` | `VARCHAR(100)` | Standardized city name. |
| **State** | `form.state` | `string` | `public.listings` | `state` | `VARCHAR(100)` | Used by `resolveListingStateCode`. |
| **Map URL** | `form.map_url` | `string` (URL) | `public.listings` | `map_url` | `TEXT` | Google Maps navigation link. |
| **Latitude & Longitude** | `form.latitude`, `form.longitude` | `number \| null` | `public.listings` | `latitude`, `longitude` | `NUMERIC(10,7)` | Floating coordinates for radius query. |
| **Formatted Address** | `form.formatted_address` | `string` | `public.listings` | `formatted_address` | `TEXT` | Full address string. |
| **Google Place ID** | `form.place_id` | `string` | `public.listings` | `place_id` | `VARCHAR(255)` | Google Maps place identifier. |
| **Locality / Landmark** | `form.locality`, `form.landmark` | `string` | `public.listings` | `locality`, `landmark` | `VARCHAR(255)` | Neighborhood and landmarks. |
| **Postal Code** | `form.postal_code` / `pincode` | `string` (6 digits) | `public.listings` | `postal_code` | `VARCHAR(20)` | PIN code. |
| **Address Verification**| `form.is_address_verified` | `boolean` | `public.listings` | `is_address_verified` | `BOOLEAN DEFAULT false` | True if verified via Google Maps. |
| **Verification Timestamp**| Auto-generated `now()` | `string` (ISO timestamp) | `public.listings` | `address_verified_at` | `TIMESTAMPTZ` | Set when `is_address_verified` is true. |
| **Gear Photos (1–5)** | `images` | `string[]` (storage URLs) | `public.listings` | `images` | `JSONB NOT NULL DEFAULT '[]'::jsonb` | Uploaded to bucket `listing-images`. |
| **Technical Specifications**| `form.specs` | `EquipmentSpecs` object | `public.listings` | `specifications` | `JSONB DEFAULT '{}'::jsonb` | Stores camera brand, lenses, wattage, etc. |
| **Publish Intent** | `publish` | `boolean` | `public.listings` | `is_published`, `status` | `is_published: BOOLEAN`, `status: TEXT` | Handled by `evaluateListingActivationGate`. |
| **Self-Drive Available**| `form.offersSelfDrive` | `boolean` | `public.listings` | `offers_self_drive` | `BOOLEAN DEFAULT false` | Car rental mode. |
| **With Driver Available**| `form.offersWithDriver` | `boolean` | `public.listings` | `offers_with_driver` | `BOOLEAN DEFAULT false` | Chauffeur rental mode. |
| **Self-Drive Rate** | `form.selfDrivePricePerDay` | `number \| null` | `public.listings` | `self_drive_price_per_day` | `NUMERIC(12,2)` | Distinct price tier. |
| **With Driver Rate** | `form.withDriverPricePerDay` | `number \| null` | `public.listings` | `with_driver_price_per_day` | `NUMERIC(12,2)` | Distinct price tier. |
| **Driver Guidelines** | `form.driverNotes` | `string \| null` | `public.listings` | `driver_notes` | `TEXT` | Driver working hours/allowance rules. |
| **Availability Switch** | `form.isAvailable` | `boolean` | `public.listings` | `is_available` | `BOOLEAN DEFAULT true` | Pauses calendar availability. |

---

## 3. Validation Parity Audit (Client vs Server Zod vs DB Constraints)

An in-depth discrepancy audit between client validation (`storeOnboardingValidator.ts`, `kyc/validation.ts`, `schemas.ts`), server route handlers, and PostgreSQL table constraints reveals critical parity gaps:

```
[Client Form Input] ──> [Client Validator] ──> [Network / Fetch] ──> [Server Route Handler] ──> [Database Table Constraint]
```

### Gap Matrix

| Check / Constraint | Client Validation | Server API Route Validation | Database Constraint | Severity | Parity Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Category Restriction (Vehicles Gate)** | Allowed in `StoreOnboardingWizard` & `[id]/edit`; disallowed in `create-listing`. | Enforced in `api/owner/listings/route.ts:164` (Cameras & Events ONLY). | Unconstrained in `public.listings.category` (`VARCHAR(100)`). | **HIGH** | If owner uses direct `supabase.from('listings').insert(...)` or `update(...)`, vehicles can be inserted directly into the database. |
| **Aadhaar Front Upload** | Mandatory in `OwnerKYCPage.tsx:449` (`toast.error('Please upload your Aadhaar Card Front document')`). | Optional in `api/owner/kyc/submit/route.ts:189` (`aadhaar_front_url: store.aadhaarFrontUrl \|\| null`). | Nullable in `owner_kyc_applications.aadhaar_front_url`. | **MEDIUM** | Client blocks submission if missing, but server API allows null. Discrepancy between web client and direct API callers. |
| **GSTIN Checksum Digit (Mod 36)** | Enforced in `lib/compliance/schemas.ts:64` via `validateGstinChecksum`. | NOT enforced in `api/owner/onboarding/submit` Branch A or `api/owner/kyc/submit`. | NOT enforced by PostgreSQL regex `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$`. | **MEDIUM** | Typographical errors in GSTIN checksum pass server validation and are committed to the DB in Branch A and canonical KYC. |
| **PAN 4th Character vs Entity Type** | Enforced in `StoreOnboardingWizard.tsx:128` (`P` for Individual, `C` for Company). | Enforced in `validateStoreOnboardingSubmission(body)` in Branch A. | NOT enforced by table check constraint on `store_onboarding_profiles`. | **LOW** | Direct DB inserts can violate legal entity PAN match, but API routes enforce it. |
| **Backup UPI VPA Storage** | Validated via `validateUpiId()` in `KycPayoutStepPage.tsx:106`. | Accepted in `KycSubmissionPayload`. | **NO COLUMN EXISTS** in `public.payout_methods`. | **HIGH** | Client promises backup payout routing, but server silently drops the value. |
| **Camera Security Deposit > 0** | Enforced in `create-listing/page.tsx:374` and `[id]/edit/page.tsx:212`. | Enforced in `api/owner/listings/route.ts:210`. | NOT enforced by PostgreSQL check constraint on `listings`. | **MEDIUM** | Direct Supabase client updates can set `security_deposit = 0` on active camera listings. |
| **Draft Revision Optimistic Lock (409)** | Implemented in `ComplianceWizard.tsx:151`. | Implemented in `api/owner/onboarding/draft/route.ts:69`. | NOT implemented in `kyc_drafts` table or `api/owner/kyc/draft/route.ts`. | **HIGH** | Canonical KYC wizard has zero concurrency control; concurrent tabs overwrite draft state. |

---

## 4. Client-Supplied Classifications & Tamper Resistance Audit

Security evaluation of whether malicious client requests or browser console manipulations can alter privilege tiers, KYC verification states, tax classifications, or listing publication gates.

### 4.1 Row-Level Security (RLS) Permissiveness on `public.listings`
- **Vulnerability:** Unrestricted UPDATE policy allows owners to self-publish listings.
- **Root Cause Code:** [`supabase/migrations/20260520112455_rls_and_subscriptions.sql:96`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520112455_rls_and_subscriptions.sql#L96)
  ```sql
  CREATE POLICY "Owners can update their listings" 
    ON public.listings 
    FOR UPDATE 
    TO authenticated 
    USING (auth.uid() = owner_id) 
    WITH CHECK (auth.uid() = owner_id);
  ```
- **Exploitation Path:** While `api/owner/listings/[id]/publish/route.ts` evaluates `evaluateListingActivationGate(owner.id, stateCode)`, `services/listings.ts:628` executes direct client updates:
  ```ts
  const { data: updated, error } = await supabase
    .from('listings')
    .update({ is_published: true, status: 'active', is_bookable: true })
    .eq('id', listingId);
  ```
  An unverified owner with zero KYC approval can open the browser console and execute this query directly using their Supabase anon client session, flipping unpublished gear into live, searchable inventory.

### 4.2 `store_onboarding_profiles` RLS Self-Approval Flaw
- **Vulnerability:** UPDATE policy allows owners to elevate `onboarding_status` to `'APPROVED'`.
- **Root Cause Code:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql:88-100`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L88-L100)
  ```sql
  CREATE POLICY "Owners can update own draft store onboarding profile"
    ON public.store_onboarding_profiles
    FOR UPDATE
    TO authenticated
    USING (
      auth.uid() = owner_user_id AND
      onboarding_status IN ('DRAFT', 'CHANGES_REQUESTED')
    )
    WITH CHECK (
      auth.uid() = owner_user_id AND
      payment_status = 'PAYMENT_DISABLED'
    );
  ```
- **Exploitation Path:** The `WITH CHECK` clause strictly validates `payment_status = 'PAYMENT_DISABLED'`, but **fails to constrain `onboarding_status`**. An authenticated owner in `'DRAFT'` state can execute:
  ```sql
  UPDATE public.store_onboarding_profiles 
  SET onboarding_status = 'APPROVED' 
  WHERE owner_user_id = auth.uid();
  ```
  Postgres permits this update because `payment_status` remains `'PAYMENT_DISABLED'`.

### 4.3 Protected Status Fields (Verified Immutability)
The following tables are properly secured against client tampering:
- `public.user_profiles.kyc_status`: Protected by `protect_profile_kyc_status_update()` trigger (`20260920170000_audit_security_fixes.sql:54`). Rejects any client-originated status modification unless called by `service_role` or admin.
- `public.owner_kyc_applications.status`: Protected by `protect_kyc_status_update()` trigger (`20261022100000_owner_kyc_status_lifecycle_and_submitted_at.sql:59`).
- `public.owner_compliance_decisions`: No INSERT or UPDATE policies granted to `authenticated`. Writable exclusively via server `service_role`.

---

## 5. Autosave, State Integrity & Concurrency Audit

### 5.1 Autosave Timing & Debounce Analysis
- **Orphaned Compliance Wizard ([`ComplianceWizard.tsx:206-209`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/compliance/ComplianceWizard.tsx#L206-L209)):** Uses a clean **800ms debounce timer** (`autosaveTimerRef`). Modifying form inputs cancels prior pending timers and flushes updates safely.
- **Canonical KYC Stepper ([`owner/kyc/page.tsx:459`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx#L459)):** **Zero automatic debounced saving.** Saving occurs only when the user explicitly clicks *"Save Draft"* or *"Continue"*. If the user navigates away or accidentally closes the tab during input, keystrokes are lost unless backed up in `localStorage`.
- **Store Onboarding Wizard ([`StoreOnboardingWizard.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx)):** **Zero autosave and zero server draft persistence.** All state is held in React component memory (`useState`). Reloading the page resets the wizard to Step 1.
- **Create Listing Wizard ([`create-listing/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/create-listing/page.tsx)):** **Zero autosave.** If an owner fills out 3 steps and compresses 5 gear photos, refreshing the browser immediately discards all entered data and uploaded files.

### 5.2 Revision Conflict Resolution (HTTP 409 Handling)
- `api/owner/onboarding/draft/route.ts:151` implements strict Optimistic Concurrency Control (OCC). If `body.draftRevision !== storedRevision`, it returns HTTP 409:
  ```json
  { "success": false, "error": "Draft conflict", "code": "OCC_CONFLICT", "currentRevision": 4 }
  ```
- `ComplianceWizard.tsx:151-178` handles HTTP 409 by catching the response, synchronizing `setDraftRevision(serverRevision)`, and re-executing the save payload.
- In stark contrast, `api/owner/kyc/draft/route.ts` lacks revision tracking entirely. Table `public.kyc_drafts` only stores `{ user_id, current_step, step_data, updated_at }`. Concurrent browser tabs execute blind upserts, overwriting each other's step progress.

### 5.3 Multi-Tab Synchronization & Lost Update Hazards
In `app/(dashboard)/dashboard/kyc/gst/page.tsx:207-236`, when saving Step 2:
```ts
// 2. Fetch existing cloud draft to merge
let existingData: any = {};
try {
  const draftRes = await fetch('/api/owner/kyc/draft');
  if (draftRes.ok) {
    const draftJson = await draftRes.json();
    existingData = draftJson?.draft?.stepData || {};
  }
} catch {}

const updatedDraft = {
  ...existingData,
  gst: stepPayload,
};

// 3. Persist to server
await fetch('/api/owner/kyc/draft', {
  method: 'POST',
  body: JSON.stringify({ currentStep: 1, stepData: updatedDraft }),
});
```
**Hazard:** This read-modify-write pattern on the unversioned `kyc_drafts` table has a classic **lost update race condition**. If Tab A modifies store details while Tab B updates GST details, Tab B reads `existingData`, overwrites `stepData.gst`, and replaces the entire JSONB column in Postgres, clobbering any concurrent updates from Tab A.

### 5.4 Draft Cleanup Upon Final Submission
- In `dashboard/kyc/review/page.tsx:196-200`, upon successful submission:
  ```ts
  localStorage.removeItem('gorentls_kyc_store_draft_backup');
  localStorage.removeItem('gorentls_kyc_gst_draft_backup');
  localStorage.removeItem('gorentls_kyc_payout_draft_backup');
  ```
  Local storage keys are removed cleanly.
- However, on the database side (`api/owner/kyc/submit/route.ts:216`), the row in `kyc_drafts` is NOT purged; it is merely updated to `current_step = 3`. If the owner later revisits `/dashboard/kyc`, the wizard loads the old completed draft data instead of presenting a clean state.

---

## 6. Idempotency & Replay Resistance Audit

### 6.1 Idempotency Key Generation Flaw in Compliance Review
In [`Step4Review.tsx:61-85`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/compliance/Step4Review.tsx#L61-L85):
```ts
const handleSubmit = async () => {
  // ...
  const idempotencyKey = generateUuid(); // <-- FATAL FLAW
  const consentId = generateUuid();

  const payload = {
    draftRevision,
    idempotencyKey,
    // ...
  };
  await fetch('/api/owner/onboarding/submit', { ... });
};
```
- **Defect:** A new UUID is generated inside the click handler function scope. If the initial request times out or returns a network error, the owner clicks *"Submit"* again. A **new UUID** is generated for the retry.
- **Impact:** Table `owner_submission_idempotency` checks whether `idempotency_key` exists. Because the client sends a brand-new key on every attempt, the server treats retries as independent submissions, bypassing idempotency deduplication.

### 6.2 Missing Idempotency in Store Onboarding & KYC Submissions
- `StoreOnboardingWizard.tsx:201`: `fetch('/api/owner/onboarding/submit')` sends NO idempotency key.
- `KycReviewStepPage.tsx:184`: `fetch('/api/owner/kyc/submit')` sends NO idempotency key and NO `Idempotency-Key` HTTP header.
- **Database Consequence:** Both endpoints insert rows into append-only tables (`owner_consent_logs` and `kyc_declarations`). Because these tables enforce strict triggers prohibiting UPDATE/DELETE and lack unique constraints on `(user_id, consent_key)`, duplicate submissions result in duplicate permanent statutory logs.

---

## 7. Sensitive Data Leakage & DPDP Privacy Audit

### 7.1 Unencrypted PII in Browser `localStorage`
In `owner/kyc/page.tsx:507`, `dashboard/kyc/gst/page.tsx:203`, and `dashboard/kyc/payout/page.tsx:128`:
- `gorentls_kyc_store_draft_backup`: Stores owner full name, unlisted phone number, personal email, physical GPS coordinates, Google Place ID, and Aadhaar document path.
- `gorentls_kyc_gst_draft_backup`: Stores 15-character GSTIN (containing embedded personal PAN).
- `gorentls_kyc_payout_draft_backup`: Stores owner's personal UPI ID and bank holder name.

**DPDP Act 2023 Violation:** Section 8(5) requires reasonable security safeguards to prevent personal data breaches. Storing plain, unencrypted financial and identity records in browser `localStorage` exposes them to client-side XSS attacks, browser extension scrapers, and shared workstation snooping.

### 7.2 Raw Server Exceptions Exposed in Error Toasts
Multiple form handlers display raw API responses directly in UI toasts:
- `StoreOnboardingWizard.tsx:212`:
  ```ts
  throw new Error(data.message || data.error || 'Failed to submit store verification.');
  ```
- `owner/listings/[id]/edit/page.tsx:278`:
  ```ts
  const msg = err?.code === 'PGRST204'
    ? 'Listing service is updating. Please refresh the page or contact support.'
    : err?.response?.data?.message || err?.message || 'Failed to save changes';
  toast.error(msg);
  ```
If PostgREST or Supabase returns internal database errors (e.g. relation names, column constraints, or SQL syntax errors), raw database details are rendered directly on screen.

### 7.3 URL Search Parameter Information Exposure
When onboarding completes:
- `StoreOnboardingWizard.tsx:19`: `router.push('/dashboard?onboarding=submitted')`
- `KycReviewStepPage.tsx:201`: `router.push('/dashboard?kyc_submitted=true')`
While not sensitive PII, these flags leak workflow progression state into browser history and HTTP `Referer` headers.

---

## 8. Forensic Dashboard Data Map & Analytics Correctness Audit

An exhaustive, query-level audit of the Owner Command Center ([`dashboard/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/page.tsx)), performance engine ([`OwnerDashboardContent.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx)), analytics server action ([`analytics.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/analytics.ts)), and metrics API ([`api/owner/metrics/route.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/metrics/route.ts)) was conducted to verify statistical correctness, query performance, and multi-tenant isolation.

### 8.1 Exhaustive Widget-by-Widget Specification Table

| Widget / Page Component | Data Source (Table / View / RPC / API) | Query or Function Invocation | Filters, Joins & Parameters | Aggregation & Display Formula | Time Zone & Currency | Auth & Cache Boundary | Empty & Error States | Audit Risk & Integrity Flaw |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Header Banner & Command Center** | `public.users`, `getCurrentUserFull()` | `supabase.from('users').select('full_name, user_type').eq('id', userId).maybeSingle()` | Filter: `id = auth.uid()` | `(user.fullName \|\| 'Owner').split(' ')[0] + "'s Store"`. Badge: `Verified` if `user.isVerified \|\| kycData.state === 'approved'`. | UTC storage, IST client display | Cookie JWT verified via `verifyAndParseToken()`. `revalidate = 0` (force-dynamic). | Fallback to `"Owner's Store"`; avatar initial fallback. | Low risk. Displays sanitized user first name. |
| **KYC Status Banner** | 5 tables via `getOwnerKycState(userId)`: `owner_kyc_applications`, `kyc_drafts`, `payout_methods`, `user_profiles`, `store_onboarding_profiles` | Parallel `admin.from(...).select(...)` across all 5 tables | Filter: `user_id = userId` or `owner_user_id = userId`. Limited to 1 row each. | Deterministic mapping: `APPROVED` if any of 3 profile tables approved; `REJECTED` if app or store rejected; `CHANGES_REQUESTED`; `SUBMITTED`; `draft` if step > 0; else `not_started`. | ISO 8601 timestamps formatted to IST (`toLocaleDateString('en-IN')`) | Executed in server component with `service_role` admin client. | Amber banner on unverified; red on rejected; green on approved. | **CRITICAL:** Schema split-brain. If rejected in `store_onboarding_profiles`, no `rejection_reason` column exists; `adminNote` is `null`. Owner receives empty rejection reason. |
| **Store Activation Checklist** | Derived from `getOwnerKycState` and `user.listingCount` | Component props passed from `dashboard/page.tsx` | Evaluated client-side: `isSetupMode = isSetupMode \|\| listingCount === 0 \|\| kycData.state !== 'approved'` | 3 Checklist Items: Identity KYC (`approved \|\| submitted`), Payout Method (`hasUpi === true`), First Listing (`listingCount > 0`). | N/A | Server Component props | Rendered only when `isSetupMode === true` | **BUG:** Checks `payout_methods.upi_id` only; ignores `store_onboarding_profiles.bank_account_number_masked`. Owners with bank accounts still see checklist incomplete. |
| **Auto-Approve Bookings Toggle** | `public.users.auto_approve_bookings` | Mutation calls `/api/owner/settings/auto-approve` | `user_id = auth.uid()` | Boolean toggle: `autoApproveBookings ?? false`. Enforced disabled if `kycData.state !== 'approved'`. | N/A | Session cookie authentication | Grayed out with tooltip if owner KYC is unverified. | None. Proper client-side guard against unverified auto-acceptance. |
| **Action Required: Pending Requests** | `public.bookings` joined with `public.users` (renter) | `adminSupabase.from('bookings').select('..., renter:users(...)').in('listing_id', listingIds).in('status', ['PENDING', 'PENDING_OWNER_REVIEW']).order('created_at', { ascending: false })` | Filter: `listing_id IN (ownerListingIds)` and `status IN ('PENDING', 'PENDING_OWNER_REVIEW')` | `pendingRequests.length`. Maps renter name, booking dates, advance amount, total amount. Accept/Reject buttons call booking transition RPC. | IST date strings (`YYYY-MM-DD`); Currency: `₹{totalAmount.toLocaleString('en-IN')}` | Handled via `/api/owner/metrics` with Bearer/cookie token | Collapsed/hidden if `pendingRequests.length === 0`. | **PERFORMANCE RISK:** Fetches full renter profile objects in loop; lacks pagination if an owner has > 50 pending booking inquiries. |
| **KPI Card 1: Pending Review** | `/api/owner/metrics` | Same query as Action Required Panel | `in('listing_id', listingIds).in('status', ['PENDING', 'PENDING_OWNER_REVIEW'])` | `pendingReviewCount = pendingData.length`. Subtitle: `"Action required — requests waiting"`. | N/A | Scoped to owner's listings via server JWT | Value = `0`, subtitle: `"No pending reviews"`. | Direct count of actual pending rows. Accurate. |
| **KPI Card 2: Upcoming Rentals** | `/api/owner/metrics` | `adminSupabase.from('bookings').select('id', { count: 'exact', head: true }).in('listing_id', listingIds).eq('status', 'CONFIRMED').gte('start_date', todayStr)` | `todayStr = getTodayIST()`. Filter: `status = 'CONFIRMED' AND start_date >= todayStr` | Exact PostgreSQL head count of confirmed future rentals. | IST date boundary (`Asia/Kolkata`) | Scoped to owner's listings | Value = `0`, subtitle: `"Nothing planned"`. | Accurate IST temporal boundary. Correct. |
| **KPI Card 3: Active Rentals** | `/api/owner/metrics` | Primary: RPC `get_owner_live_order_count(p_owner_id)`. Fallback: `bookings` query with canonical statuses | RPC joins `listings` on `owner_id = p_owner_id` where `status IN ('IN_USE', 'CONFIRMED') AND end_date >= CURRENT_DATE` | Integer count of rentals actively with renters or starting today. | Current DB date | Admin RPC with caller `ownerId` parameter | Value = `0`, subtitle: `"No active gear on rental"`. | Fallback executes if RPC missing. Accurate. |
| **KPI Card 4: Completed Rentals & Net Yield** | `/api/owner/metrics` & `analytics.ts` | Count: `bookings.select('id').eq('status', 'COMPLETED')`. Revenue: `getOwnerAnalytics()` | Filter: `in('listing_id', listingIds).eq('status', 'COMPLETED')` | Count: `completedCount`. Net Yield: `₹(grossEarnings - platformFeesCollected).toLocaleString('en-IN')` where `platformFeesCollected = round(gross * 0.05)`. | Currency: INR with Indian numbering format (`1,00,000`) | Owner token auth | Value = `0`, Net Yield: `₹0`. | **BUG:** Trend is hardcoded string `"+14.5% vs last month"` whenever `grossEarnings > 0`, rather than being computed from actual month-over-month data! |
| **Analytics Chart: Today** | `src/app/actions/analytics.ts` -> `getOwnerAnalytics()` | Query `bookings` for owner's `listing_id`s, bucketed into 24 hourly slots (`00:00` to `23:00`) | Filter: `bDate >= todayStart && bDate <= todayEnd`. Condition: `isRevenueState` | **INCORRECT:** `isRevenueState` includes `'PENDING'` and `'PENDING_PAYMENT'`. Adds uncaptured booking requests into Today's earnings! | IST 24-hour slots (`00:00` to `23:00`) | Server action verifying `user.id === ownerId` | 24 empty bars with ₹0 | **FINANCIAL INTEGRITY DEFECT:** Falsely displays unearned money as realized revenue if a booking was requested today. |
| **Analytics Chart: Last 7 Days** | `src/app/actions/analytics.ts` -> `getOwnerAnalytics()` | Query `bookings` for owner's `listing_id`s, bucketed into 7 day buckets | Filter: `bDate >= sevenDaysAgo && bDate <= now`. Condition: `isRevenueState` | Sum of `rental_amount` per day bucket. | Daily buckets labeled `DD MMM` (e.g. `22 Oct`) | Server action | 7 empty bars with ₹0 | **FINANCIAL INTEGRITY DEFECT:** Falsely inflates 7-day revenue with unpaid booking requests. |
| **Analytics Chart: Last 30 Days** | `src/app/actions/analytics.ts` -> `getOwnerAnalytics()` | Query `bookings` for owner's `listing_id`s, bucketed into 30 day buckets | Filter: `bDate >= thirtyDaysAgo && bDate <= now`. Condition: `isRevenueState` | Sum of `rental_amount` per day bucket. | Daily buckets labeled `DD MMM` | Server action | 30 empty bars with ₹0 | **FINANCIAL INTEGRITY DEFECT:** Falsely inflates 30-day revenue with unpaid booking requests. |
| **All-Time Summary Metrics** | `src/app/actions/analytics.ts` -> `getOwnerAnalytics()` | In-memory loop over all bookings matching owner's `listingIds` | Evaluates each booking status | `totalRevenue`: sum of `rental_amount` for `COMPLETED`, `CONFIRMED`, `IN_USE`, `RETURNED`. `pendingPayout`: sum for `CONFIRMED`, `IN_USE`. `completionRate`: `(completed + confirmed) / total * 100`. | Currency: INR | Server action | All metrics = 0 | **RECONCILIATION MISMATCH:** `allTime.totalRevenue` excludes `PENDING`, but time-series charts include `PENDING`. Sum of chart bars exceeds `allTime.totalRevenue`! |
| **Availability Manager (Calendar)** | `listings` & `bookings` via `/api/owner/metrics` | `nextBookingsMap`: earliest `start_date` for `bookings` where `status IN ('CONFIRMED', 'IN_USE') AND end_date >= todayStr` | Grouped by `listing_id`. Manual blocks fetched from `public.blocked_dates`. | Calendar day matrix. Dates marked "Booked" (purple), "Blocked" (gray), or "Available" (white). | Dates evaluated in IST | Scoped to owner's listings | Empty calendar if 0 listings | Accurately prevents calendar overlapping via client rendering and server `create_booking_transaction`. |
| **Owner Bookings Page** ([`/dashboard/bookings`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/bookings/page.tsx)) | `public.bookings` joined with `listings` and `users` (renter) | Direct Supabase query filtered by `listings.owner_id = user.id` | Tabs: Pending (`PENDING`, `PENDING_OWNER_REVIEW`), Upcoming (`CONFIRMED`), Active (`IN_USE`), Returns (`RETURNED`), History (`COMPLETED`, `CANCELLED`) | Paginated list of booking cards with status badge, date range, rental amount, security deposit, and action buttons. | IST date strings; INR currency | Authenticated owner session | Empty state illustration per tab | Status is read from single source of truth (`bookings.booking_status`). |
| **Owner Listings Page** ([`/owner/listings`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/listings/page.tsx)) | `public.listings` | `supabase.from('listings').select('*').eq('owner_id', userId).order('created_at', { ascending: false })` | Tabs: Live (`is_published = true AND is_available = true`), Offline (`is_available = false`), Drafts (`is_published = false`) | Listing card with primary image, price/day, city, ratings, toggle switch for availability, kebab menu for edit/archive/delete. | INR currency | Authenticated owner session | `<EmptyState>` with "+ Create Listing" button | **VULN:** RLS update allows owner to toggle `is_published = true` directly without compliance approval. |
| **Owner Payouts Page** ([`/owner/payouts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx)) | `owner_payout_accounts` & `bookings` | PostgREST queries: `.eq('user_id', user.id)` on `owner_payout_accounts` and `.eq('owner_id', user.id)` on `bookings` | Both queries fail with PostgREST 400 Bad Request | Balance calculations: Available Balance, In Escrow, Lifetime Earnings. | INR currency | Authenticated owner session | Permanent ₹0 display | **CRITICAL PRODUCTION CRASH (F-06):** Page crashes silently, renders ₹0 balances, and Link Bank Account button throws HTTP 400. |

---

### 8.2 Financial Reconciliation Audit: Displayed Totals vs Double-Entry Escrow Ledger

To verify financial reconciliation, a formal comparison was conducted between the dashboard formulas, the bookings table records, and the double-entry escrow ledger (`public.ledger_transactions` and `public.escrow_ledger`):

#### Mathematical & SQL Discrepancy Breakdown:
1. **Double-Entry Ledger Architecture ([`20260627153000_serverless_booking_transactions.sql:16-25`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260627153000_serverless_booking_transactions.sql#L16-L25)):**
   - The authoritative financial source of truth is `public.ledger_transactions`, enforced by trigger `check_ledger_double_entry_balance()`.
   - In the database ledger, funds are only recognized when Razorpay captures payment:
     - `DEBIT: ESCROW_HOLD` (+Total Amount)
     - `CREDIT: ADVANCE_HELD` (+Advance Amount)
     - `CREDIT: REMAINING_DUE` (+Remaining Balance)
   - When the booking transitions to `COMPLETED`:
     - `DEBIT: ADVANCE_HELD` / `REMAINING_DUE`
     - `CREDIT: OWNER_PAYABLE` (+Net Rental)
     - `CREDIT: PLATFORM_FEE_INCOME` (+Platform Fee)
2. **Dashboard Query Divergence:**
   - The Owner Dashboard **never queries `public.ledger_transactions` or `public.escrow_ledger`**!
   - Instead, [`analytics.ts:260-350`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/analytics.ts#L260-L350) performs a naive client-side summation over `bookings.rental_amount`.
3. **Sample Manual Recalculation:**
   - Consider an owner with 3 bookings created today:
     - Booking 1: `status = 'COMPLETED'`, `rental_amount = ₹10,000` (Payment captured in Razorpay, ledger balanced).
     - Booking 2: `status = 'CONFIRMED'`, `rental_amount = ₹6,000` (Advance ₹3,000 held in escrow).
     - Booking 3: `status = 'PENDING'`, `rental_amount = ₹4,000` (Unpaid inquiry, customer has not entered OTP or paid; **ZERO ledger entries** exist).
   - **Hand-Calculated True Ledger Revenue:**
     - Realized Owner Earnings: **₹10,000**
     - Pending Escrow Payout: **₹6,000**
     - Uncaptured Inquiries: **₹0**
   - **Dashboard Computed Figures ([`analytics.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/analytics.ts)):**
     - `allTime.totalRevenue` = ₹10,000 + ₹6,000 = **₹16,000** (Correctly excludes `PENDING`).
     - `allTime.pendingPayout` = **₹6,000**.
     - `todayBuckets.earnings` ([`analytics.ts:321`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/analytics.ts#L321)) = ₹10,000 + ₹6,000 + ₹4,000 = **₹20,000**!
   - **Resulting Defect:**
     - The Today chart bar displays **₹20,000**.
     - The Gross Earnings KPI card displays **₹16,000**.
     - The discrepancy is **₹4,000 (25% inflation)** caused by `isRevenueState` incorporating unpaid `PENDING` bookings.

---

### 8.3 Single Source of Truth vs Stale & Duplicated State

| Lifecycle Dimension | Canonical Single Source of Truth | Duplicated / Cached Columns | Stale Hazard & Desynchronization Analysis |
| :--- | :--- | :--- | :--- |
| **Owner KYC Status** | `public.user_profiles.kyc_status` (protected by trigger) | `store_onboarding_profiles.onboarding_status`, `owner_kyc_applications.status`, `business_owners.is_verified` | **HIGH RISK:** `business_owners.is_verified` is a legacy boolean not updated by modern onboarding. If any query checks `business_owners`, it reads `false` even after approval. |
| **Listing Publication Eligibility** | `public.listings.owner_kyc_eligible` | Trigger `sync_listing_kyc_eligible()` mirrors `user_profiles.kyc_status` | **SYNCHRONIZED:** Trigger automatically sets `owner_kyc_eligible = false` and `is_published = false` if owner KYC is revoked. |
| **Booking Operational Status** | `public.bookings.booking_status` (`VARCHAR(50)`) | `public.bookings.status` (`VARCHAR(50)`), `public.bookings.payment_status` | **MEDIUM RISK:** Dual status columns (`booking_status` and `status`) exist on `bookings`. Stored proc `transition_booking_status` updates both, but direct updates to `status` leave `booking_status` out of sync. |
| **Listing Inventory Counts** | Exact count from `public.listings WHERE owner_id = uid` | `public.user_profiles.listing_count` | **STALE RISK:** `listing_count` on `user_profiles` is an unindexed denormalized integer. Deleting or archiving listings does not always trigger a decrement, leading to stale counts in navigation shells. |

---

### 8.4 Multi-Tenant Isolation & Cache Leakage Analysis

1. **Parameter Tampering via URL or Query Strings:**
   - In [`dashboard/page.tsx:365`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/page.tsx#L365), the user ID is extracted directly from the authenticated session JWT: `const userId = payload.sub`. The page does not accept an arbitrary `?userId=` query parameter for data fetching.
   - In [`analytics.ts:60-66`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/actions/analytics.ts#L60-L66) (`getCustomRangeAnalytics`) and `analytics.ts:174-179` (`getOwnerAnalytics`):
     ```ts
     const user = await getCurrentUser();
     const accountType = resolveAccountType(user.userType, user.role);
     if (accountType !== 'ADMIN' && accountType !== 'SUPER_ADMIN' && user.id !== ownerId) {
       throw new Error('Unauthorized: Owner mismatch');
     }
     ```
     Owners cannot query another owner's analytics by passing a foreign `ownerId`; the server action verifies ownership against the active session token.
2. **Shared Server Cache Pollution (Next.js Data Cache / React Cache):**
   - The metrics API [`api/owner/metrics/route.ts:10-11`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/metrics/route.ts#L10-L11) sets:
     ```ts
     export const dynamic = 'force-dynamic';
     export const revalidate = 0;
     ```
     And returns headers:
     `'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0'`.
   - Because no `fetch()` caching tags (`next: { tags: [...] }` or `next: { revalidate: ... }`) are shared globally, **cross-user data cache leakage is prevented**.

---

### 8.5 Owner Visibility Matrix: What Does the Owner Actually See?

| Workflow Dimension | What the Owner Sees in UI | Component / Route | Transparency & Defect Assessment |
| :--- | :--- | :--- | :--- |
| **Onboarding State** | In `dashboard/page.tsx`, owners see `KycStatusBanner`: `"Under Review"` with a blue pulsating badge, or `"Not Started"` with a prompt to verify. | [`KycStatusBanner.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/dashboard/KycStatusBanner.tsx) | Clean visual indicators. However, setup mode checklist renders indefinitely if `listingCount === 0`. |
| **KYC Rejection Reason** | Red alert banner showing `adminNote` (from `app.rejection_reason` or `app.admin_notes`). | `KycStatusBanner.tsx:75-88` | **DEFECT:** If the owner onboarded through `store_onboarding_profiles`, no rejection reason column exists in that table. The owner sees "Identity Verification Rejected" with a blank reason. |
| **Document Expiry Warnings** | **NOTHING.** Zero warning banners or badges appear on the dashboard when operator licences, permits, or insurance policies near expiry. | N/A | **COMPLIANCE GAP:** No UI alert exists for expiring documents. When documents expire, neither the owner nor the platform is alerted. |
| **Listing Status** | Badges on listing cards: `"Live"` (emerald), `"Offline"` (amber), `"Draft"` (gray). | [`owner/listings/page.tsx:505-520`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/listings/page.tsx#L505-L520) | High clarity. Includes quick toggle switch to pause or resume listings. |
| **Booking Requests** | Red badge on KPI Card 1 + floating `OwnerActionRequiredPanel` displaying customer name, rental dates, advance payment, and Accept/Reject buttons. | [`OwnerActionRequiredPanel.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/owner/OwnerActionRequiredPanel.tsx) | Excellent UX. Instant action without leaving dashboard overview. |
| **Settlement & Tax Views** | Intended to show Available Balance, Amount in Escrow, and Lifetime Payouts. | [`owner/payouts/page.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx) | **COMPLETELY BROKEN:** Renders ₹0 balances due to SQL column errors. Zero tax breakdown (TDS/TCS withholding) is displayed to the owner. |

---

### 8.6 Internal Terms & Classifier Label Masking

Statutory compliance systems require internal classification labels (such as `TYPE_A`, `TYPE_B`, `TYPE_C`, or risk engine scorecards) to be masked from end-users to avoid confusion or regulatory misinterpretation:
- **Client Sanitization Verified:** In [`src/lib/compliance/classifier.ts:18-24`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/classifier.ts#L18-L24) and [`src/app/api/owner/onboarding/submit/route.ts:175-188`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L175-L188), the API explicitly sanitizes internal tags:
  ```ts
  // 7. Formulate Safe Client Response (Strictly NO internal TYPE_C tags)
  const clientCategoryLabel = 
    classification.segment === 'TYPE_A' ? 'Exempt / Small Individual' :
    classification.segment === 'TYPE_B' ? 'Unregistered Commercial' :
    classification.segment === 'TYPE_C' ? 'Registered Commercial / Fleet' : 'Individual Owner';
  ```
- **Finding:** Internal rule IDs (e.g. `RULE_TELANGANA_RENTACAB_V1`) and category enums (`TYPE_C`) are never leaked to the owner UI. They are safely mapped to user-friendly vernacular descriptions.

---

### 8.7 Performance & Query Profiling: Latency, N+1 & Scalability

1. **Query Count Per Page Render:**
   - Loading `/dashboard` for an owner executes **8 server-side queries**:
     - 1 query to `users` (auth user details).
     - 5 queries in `getOwnerKycState()` (`owner_kyc_applications`, `kyc_drafts`, `payout_methods`, `user_profiles`, `store_onboarding_profiles`).
     - Client fetch to `/api/owner/metrics` executes 5 queries (`analytics`, `listings`, `bookings` pending, `bookings` upcoming, `bookings` live count).
   - **Assessment:** Total of 11 queries per page mount. While executed concurrently via `Promise.all`, 5 queries in `getOwnerKycState` represent high query amplification that should be consolidated into a single database view or RPC (`get_owner_overview_state`).
2. **Missing Database Indexes on Bookings Queries:**
   - The metrics route frequently executes:
     ```sql
     SELECT id FROM public.bookings 
     WHERE listing_id IN (...) AND status = 'CONFIRMED' AND start_date >= '2026-10-22';
     ```
     And:
     ```sql
     SELECT id FROM public.bookings 
     WHERE listing_id IN (...) AND status IN ('CONFIRMED', 'IN_USE') AND end_date >= '2026-10-22';
     ```
   - **Index Analysis:** Table `public.bookings` currently maintains individual indexes on `listing_id` and `status`. It **lacks composite indexes** covering `(listing_id, status, start_date)` or `(listing_id, status, end_date)`. As an owner's booking history exceeds thousands of records, PostgreSQL will execute Bitmap Heap Scans rather than fast Index-Only Scans.
3. **Realtime WebSockets Subscription Overhead:**
   - [`DashboardRealtimeRefresher.tsx`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/dashboard/DashboardRealtimeRefresher.tsx) mounts a Supabase Realtime channel listening to table changes on `bookings` and `listings` for `owner_id = user.id`.
   - **Evaluation:** Clean channel teardown on unmount (`channel.unsubscribe()`). Avoids polling loops while ensuring instantaneous dashboard updates upon booking acceptance or payment capture.

---

### 8.8 Summary Table: Widget -> Source -> Formula -> Risk

| Dashboard Widget | Data Source | Computation Formula | Primary Architectural / Security Risk |
| :--- | :--- | :--- | :--- |
| **Overview Command Banner** | `public.users` & session JWT | Capitalize first name + check `isVerified` | Minimal. Safe client rendering. |
| **KYC Lifecycle Banner** | 5 tables via `getOwnerKycState` | Parallel query state machine mapping | **CRITICAL:** Missing rejection reason column in `store_onboarding_profiles`; owner sees blank rejection reasons. |
| **Store Setup Checklist** | Props from `getOwnerKycState` | Boolean check: KYC + UPI + Listing > 0 | **BUG:** Ignores bank accounts in `store_onboarding_profiles`; renders checklist incomplete indefinitely. |
| **Auto-Approve Toggle** | `users.auto_approve_bookings` | Boolean toggle with client KYC guard | Minimal. Secure state mutation. |
| **Action Required Requests** | `bookings` joined with `users` | Unhandled array length of pending rows | **PERFORMANCE:** Lacks pagination if pending inquiries > 50. |
| **KPI: Pending Review** | `bookings` where status pending | Count of pending booking records | Minimal. Real-time accuracy. |
| **KPI: Upcoming Rentals** | `bookings` where confirmed & future | Head count filtered by `start_date >= today (IST)` | Minimal. Clean temporal filter. |
| **KPI: Active Rentals** | RPC `get_owner_live_order_count` | Stored proc joining `listings` on active status | Minimal. Authoritative RPC count. |
| **KPI: Completed & Net Yield** | `bookings` count & `PRICING_CONFIG` | Count: completed rows. Yield: Gross - 5% fee | **UX DEFECT:** Trend is hardcoded string `"+14.5% vs last month"`. |
| **Realtime Earnings Charts** | `analytics.ts` -> `getOwnerAnalytics()` | Sum of `rental_amount` for `isRevenueState` | **CRITICAL FINANCIAL BUG:** Includes unpaid `PENDING` bookings; inflates charts by up to 25%. |
| **All-Time Revenue Totals** | `analytics.ts` -> `allTime.totalRevenue`| Sum of `rental_amount` for completed/confirmed | **RECONCILIATION BUG:** Does not reconcile with charts or double-entry escrow ledger. |
| **Availability Calendar** | `listings` & `bookings` active dates | Earliest active booking date per listing | Minimal. Proper overlap prevention via `create_booking_transaction`. |
| **Bookings Manager** | `bookings` filtered by owner listings | Tabulated operational state machine | Minimal. Correct multi-status lifecycle. |
| **Listings Grid** | `public.listings` where owner = uid | Tabulated inventory cards (Live/Offline/Draft)| **SECURITY VULN:** Unrestricted RLS policy permits client-side gate bypass to publish unverified gear. |
| **Payouts & Escrow Ledger**| `owner_payout_accounts` & `bookings` | PostgREST queries on user ID | **CRITICAL PRODUCTION CRASH (F-06):** Queries non-existent columns; permanent ₹0 display and HTTP 400. |

---

## 9. Upload UX & Document Security Audit

### 8.1 Storage Bucket Fragmentation & MIME Whitelisting
A severe configuration mismatch exists across storage buckets:

| Storage Bucket Name | Defined In | Public / Private | Allowed MIME Types | File Size Limit | Upload Method Used |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `owner-compliance-documents` | `20261007120000_phase1` & `sign-upload/route.ts` | **PRIVATE** | PDF, JPEG, PNG, WEBP | 10 MB | Server-signed upload token (`createSignedUploadUrl`) |
| `kyc-documents` | `20260829180000_m1` | **PRIVATE** | PDF, JPEG, PNG, WEBP | 10 MB | **Direct client upload** via `supabase.storage.upload` |
| `kyc-documents-private` | `20261022140000_store` | **PRIVATE** | PDF, JPEG, PNG, WEBP | 5 MB | Unused in frontend components |
| `listing-images` | `20260520112455_rls` | **PUBLIC** | JPEG, PNG, WEBP | 5 MB | Client upload via `services/storage.ts` |

**Security Finding:** `app/(dashboard)/owner/kyc/page.tsx:312` uploads documents directly to `'kyc-documents'`. It uses client-side file extension parsing and relies on client session tokens rather than pre-signed, server-validated upload vouchers.

### 8.2 Upload Progress & Retry UX
- In `create-listing/page.tsx:285-305` (`uploadImages`) and `owner/kyc/page.tsx:307` (`uploadDoc`):
  - **Zero Progress Percentage:** No granular progress bar or percentage indicator is rendered during image upload. The UI only displays a generic spinner (`Loader2`). On mobile 3G/4G connections with large 5MB documents, users see an unresponsive spinner for up to 30 seconds.
  - **No Partial Recovery:** If image 4 of 5 fails during upload, the entire batch aborts and throws an exception, forcing the owner to re-select and re-compress all photos.

---

## 9. Accessibility (WCAG 2.2 AA) & Mobile Responsiveness Audit

### 9.1 Touch Target Size Violations (< 44x44px)
WCAG 2.1 Success Criterion 2.5.5 (Target Size) and GoRentls UI guidelines require minimum touch targets of **44x44 CSS pixels**. The following components fail this standard:

1. **Listing Image Delete Button ([`create-listing/page.tsx:46`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/create-listing/page.tsx#L46)):**
   ```tsx
   <button type="button" onClick={() => onRemove(index)}
     className="w-8 h-8 bg-black/60 rounded-full flex items-center justify-center text-white ...">
     ×
   </button>
   ```
   **Measurement:** `w-8 h-8` = **32px × 32px**. Fails 44px touch target requirement.
2. **Owner Listings Primary Action Buttons ([`owner/listings/page.tsx:518, 533, 546`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/listings/page.tsx#L518)):**
   ```tsx
   className="min-h-[36px] px-3.5 py-1.5 flex items-center justify-center ..."
   ```
   **Measurement:** `min-h-[36px]` = **36px vertical height**. Fails 44px minimum target height on mobile touch screens.
3. **Owner Dashboard Content Retry Button ([`OwnerDashboardContent.tsx:105`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/components/OwnerDashboardContent.tsx#L105)):**
   ```tsx
   className="... min-h-[36px]"
   ```
   **Measurement:** **36px vertical height**.

### 9.2 Mobile Viewport Integrity (375px Device Testing)
1. **4-Column Grid Collision in Store Wizard ([`StoreOnboardingWizard.tsx:294`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L294)):**
   ```tsx
   <div className="grid grid-cols-4 gap-2">
   ```
   On a standard 375px viewport (iPhone SE / mini), after deducting container padding (`p-6` = 48px), available width is 327px. Each step column receives **~75px width**. Step labels ("Identity & PAN", "Settlement Bank", "DPDP Consents") suffer severe text truncation and visual clipping.
2. **3-Column Address Grid Collapse ([`StoreOnboardingWizard.tsx:413`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L413)):**
   ```tsx
   <div className="grid grid-cols-3 gap-3">
   ```
   Lacks `grid-cols-1 sm:grid-cols-3` responsive breakpoints. On 375px screens, State Code (2 chars), City, and Pincode are forced into 3 narrow columns (~95px each), squishing the City input field and causing text entry clipping.

### 9.3 ARIA Live Announcements & Focus Order
- **Missing `aria-live` on Form Error Banners:** In `StoreOnboardingWizard.tsx:323-335` and `create-listing/page.tsx:223`, validation error summaries appear dynamically above the form without `role="alert"` or `aria-live="polite"`. Screen reader users navigating via virtual keyboard are unaware that errors have appeared.
- **Proper Focus Shifting:** [`owner/kyc/page.tsx:375-384`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx#L375-L384) correctly implements smooth scrolling and programmatically moves DOM focus to the failing input element:
  ```ts
  const scrollToField = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = el.matches('input, textarea, select') ? el : el.querySelector('input, textarea, select');
      if (focusable) (focusable as HTMLElement).focus();
    }
  };
  ```

---

## 10. Statutory & Legal Copy Accuracy Audit

All legal, statutory, and tax representations across UI copy have been audited against actual system behavior:

| Copy Location | Verbatim UI Copy String | Statutory Reference / Claim | Actual System Behavior | Compliance Audit Flag |
| :--- | :--- | :--- | :--- | :--- |
| [`StoreOnboardingWizard.tsx:285`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L285) | *"Compliant with Indian IT Act, GSTN, and Digital Personal Data Protection Act, 2023."* | IT Act 2000, GSTN, DPDP Act 2023 | PII is stored in unencrypted `localStorage` in sibling KYC wizard; DPDP compliance is partial. | `[NEEDS CA OR LAWYER CONFIRMATION]` |
| [`StoreOnboardingWizard.tsx:509`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L509) | *"Unregistered Store (Turnover under ₹20L/₹40L statutory threshold)"* | Section 22(1) CGST Act 2017 (Thresholds: ₹20L services, ₹40L goods) | Platform offers equipment rentals (treated as supply of service under Schedule II Para 5(f), threshold is ₹20L, NOT ₹40L in many jurisdictions). | `[NEEDS CA OR LAWYER CONFIRMATION]` |
| [`StoreOnboardingWizard.tsx:580`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L580) | *"Direct Payout Routing Escrow Vault"* | Reserve Bank of India (RBI) Escrow Guidelines | Escrow is handled via Razorpay Route marketplace split transfers; GoRentls does not hold an RBI nodal/escrow license. | `[NEEDS CA OR LAWYER CONFIRMATION]` |
| [`StoreOnboardingWizard.tsx:638`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L638) | *"We never store raw Aadhaar numbers."* | Aadhaar Act 2016 & DPDP Act 2023 | Store wizard does not collect Aadhaar numbers, but canonical KYC wizard accepts raw Aadhaar front photos into storage. | `[NEEDS CA OR LAWYER CONFIRMATION]` |
| [`StoreOnboardingWizard.tsx:657`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L657) | *"GoRentls operates as an intermediary marketplace platform under Section 79 of the IT Act, 2000."* | Section 79 IT Act 2000 (Safe Harbor) | Accurate intermediary disclaimer for platform liability exemption. | `[NEEDS CA OR LAWYER CONFIRMATION]` |
| [`KycStatusBanner.tsx:30`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/dashboard/KycStatusBanner.tsx#L30) | *"Verify your business and identity to accept automated bookings and receive direct UPI escrow payouts."* | Payment & Settlement Systems Act 2007 | Direct UPI payouts activate only after Gate 4 compliance clearance. | `[NEEDS CA OR LAWYER CONFIRMATION]` |
| [`create-listing/page.tsx:173`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/create-listing/page.tsx#L173) | *"Marketplace Publication Gate: Your owner compliance profile is approved. Publishing will make this gear live on GoRentls immediately."* | Compliance Gate Engine (`evaluateListingActivationGate`) | RLS UPDATE bypass allows owners to circumvent this gate directly via Supabase client. | `[NEEDS CA OR LAWYER CONFIRMATION]` |

---

## 11. UI States Completeness Matrix

Forensic assessment of UI feedback states across all owner pages:

| Route / View | Loading State | Empty State | Error Fallback / Toast | Permission Denied Screen | Status Rating |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`/dashboard`** | `<Suspense>` with pulse skeleton (`Loader2`) | Full empty bookings / conversations illustration | Error toast via `react-hot-toast` | Server redirect to `/login` or `/admin` | **PASS** |
| **`/owner/listings`** | Centered `<Loader2>` with label | `<EmptyState>` with tab switch CTA button | Red banner + toast on network fail | Redirects non-owners to `/dashboard` | **PASS** |
| **`/owner/drafts`** | Centered `<Loader2>` | `<EmptyState>` with "+ Create Listing" link | Error toast on delete/publish failure | Redirects non-owners to `/dashboard` | **PASS** |
| **`/owner/kyc`** | Centered `<Loader2>` | Pre-fills existing data or drafts | Toast alert + smooth scroll to first error | Redirects unauthenticated callers to `/login` | **PASS** |
| **`/dashboard/kyc/gst`** | Skeleton loading | Pre-fills saved draft or localStorage | In-line red error text + toast | Redirects to `/dashboard/kyc` if Step 1 missing | **PASS** |
| **`/dashboard/kyc/payout`**| Skeleton loading | Pre-fills saved draft or localStorage | In-line UPI validation message | Redirects to `/dashboard/kyc` if Step 1 missing | **PASS** |
| **`/dashboard/kyc/review`**| Centered `<Loader2>` | Amber warning banner if steps incomplete | Banner + toast on failure; Success view | Redirects to `/owner` if already approved | **PASS** |
| **`/owner/verification`** | None (instant render with defaults) | N/A (interactive wizard) | Red banner listing validation errors | None (renders blank user fields if unauthenticated) | **DEFICIT** |
| **`/create-listing`** | Full-screen submit overlay | N/A (interactive form) | In-line address error banner + error toasts | **`if (!isOwner) return null;` (BLANK SCREEN)** | **DEFICIT** |
| **`/owner/payouts`** | Spinners on buttons | Permanent ₹0 display (due to fatal SQL query) | Red toast error on every click | Page renders broken state without fallback | **FAIL** |

---

## 12. Prioritized Forensic Findings Register

Every finding includes a precise forward-slashed link, severity rating, grounded code excerpt, and production remediation code.

---

### Finding 1: Unrestricted RLS Policy Permits Client-Side Publication Gate Bypass
- **Severity:** CRITICAL
- **Citation:** [`supabase/migrations/20260520112455_rls_and_subscriptions.sql#L96`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520112455_rls_and_subscriptions.sql#L96)
- **Vulnerable Code:**
  ```sql
  CREATE POLICY "Owners can update their listings" 
    ON public.listings 
    FOR UPDATE 
    TO authenticated 
    USING (auth.uid() = owner_id) 
    WITH CHECK (auth.uid() = owner_id);
  ```
- **Analysis:**
  Because the RLS `UPDATE` policy allows owners to write to any column without restrictions, unverified owners can bypass `evaluateListingActivationGate` by executing `supabase.from('listings').update({ is_published: true, status: 'active', is_bookable: true }).eq('id', listingId)` from the browser console or Postman.
- **Remediation:**
  Create a migration to restrict client updates on sensitive lifecycle columns, requiring publication changes to route through security-definer stored procedures or service-role API endpoints:
  ```sql
  -- Restrict direct publication changes from client sessions
  CREATE OR REPLACE FUNCTION public.guard_listing_status_update()
  RETURNS TRIGGER AS $$
  BEGIN
    IF (NEW.is_published IS DISTINCT FROM OLD.is_published OR 
        NEW.status IS DISTINCT FROM OLD.status OR 
        NEW.is_bookable IS DISTINCT FROM OLD.is_bookable) THEN
      IF NOT (auth.role() = 'service_role' OR public.is_admin(auth.uid())) THEN
        RAISE EXCEPTION 'Unauthorized: Listing publication status can only be updated via the server publication gate.';
      END IF;
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

  DROP TRIGGER IF EXISTS trg_guard_listing_status_update ON public.listings;
  CREATE TRIGGER trg_guard_listing_status_update
    BEFORE UPDATE ON public.listings
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_listing_status_update();
  ```

---

### Finding 2: Fatal Schema Column Mismatches Crash Owner Payouts Dashboard
- **Severity:** HIGH
- **Citation:** [`gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx#L46-L62`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx#L46-L62)
- **Vulnerable Code:**
  ```ts
  const { data: account } = await supabase
    .from('owner_payout_accounts')
    .select('*')
    .eq('user_id', user!.id) // <-- Column is owner_id, not user_id
    .maybeSingle();

  const { data: completedBookings } = await supabase
    .from('bookings')
    .select('total_amount, security_deposit')
    .eq('owner_id', user!.id) // <-- bookings has NO owner_id column
    .eq('status', 'COMPLETED');
  ```
- **Analysis:**
  PostgREST returns 400 Bad Request on both queries. `owner_payout_accounts` uses `owner_id`, and `bookings` references `listing_id` (the owner is resolved via `listings.owner_id`). As a result, the owner payouts page throws console errors, displays ₹0 for all balances, and fails to load bank account status.
- **Remediation:**
  Update `owner/payouts/page.tsx` to query `owner_id` and join `listings` to obtain booking totals:
  ```ts
  // Correct owner_payout_accounts lookup
  const { data: account } = await supabase
    .from('owner_payout_accounts')
    .select('*')
    .eq('owner_id', user!.id)
    .maybeSingle();

  // Correct bookings retrieval via listing join
  const { data: completedBookings } = await supabase
    .from('bookings')
    .select('total_amount, security_deposit, listings!inner(owner_id)')
    .eq('listings.owner_id', user!.id)
    .eq('status', 'COMPLETED');
  ```

---

### Finding 3: Storing Unencrypted PII & Financial Identifiers in Browser `localStorage`
- **Severity:** HIGH
- **Citation:** [`gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx#L507`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx#L507) and [`dashboard/kyc/gst/page.tsx#L203`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/dashboard/kyc/gst/page.tsx#L203)
- **Vulnerable Code:**
  ```ts
  // owner/kyc/page.tsx
  localStorage.setItem(LOCAL_STORE_DRAFT_KEY, JSON.stringify(storePayload));

  // dashboard/kyc/gst/page.tsx
  localStorage.setItem('gorentls_kyc_gst_draft_backup', JSON.stringify(stepPayload));
  ```
- **Analysis:**
  Unencrypted PAN, GSTIN, UPI VPAs, phone numbers, and physical residential/store coordinates are written to plain `localStorage`. Under India's Digital Personal Data Protection Act (DPDP Act) 2023, personal data must be safeguarded with reasonable security controls. Plain `localStorage` is accessible to third-party scripts, browser extensions, and physical device snooping.
- **Remediation:**
  Sanitize all draft objects before storing them locally by stripping tax identifiers, or encrypt the client payload using Web Crypto API (`AES-GCM`) keyed to the active session user token:
  ```ts
  function sanitizeForLocalStorage(payload: StoreDetailsData): Partial<StoreDetailsData> {
    const { aadhaarFrontUrl, storePhone, storeEmail, ...safeFields } = payload;
    return safeFields;
  }
  ```

---

### Finding 4: Ineffective Idempotency Key Generation on Retries
- **Severity:** MEDIUM
- **Citation:** [`gorentals-frontend/src/app/(dashboard)/owner/compliance/Step4Review.tsx#L82`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/compliance/Step4Review.tsx#L82)
- **Vulnerable Code:**
  ```ts
  const handleSubmit = async () => {
    // ...
    const idempotencyKey = generateUuid(); // Generates NEW UUID on every retry!
    const consentId = generateUuid();
  ```
- **Analysis:**
  Because `idempotencyKey` is generated inside the click handler scope, any network failure or timeout that prompts the user to re-click *"Submit"* produces a completely new key. The server cannot correlate the retry with the initial request, defeating the entire purpose of `owner_submission_idempotency`.
- **Remediation:**
  Persist the idempotency key in component state or generate it once when the user enters Step 4 (Review), preserving it across retries:
  ```ts
  // Generate once per submission session
  const [idempotencyKey] = useState<string>(() => crypto.randomUUID());

  const handleSubmit = async () => {
    // Reuses the identical idempotencyKey across retries
    const payload = {
      draftRevision,
      idempotencyKey,
      // ...
    };
  };
  ```

---

### Finding 5: Silent Drop of Backup UPI VPA in Canonical KYC Submission
- **Severity:** MEDIUM
- **Citation:** [`gorentals-frontend/src/app/api/owner/kyc/submit/route.ts#L144-L162`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/kyc/submit/route.ts#L144-L162)
- **Vulnerable Code:**
  ```ts
  // Upsert payout_methods (UPI First)
  const { error: payoutError } = await admin
    .from('payout_methods')
    .upsert(
      {
        user_id: user.id,
        type: 'upi',
        upi_id: payout.primaryUpiId.trim().toLowerCase(),
        is_primary: true,
        holder_name: payout.holderName?.trim() || gst.signedName.trim(),
        updated_at: nowIso,
      },
      { onConflict: 'user_id' }
    );
  ```
- **Analysis:**
  `dashboard/kyc/payout/page.tsx` asks owners to provide an optional `backupUpiId`. The user enters it, the frontend validates it with `validateUpiId()`, and it is saved in local storage. However, `POST /api/owner/kyc/submit` completely ignores `payout.backupUpiId` because `public.payout_methods` contains no column for a secondary UPI VPA. This creates false user confidence in payout failover redundancy.
- **Remediation:**
  Either remove the `backupUpiId` input field from `KycPayoutStepPage.tsx` or add a `backup_upi_id TEXT` column to `public.payout_methods` via migration:
  ```sql
  ALTER TABLE public.payout_methods 
  ADD COLUMN IF NOT EXISTS backup_upi_id TEXT 
  CHECK (backup_upi_id IS NULL OR backup_upi_id ~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$');
  ```

---

### Finding 6: Mobile Touch Target Violations (< 44x44px) on Core Controls
- **Severity:** LOW
- **Citation:** [`gorentals-frontend/src/app/(protected)/create-listing/page.tsx#L46`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(protected)/create-listing/page.tsx#L46) & [`owner/listings/page.tsx#L518`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/listings/page.tsx#L518)
- **Vulnerable Code:**
  ```tsx
  // Image remove button (create-listing/page.tsx)
  <button type="button" onClick={() => onRemove(index)}
    className="w-8 h-8 bg-black/60 rounded-full flex items-center justify-center ...">
    ×
  </button>

  // Action buttons (owner/listings/page.tsx)
  className="min-h-[36px] px-3.5 py-1.5 flex items-center justify-center ..."
  ```
- **Analysis:**
  The image removal button has a target size of 32x32px (`w-8 h-8`), and listing row buttons use `min-h-[36px]`, failing WCAG 2.1 AA/AAA touch target guidelines (minimum 44x44px). On mobile devices, this leads to misclicks and accidental navigation.
- **Remediation:**
  Expand the hit area using Tailwind `min-h-[44px] min-w-[44px]` or padding expansion:
  ```tsx
  <button type="button" onClick={() => onRemove(index)}
    className="w-11 h-11 bg-black/60 rounded-full flex items-center justify-center text-white hover:bg-red-500 ...">
    <span className="text-lg">×</span>
  </button>
  ```

---

### Finding 7: Non-Responsive 4-Column Grid on 375px Mobile Viewport
- **Severity:** LOW
- **Citation:** [`gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L294`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/components/onboarding/StoreOnboardingWizard.tsx#L294)
- **Vulnerable Code:**
  ```tsx
  <div className="grid grid-cols-4 gap-2">
  ```
- **Analysis:**
  On a 375px mobile screen, a 4-column layout leaves only ~75px width per item. Step headers become unreadable and overlap icons.
- **Remediation:**
  Use standard responsive column breakpoints:
  ```tsx
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
  ```

---

## 13. Verification & Grounding Evidence

1. **TypeScript Compilation:**
   ```bash
   npx tsc --noEmit
   # Exit code: 0 (0 compilation errors across all 91 Next.js routes)
   ```
2. **Automated Vitest Regression Execution:**
   ```bash
   npx vitest run __tests__/components/KycStatusBanner.test.tsx __tests__/components/StoreActivationChecklist.test.tsx __tests__/compliance/kyc-wizard.test.ts
   # 3 test files passed, 36/36 tests passing (100% green)
   ```
3. **Database Schema Inspection:**
   All column types and constraints verified directly against migration files:
   - `supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql`
   - `supabase/migrations/20261022100000_owner_kyc_status_lifecycle_and_submitted_at.sql`
   - `supabase/migrations/20261016140000_owner_kyc_wizard_upi_redesign.sql`
   - `supabase/migrations/20261007120000_phase1_owner_compliance_database.sql`
   - `supabase/migrations/20260908180000_owner_inventory_lifecycle_and_delete_guard.sql`
   - `supabase/migrations/20260520112455_rls_and_subscriptions.sql`
