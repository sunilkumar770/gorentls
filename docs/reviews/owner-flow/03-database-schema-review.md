# 03 — Principal PostgreSQL / Supabase Schema Forensic Review

**Document ID:** GO-RENTLS-DB-03  
**Review Type:** Principal Database Engineer & Supabase Architect Forensic Evaluation  
**Author Archetype:** Principal PostgreSQL / Supabase Engineer  
**Database Engine:** PostgreSQL 15+ (Supabase Managed Engine with PostgREST, Auth, Storage, and Realtime)  
**Total Migrations Audited:** 92 (`supabase/migrations/20260520105541_init_schema.sql` through `20261022140000_store_onboarding_real_data_readiness.sql`)  
**Domain Entities Under Review:** Owner Accounts, Store Profiles, Listings, Bookings, Payments, Invoicing, KYC Verification, Tax Profiles, GST Registrations, Payouts, Double-Entry Ledgers, and Statutory Consents.  
**Deliverable File Path:** `docs/reviews/owner-flow/03-database-schema-review.md`  

---

## Executive Summary & Forensic Scorecard

An exhaustive, code-grounded forensic audit of the PostgreSQL schema and Supabase configurations in GoRentls was conducted across all 92 SQL migration files in `supabase/migrations/`, frontend data-access calls in `gorentals-frontend/src/`, and TypeScript contracts.

The database layer exhibits high-integrity transaction boundaries and concurrency safeguards in specialized components—specifically, PostgreSQL `btree_gist` kernel exclusion locks preventing double-bookings, an effective-dated statutory tax configuration engine, and a deferred-constraint double-entry general ledger.

However, multiple rapid development phases between May 2026 and October 2026 have produced **severe architectural split-brains, duplicate domain representations, unindexed foreign keys, silent data drop vulnerabilities, and statutory compliance traps**. Crucially, the platform operates **three parallel tax profile tables, four separate payout/bank tables, three disconnected draft mechanisms, and three distinct storage buckets**, resulting in desynchronized state machines, PostgREST 400 runtime errors, and silent failure of statutory consent recording under the Digital Personal Data Protection Act (DPDP Act) 2023.

### Forensic Metric Scorecard

| Dimension | Rating | Key Finding Summary |
| :--- | :---: | :--- |
| **Schema Normalization & SSoT** | **POOR** | 5 critical split-brains across Tax, Bank, Drafts, Consents, and KYC status. Multiple dual-status columns. |
| **Business Constraint Enforcement** | **MODERATE** | Solid GiST exclusion locks and GSTIN regexes; however, partial unique indexes for versioning leave gaps in active rows and default bank accounts. |
| **Append-Only Integrity** | **POOR** | `owner_consent_logs` and `ledger_postings` lack append-only triggers. `ledger_transactions` permits unsealed mutation before booking completion. |
| **Financial & Temporal Precision** | **POOR** | Extreme precision dichotomy: Legacy tables store Decimal Rupees (`NUMERIC(12,2)`); modern engine stores Integer Paise (`BIGINT`). High risk of 100x pricing drift. `DATE` columns in bookings lack timezone context. |
| **Query Performance & Indexing** | **MODERATE** | 32 foreign keys lack leading B-tree indexes; key API workflows execute 5-table N+1 fanout queries and sequential scans on unindexed sorting columns. |
| **Deletion & DPDP Retention** | **CRITICAL** | `private.enforce_append_only()` unconditionally blocks Section 12 DPDP erasure requests. `store_onboarding_profiles` stores raw plaintext PAN and lacks FK to users. |
| **Migration & Type Drift** | **CRITICAL** | Zero automated type safety: `database.types.ts` is completely absent. Supabase client is untyped (`createClient`). 87% of migrations lack rollback scripts. |

---

## 1. Domain Schema Inventory

A comprehensive catalog of all 32 core relational tables spanning owner onboarding, store management, vehicle listings, payouts, KYC verification, taxation, and bookings across `supabase/migrations/`:

### 1.1 Owner, Store & Core Identity Tables

#### 1. `public.users`
- **Origin Migration:** [`supabase/migrations/20260520105541_init_schema.sql#L63-L72`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L63-L72)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Columns:** `email VARCHAR(255) NOT NULL UNIQUE`, `user_type VARCHAR(20) NOT NULL DEFAULT 'RENTER' CHECK (user_type IN ('RENTER', 'OWNER', 'ADMIN', 'SUPER_ADMIN'))`, `full_name VARCHAR(255) NOT NULL`, `phone VARCHAR(20)`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Constraints:** `uq_users_email UNIQUE (email)`, `chk_users_user_type CHECK`
- **Indexes:** `idx_users_email (email)`, `idx_users_user_type (user_type)`
- **Triggers:** `trg_users_updated_at` (calls `update_updated_at_column()`), `trg_sync_claims_on_users` (calls `sync_user_app_metadata_claims()`)
- **RLS:** Enabled.

#### 2. `public.user_profiles`
- **Origin Migration:** [`supabase/migrations/20260520105541_init_schema.sql#L75-L91`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L75-L91), amended in `20261017000000`, `20261022100000`
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE`
- **Columns:** `profile_picture TEXT`, `bio TEXT`, `date_of_birth DATE`, `address TEXT`, `city VARCHAR(100)`, `state VARCHAR(100)`, `pincode VARCHAR(10)`, `kyc_status VARCHAR(20) NOT NULL DEFAULT 'NOT_SUBMITTED'`, `kyc_rejection_reason TEXT`, `auto_approve_bookings BOOLEAN NOT NULL DEFAULT FALSE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Constraints:** `uq_user_profiles_user_id UNIQUE (user_id)`
- **Indexes:** `idx_user_profiles_user_id (user_id)`, `idx_user_profiles_kyc_status (kyc_status)`
- **Triggers:** `trg_user_profiles_updated_at`, `trg_protect_profile_kyc_status_update`, `trg_sync_claims_on_profiles`
- **RLS:** Enabled.

#### 3. `public.owner_accounts`
- **Origin Migration:** [`supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L151-L171`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L151-L171)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT`
- **Columns:** `legal_name TEXT NOT NULL`, `trade_name TEXT`, `legal_entity_type TEXT NOT NULL CHECK (legal_entity_type IN ('INDIVIDUAL', 'SOLE_PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'TRUST_SOCIETY', 'OTHER'))`, `onboarding_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (onboarding_status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'))`, `marketplace_status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED' CHECK (marketplace_status IN ('REVIEW_REQUIRED', 'ACTIVE', 'RESTRICTED', 'SUSPENDED', 'DEACTIVATED'))`, `phone TEXT`, `email TEXT`, `metadata JSONB NOT NULL DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Indexes:** `idx_owner_accounts_user_id (user_id)`, `idx_owner_accounts_onboarding_status (onboarding_status)`, `idx_owner_accounts_marketplace_status (marketplace_status)`
- **RLS:** Enabled.

#### 4. `public.store_onboarding_profiles`
- **Origin Migration:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L11-L55`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L11-L55)
- **Primary Key:** `store_id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** **NONE** (Column `owner_user_id UUID NOT NULL` lacks foreign key constraint to `users(id)` or `owner_accounts(id)`)
- **Columns:** `store_slug TEXT UNIQUE NOT NULL`, `store_display_name TEXT NOT NULL CHECK (char_length(trim(store_display_name)) >= 3)`, `legal_entity_name TEXT NOT NULL CHECK (char_length(trim(legal_entity_name)) >= 3)`, `entity_type TEXT NOT NULL CHECK (entity_type IN ('INDIVIDUAL', 'HUF', 'PARTNERSHIP', 'LLP', 'COMPANY'))`, `tax_status TEXT NOT NULL CHECK (tax_status IN ('GST_UNREGISTERED_DECLARED', 'GST_UNREGISTERED_VERIFIED', 'GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE', 'GST_REGISTRATION_PENDING', 'GST_SUSPENDED', 'GST_CANCELLED', 'GST_REVIEW_REQUIRED'))`, `pan_number TEXT NOT NULL CHECK (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$')`, `gstin TEXT CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')`, `state_code TEXT NOT NULL CHECK (state_code ~ '^[0-9]{2}$')`, `city TEXT NOT NULL DEFAULT 'Hyderabad'`, `pincode TEXT NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$')`, `inventory_category TEXT NOT NULL CHECK (inventory_category IN ('GENERAL_GEAR_ONLY', 'COMMERCIAL_VEHICLES', 'BOTH'))`, `operator_licence_number TEXT`, `operator_licence_expiry TIMESTAMPTZ`, `bank_account_holder_name TEXT NOT NULL`, `bank_account_number_masked TEXT NOT NULL`, `bank_ifsc_code TEXT NOT NULL CHECK (bank_ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$')`, `onboarding_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (onboarding_status IN ('DRAFT', 'KYC_SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED'))`, `payment_status TEXT NOT NULL DEFAULT 'PAYMENT_DISABLED' CHECK (payment_status IN ('PAYMENT_DISABLED', 'PILOT_ENABLED', 'PAYMENT_ENABLED'))`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Constraints:** `chk_gstin_matches_pan_and_state CHECK (tax_status NOT IN ('GST_REGULAR_ACTIVE', 'GST_COMPOSITION_ACTIVE') OR (gstin IS NOT NULL AND substring(gstin from 1 for 2) = state_code AND substring(gstin from 3 for 10) = pan_number))`
- **Indexes:** `idx_store_onboarding_owner_id (owner_user_id)`, `idx_store_onboarding_status (onboarding_status)`, `idx_store_onboarding_payment_status (payment_status)`
- **RLS:** Enabled.

---

### 1.2 Taxation, GST & Compliance Tables

#### 5. `public.owner_tax_profiles` (Phase 1 Enterprise Architecture)
- **Origin Migration:** [`supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L222-L234`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L222-L234)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE`
- **Columns:** `pan_ciphertext TEXT NOT NULL`, `pan_hash TEXT NOT NULL`, `pan_last4 CHAR(4) NOT NULL CHECK (pan_last4 ~ '^[0-9A-Za-z]{4}$')`, `pan_holder_name TEXT NOT NULL`, `is_verified BOOLEAN NOT NULL DEFAULT FALSE`, `effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `effective_to TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Constraints & Invariants:** Unique active version constraint `uq_owner_tax_profiles_current UNIQUE (owner_id) WHERE effective_to IS NULL`
- **Indexes:** `idx_owner_tax_profiles_owner (owner_id)`, `idx_owner_tax_profiles_pan_hash (pan_hash)`
- **Triggers:** `trg_guard_versioned_tax_profiles` executing `private.guard_versioned_append_only()`
- **RLS:** Enabled.

#### 6. `public.owner_tax_profile` (Wizard Redesign Architecture — Singular)
- **Origin Migration:** [`supabase/migrations/20261016140000_owner_kyc_wizard_upi_redesign.sql#L23-L39`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261016140000_owner_kyc_wizard_upi_redesign.sql#L23-L39)
- **Primary Key:** `user_id UUID REFERENCES public.users(id) ON DELETE CASCADE`
- **Columns:** `gst_status TEXT NOT NULL CHECK (gst_status IN ('registered', 'unregistered'))`, `gstin TEXT CHECK ((gst_status = 'unregistered' AND gstin IS NULL) OR (gst_status = 'registered' AND gstin IS NOT NULL AND gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'))`, `tax_collection TEXT NOT NULL CHECK ((gst_status = 'unregistered' AND tax_collection = 'none') OR (gst_status = 'registered' AND tax_collection IN ('collecting', 'not_collecting')))`, `non_collection_reason TEXT`, `non_collection_note TEXT`, `created_at TIMESTAMPTZ DEFAULT NOW()`, `updated_at TIMESTAMPTZ DEFAULT NOW()`
- **Indexes:** `idx_owner_tax_profile_gst_status (gst_status)`, `idx_owner_tax_profile_tax_collection (tax_collection)`
- **RLS:** Enabled.

#### 7. `public.owner_gst_registrations`
- **Origin Migration:** [`supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L253-L268`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L253-L268)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE`
- **Columns:** `gstin VARCHAR(15) NOT NULL CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')`, `state_code CHAR(2) NOT NULL CHECK (state_code ~ '^[0-9]{2}$')`, `legal_business_name TEXT NOT NULL`, `trade_name TEXT`, `tax_regime TEXT NOT NULL DEFAULT 'REGULAR' CHECK (tax_regime IN ('REGULAR', 'COMPOSITION', 'SEZ', 'EXEMPTED'))`, `verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED'))`, `is_primary_for_state BOOLEAN NOT NULL DEFAULT TRUE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Constraints:** `chk_owner_gst_state_code CHECK (SUBSTRING(gstin FROM 1 FOR 2) = state_code)`, `uq_owner_gst_gstin UNIQUE (gstin)`, `uq_owner_gst_primary_state UNIQUE (owner_id, state_code) WHERE is_primary_for_state = TRUE`
- **RLS:** Enabled.

#### 8. `public.tax_rule_configs`
- **Origin Migration:** [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L21-L35`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L21-L35)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Columns:** `rule_version_id VARCHAR(50) NOT NULL UNIQUE`, `tds_base_mode VARCHAR(50) NOT NULL DEFAULT 'TAXABLE_EXCL_GST' CHECK (tds_base_mode IN ('TAXABLE_EXCL_GST', 'GROSS_INCL_GST', 'TODO_CA'))`, `tds_standard_rate_bps INTEGER NOT NULL DEFAULT 10`, `tds_no_pan_rate_bps INTEGER NOT NULL DEFAULT 500`, `individual_huf_threshold_paise BIGINT NOT NULL DEFAULT 50000000`, `tcs_total_rate_bps INTEGER NOT NULL DEFAULT 50`, `tcs_applies_to_unregistered BOOLEAN NOT NULL DEFAULT FALSE`, `allow_composition_service_stores BOOLEAN NOT NULL DEFAULT FALSE`, `effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `effective_to TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **RLS:** Enabled.

#### 9. `public.store_fy_tax_accumulators`
- **Origin Migration:** [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L61-L69`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L61-L69)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** **NONE** (`store_id UUID NOT NULL` lacks foreign key)
- **Columns:** `financial_year VARCHAR(10) NOT NULL`, `cumulative_gross_paise_fy BIGINT NOT NULL DEFAULT 0 CHECK (cumulative_gross_paise_fy >= 0)`, `net_tds_deducted_paise_fy BIGINT NOT NULL DEFAULT 0 CHECK (net_tds_deducted_paise_fy >= 0)`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Constraints:** `uq_store_fy UNIQUE (store_id, financial_year)`
- **RLS:** Enabled.

---

### 1.3 KYC Verification, Audit & Consent Tables

#### 10. `public.owner_kyc_applications` (Legacy System)
- **Origin Migration:** [`supabase/migrations/20260524185000_owner_store_kyc.sql#L9-L50`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260524185000_owner_store_kyc.sql#L9-L50), amended `20261022100000`
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE`, `reviewed_by UUID REFERENCES public.users(id)`
- **Columns:** `store_name TEXT NOT NULL`, `store_phone TEXT NOT NULL`, `store_email TEXT NOT NULL`, `store_type TEXT NOT NULL`, `store_address_line1 TEXT NOT NULL`, `store_city TEXT NOT NULL`, `store_state TEXT NOT NULL`, `store_pincode TEXT NOT NULL`, `products_description TEXT NOT NULL`, `products_quantity_summary TEXT NOT NULL`, `aadhaar_front_url TEXT`, `aadhaar_back_url TEXT`, `store_bill_url TEXT`, `store_photo_url TEXT`, `status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'VIDEO_CALL_SCHEDULED', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED'))`, `submitted_at TIMESTAMPTZ`, `video_call_scheduled_at TIMESTAMPTZ`, `video_call_link TEXT`, `reviewed_at TIMESTAMPTZ`, `rejection_reason TEXT`, `admin_notes TEXT`, `created_at TIMESTAMPTZ DEFAULT NOW()`, `updated_at TIMESTAMPTZ DEFAULT NOW()`
- **Indexes:** `idx_owner_kyc_applications_user_id (user_id)`, `idx_owner_kyc_applications_status (status)`, `idx_owner_kyc_applications_submitted_at (submitted_at)`
- **Triggers:** `trg_sync_owner_kyc` (calls `sync_owner_kyc_to_profile()`), `trg_protect_kyc_status_update` (calls `protect_kyc_status_update()`)
- **RLS:** Enabled.

#### 11. `public.owner_kyc_cases` (Phase 1 Compliance Architecture)
- **Origin Migration:** [`supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L434-L446`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L434-L446)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE`, `reviewer_id UUID REFERENCES public.users(id) ON DELETE SET NULL`
- **Columns:** `case_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (case_status IN ('DRAFT', 'IN_PROGRESS', 'MANUAL_REVIEW', 'APPROVED', 'REJECTED'))`, `risk_score NUMERIC(5,2) DEFAULT 0.00`, `reviewed_at TIMESTAMPTZ`, `review_notes TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **RLS:** Enabled.

#### 12. `public.owner_documents` (Private Vault Documents)
- **Origin Migration:** [`supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L455-L481`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L455-L481)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE CASCADE`, `kyc_case_id UUID REFERENCES public.owner_kyc_cases(id) ON DELETE SET NULL`
- **Columns:** `document_type TEXT NOT NULL CHECK (document_type IN ('PAN_CARD', 'GST_CERTIFICATE', 'BANK_PROOF', 'AADHAAR_FRONT', 'AADHAAR_BACK', 'INCORPORATION_CERTIFICATE', 'BOARD_RESOLUTION', 'CANCELLED_CHEQUE', 'OTHER'))`, `file_name TEXT NOT NULL`, `storage_bucket TEXT NOT NULL DEFAULT 'owner-compliance-documents'`, `storage_path TEXT NOT NULL`, `file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760)`, `mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp'))`, `sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-fA-F]{64}$'`, `status TEXT NOT NULL DEFAULT 'UPLOADED' CHECK (status IN ('PENDING_UPLOAD', 'UPLOADED', 'VERIFYING', 'VERIFIED', 'REJECTED'))`, `rejection_reason TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Constraints:** `chk_owner_documents_storage_path_owner CHECK (storage_path LIKE (owner_id::text || '/%'))`, `uq_owner_documents_storage_path UNIQUE (storage_path)`
- **RLS:** Enabled.

#### 13. `public.owner_compliance_decisions` (Immutable Rule Engine Ledger)
- **Origin Migration:** [`supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L519-L537`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L519-L537)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `owner_id UUID NOT NULL REFERENCES public.owner_accounts(id) ON DELETE RESTRICT`, `decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL`
- **Columns:** `derived_segment TEXT NOT NULL CHECK (derived_segment IN ('MICRO_INDIVIDUAL', 'GST_REGISTERED_PROPRIETOR', 'CORPORATE_ENTERPRISE', 'EXEMPTED_SUPPLIER', 'HIGH_RISK'))`, `legacy_category TEXT`, `decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED', 'MANUAL_REVIEW_REQUIRED', 'SUSPENDED'))`, `facts_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb`, `reasons TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`, `rule_version TEXT NOT NULL`, `effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `effective_to TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Constraints:** `uq_owner_compliance_decisions_current UNIQUE (owner_id) WHERE effective_to IS NULL`
- **Triggers:** `trg_guard_versioned_decisions` executing `private.guard_versioned_append_only()`
- **RLS:** Enabled.

#### 14. `public.owner_consent_logs` (DPDP Act D1-D8 Audit Trail)
- **Origin Migration:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126)
- **Primary Key:** `consent_id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `store_id UUID REFERENCES public.store_onboarding_profiles(store_id) ON DELETE CASCADE`
- **Columns:** `owner_user_id UUID NOT NULL` (no FK), `consent_version TEXT NOT NULL DEFAULT 'v1.0-2026-10-22'`, `d1_business_identity BOOLEAN NOT NULL DEFAULT false`, `d2_gst_unregistered BOOLEAN NOT NULL DEFAULT false`, `d3_gst_registered BOOLEAN NOT NULL DEFAULT false`, `d4_commercial_vehicle_compliance BOOLEAN NOT NULL DEFAULT false`, `d5_payment_and_tds_authorisation BOOLEAN NOT NULL DEFAULT false`, `d6_marketplace_intermediary_role BOOLEAN NOT NULL DEFAULT false`, `d7_refund_and_damage_rules BOOLEAN NOT NULL DEFAULT false`, `d8_dpdp_privacy_notice_unbundled BOOLEAN NOT NULL DEFAULT false`, `consent_sha256_hash TEXT NOT NULL`, `ip_address TEXT`, `user_agent TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Indexes:** `idx_owner_consent_logs_owner (owner_user_id)`, `idx_owner_consent_logs_store (store_id)`
- **RLS:** Enabled.

---

### 1.4 Bookings, Payments & Ledger Tables

#### 15. `public.bookings` (Legacy Platform Bookings)
- **Origin Migration:** [`supabase/migrations/20260520105541_init_schema.sql#L168-L195`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L168-L195), amended `20260621120000`, `20261017000000`
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT`, `renter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT`
- **Columns:** `start_date DATE NOT NULL`, `end_date DATE NOT NULL`, `total_days INTEGER NOT NULL`, `rental_amount NUMERIC(12,2) NOT NULL`, `security_deposit NUMERIC(12,2) NOT NULL`, `total_amount NUMERIC(12,2) NOT NULL`, `status VARCHAR(20) NOT NULL DEFAULT 'PENDING'`, `payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'`, `razorpay_order_id VARCHAR(100)`, `razorpay_payment_id VARCHAR(100)`, `booking_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_PAYMENT'`, `escrow_status escrow_status NOT NULL DEFAULT 'PENDING'`, `advance_amount NUMERIC(12,2) NOT NULL DEFAULT 0`, `remaining_amount NUMERIC(12,2) NOT NULL DEFAULT 0`, `platform_fee NUMERIC(12,2) NOT NULL DEFAULT 0`, `gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0`, `tds_amount NUMERIC(12,2) NOT NULL DEFAULT 0`, `tcs_amount NUMERIC(12,2) NOT NULL DEFAULT 0`, `dispute_window_ends_at TIMESTAMPTZ`, `handover_at TIMESTAMPTZ`, `returned_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Triggers:** `trg_bookings_updated_at`, `trg_sync_booking_status_column`
- **RLS:** Enabled.

#### 16. `public.vehicle_bookings` (Vehicle Payments Engine Core)
- **Origin Migration:** [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L75-L113`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L75-L113)
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:** `vehicle_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT`, `renter_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT`, `store_id UUID NOT NULL` (no FK)
- **Columns:** `rental_period TSTZRANGE NOT NULL`, `booking_status VARCHAR(50) NOT NULL DEFAULT 'AWAITING_PAYMENT' CHECK (booking_status IN ('AWAITING_PAYMENT', 'CONFIRMED', 'HANDED_OVER', 'COMPLETED', 'CANCELLED', 'DISPUTED'))`, `payment_order_id VARCHAR(100)`, `route_transfer_id VARCHAR(100)`, `route_on_hold BOOLEAN NOT NULL DEFAULT TRUE`, `gross_payment_paise BIGINT NOT NULL CHECK (gross_payment_paise > 0)`, `base_rental_paise BIGINT NOT NULL CHECK (base_rental_paise > 0)`, `total_rental_gst_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_rental_gst_paise >= 0)`, `security_deposit_paise BIGINT NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0)`, `income_tax_tds_paise BIGINT NOT NULL DEFAULT 0 CHECK (income_tax_tds_paise >= 0)`, `total_gst_tcs_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_gst_tcs_paise >= 0)`, `platform_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_paise >= 0)`, `platform_fee_gst_paise BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_gst_paise >= 0)`, `net_store_settlement_paise BIGINT NOT NULL CHECK (net_store_settlement_paise >= 0)`, `tax_computation_snapshot JSONB NOT NULL`, `customer_document_type VARCHAR(50) NOT NULL CHECK (customer_document_type IN ('GST_TAX_INVOICE_RULE_46', 'RENTAL_RECEIPT_NOT_A_GST_INVOICE'))`, `customer_document_hash VARCHAR(64)`, `handover_otp VARCHAR(10)`, `handover_completed_at TIMESTAMPTZ`, `return_completed_at TIMESTAMPTZ`, `expires_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **Exclusion Constraints:** `CONSTRAINT no_overlapping_vehicle_bookings EXCLUDE USING gist (vehicle_id WITH =, rental_period WITH &&) WHERE (booking_status IN ('AWAITING_PAYMENT', 'CONFIRMED', 'HANDED_OVER'))`
- **RLS:** Enabled.

#### 17. `public.ledger_accounts` & `public.ledger_journals` & `public.ledger_postings`
- **Origin Migration:** [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L121-L165`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L121-L165)
- **Structure:**
  - `ledger_accounts`: `code VARCHAR(50) PRIMARY KEY`, `name VARCHAR(100) NOT NULL`, `account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'))`
  - `ledger_journals`: `id UUID PRIMARY KEY`, `booking_id UUID NOT NULL REFERENCES public.vehicle_bookings(id) ON DELETE CASCADE`, `journal_type VARCHAR(50) NOT NULL`
  - `ledger_postings`: `id UUID PRIMARY KEY`, `journal_id UUID NOT NULL REFERENCES public.ledger_journals(id) ON DELETE CASCADE`, `account_code VARCHAR(50) NOT NULL REFERENCES public.ledger_accounts(code)`, `direction VARCHAR(10) NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT'))`, `amount_paise BIGINT NOT NULL CHECK (amount_paise > 0)`
- **Constraint Triggers:** `trg_enforce_balanced_ledger_journal` (DEFERRABLE INITIALLY DEFERRED, asserts `SUM(DEBIT) = SUM(CREDIT)`)
- **RLS:** Enabled.

---

### 1.5 Database Views Audit: Security Invoker vs Definer Analysis

Supabase and PostgreSQL 15+ require views exposed to PostgREST to specify `WITH (security_invoker = true)` to ensure that row-level security policies of the calling role (`anon` or `authenticated`) are respected. Views created without this attribute execute with the permissions of the view creator (`postgres` superuser), completely bypassing RLS.

| View Name | Origin Migration | `security_invoker` Status | RLS Bypass Risk | Impact Analysis |
| :--- | :--- | :---: | :---: | :--- |
| `public.active_rental_bookings` | `20260904000000` / `20261020000000` | **TRUE** | None (Remediated) | Correctly hardened in migration `20261020000000`. Evaluates caller RLS on `bookings`. |
| `public.schema_columns` | `20260908170000` / `20261020000000` | **TRUE** | None (Remediated) | Correctly hardened in migration `20261020000000`. |
| `public.owner_current_compliance` | `20261007120000` | **TRUE** | None | Authored with `WITH (security_invoker = true)` on line 600. |
| `public.users_public` | `202607030018_fix_public_profiles_view.sql` | **FALSE** (`security_barrier = true`) | **HIGH** | Uses security barrier but lacks `security_invoker = true`. Bypasses RLS on `users` via security definer helper `get_public_user_profiles()`. |
| `public.store_public_ratings` | `20261017000000_schema_contract_remediation.sql` | **FALSE** | **HIGH** | Queries `owner_kyc_applications` directly with zero RLS evaluation. Exposes store metadata and URLs to `anon`. |
| `public.user_effective_kyc` | `20260908120000_sync_owner_kyc_trigger.sql` | **FALSE** | **MEDIUM** | Queries `user_profiles` without `security_invoker = true`. Allows `anon` to enumerate KYC approval states of all UUIDs. |
| `public.listing_review_stats` | `20260824150000_listing_review_stats_view_and_cleanup.sql` | **FALSE** | **LOW** | Aggregates public review statistics without `security_invoker`. Low risk because reviews are public. |

---

### 1.6 Storage Bucket Configurations & Access Policies

| Bucket Name | Visibility | File Size Limit | MIME Whitelist | Storage RLS Evaluation |
| :--- | :---: | :---: | :--- | :--- |
| `kyc_documents` | Private | 10 MB | `image/jpeg`, `image/png`, `image/webp`, `application/pdf` | `(storage.foldername(name))[1] = auth.uid()::text`. Admin read policy via JWT claim check. |
| `owner-compliance-documents` | Private | 10 MB | `application/pdf`, `image/jpeg`, `image/png`, `image/webp` | Uses helper `private.can_access_owner_storage_object(name)` verifying caller owns `owner_accounts`. |
| `kyc-documents-private` | Private | 5 MB | `application/pdf`, `image/jpeg`, `image/png`, `image/webp` | `(storage.foldername(name))[1] = auth.uid()::text`. Strict path isolation. |

**Fragmentation Analysis:** The existence of three distinct buckets with inconsistent naming conventions (`_` vs `-`) and different size limits (5MB vs 10MB) causes cross-version document lookup failures.

---

## 2. Visual Architecture & Relational Topology

### 2.1 Complete Mermaid Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_profiles : "1:1 user_id"
    users ||--o{ owner_accounts : "1:1 user_id"
    users ||--o{ listings : "1:N owner_id"
    users ||--o{ bookings : "1:N renter_id"
    users ||--o{ owner_kyc_applications : "1:N user_id"
    users ||--o{ owner_payout_accounts : "1:1 owner_id"
    users ||--o{ payout_methods : "1:1 user_id"
    users ||--o{ owner_tax_profile : "1:1 user_id (singular)"
    users ||--o{ kyc_declarations : "1:N user_id"
    users ||--o{ kyc_drafts : "1:1 user_id"

    owner_accounts ||--o{ owner_addresses : "1:N owner_id"
    owner_accounts ||--o{ owner_onboarding_drafts : "1:1 owner_id"
    owner_accounts ||--o{ owner_tax_profiles : "1:N owner_id (versioned)"
    owner_accounts ||--o{ owner_gst_registrations : "1:N owner_id"
    owner_accounts ||--o{ owner_supply_states : "1:N owner_id (versioned)"
    owner_accounts ||--o{ owner_turnover_declarations : "1:N owner_id (versioned)"
    owner_accounts ||--o{ owner_bank_accounts : "1:N owner_id"
    owner_accounts ||--o{ owner_consents : "1:N owner_id (append-only)"
    owner_accounts ||--o{ owner_collection_arrangements : "1:1 owner_id"
    owner_accounts ||--o{ owner_kyc_cases : "1:N owner_id"
    owner_accounts ||--o{ owner_documents : "1:N owner_id"
    owner_accounts ||--o{ owner_verification_results : "1:N owner_id (append-only)"
    owner_accounts ||--o{ owner_compliance_decisions : "1:N owner_id (versioned)"
    owner_accounts ||--o{ owner_verification_events : "1:N owner_id (append-only)"

    store_onboarding_profiles ||--o{ owner_consent_logs : "1:N store_id"

    listings ||--o{ bookings : "1:N listing_id"
    listings ||--o{ vehicle_bookings : "1:N vehicle_id"
    listings ||--o{ blocked_dates : "1:N listing_id"
    listings ||--o{ reviews : "1:N listing_id"

    bookings ||--o{ payments : "1:N booking_id"
    bookings ||--o{ payouts : "1:1 booking_id"
    bookings ||--o{ disputes : "1:N booking_id"
    bookings ||--o{ refund_outbox : "1:N booking_id"
    bookings ||--o{ ledger_transactions : "1:N booking_id"
    bookings ||--o{ handover_logs : "1:N booking_id"

    vehicle_bookings ||--o{ ledger_journals : "1:N booking_id"
    ledger_journals ||--o{ ledger_postings : "1:N journal_id"
    ledger_accounts ||--o{ ledger_postings : "1:N account_code"

    users {
        uuid id PK
        string email UK
        string user_type
        string full_name
    }

    owner_accounts {
        uuid id PK
        uuid user_id FK,UK
        string legal_name
        string legal_entity_type
        string onboarding_status
        string marketplace_status
    }

    store_onboarding_profiles {
        uuid store_id PK
        uuid owner_user_id "NO FK"
        string store_slug UK
        string pan_number "PLAINTEXT"
        string gstin
        string bank_account_number_masked
        string onboarding_status
        string payment_status
    }

    owner_tax_profiles {
        uuid id PK
        uuid owner_id FK
        string pan_ciphertext
        string pan_hash
        string pan_last4
        boolean is_verified
        timestamptz effective_to "NULL=current"
    }

    vehicle_bookings {
        uuid id PK
        uuid vehicle_id FK
        uuid renter_id FK
        uuid store_id "NO FK"
        tstzrange rental_period "GiST EXCLUDE"
        string booking_status
        bigint gross_payment_paise
        bigint base_rental_paise
        bigint net_store_settlement_paise
    }

    ledger_postings {
        uuid id PK
        uuid journal_id FK
        string account_code FK
        string direction "DEBIT/CREDIT"
        bigint amount_paise
    }
```

---

## 3. Data Modeling, Split-Brain & Redundancy Analysis

### 3.1 Five Critical Architectural Split-Brains

```
                                  ┌─────────────────────────────┐
                                  │      The Owner Identity     │
                                  └──────────────┬──────────────┘
                                                 │
            ┌────────────────────────────────────┼────────────────────────────────────┐
            ▼                                    ▼                                    ▼
┌────────────────────────┐           ┌────────────────────────┐           ┌────────────────────────┐
│  Phase 1 Architecture  │           │   Wizard UPI Redesign  │           │  Store Onboarding GTM  │
├────────────────────────┤           ├────────────────────────┤           ├────────────────────────┤
│ • owner_accounts       │           │ • users (direct)       │           │ • store_onboarding_    │
│ • owner_tax_profiles   │           │ • owner_tax_profile    │           │   profiles             │
│   (encrypted PAN)      │           │   (singular, no PAN)   │           │   (plaintext PAN)      │
│ • owner_bank_accounts  │           │ • payout_methods       │           │ • owner_consent_logs   │
│   (encrypted bank)     │           │   (UPI id only)        │           │   (D1-D8 boolean cols) │
│ • owner_consents       │           │ • kyc_declarations     │           │                        │
│ • owner_kyc_cases      │           │ • kyc_drafts           │           │                        │
└────────────────────────┘           └────────────────────────┘           └────────────────────────┘
```

1. **Tax Profile Split-Brain:**
   - `public.owner_tax_profiles` (plural) in `20261007120000`: Built for enterprise compliance. Stores AES-256-GCM encrypted PAN (`pan_ciphertext`), SHA256 HMAC hash (`pan_hash`), and `pan_last4`. Keyed to `owner_accounts.id`. Versioned with `effective_to`.
   - `public.owner_tax_profile` (singular) in `20261016140000`: Keyed to `users.id`. Stores GST status and tax collection intent. Contains zero PAN columns.
   - `public.store_onboarding_profiles` in `20261022140000`: Keyed to random `store_id`. Stores **raw plaintext PAN** (`pan_number`) in direct contradiction to DPDP Act privacy principles.
   - **Operational Breakdown:** The statutory compliance gate in `src/lib/compliance/gates.ts` checks `owner_tax_profiles.is_verified`. The store onboarding wizard writes only to `store_onboarding_profiles`. As a result, newly onboarded stores fail Gate 1 indefinitely.

2. **Payout & Settlement Split-Brain:**
   - `public.owner_payout_accounts` (May 2026): Keyed to `owner_id REFERENCES users(id)`. Stores plaintext bank account numbers.
   - `public.owner_bank_accounts` (Oct 2026): Keyed to `owner_id REFERENCES owner_accounts(id)`. Stores ciphertext + last 4 digits.
   - `public.payout_methods` (Oct 2026): Keyed to `user_id REFERENCES users(id)`. Stores UPI IDs exclusively.
   - `public.store_onboarding_profiles` (Oct 2026): Embeds masked bank account and IFSC directly on the store profile.
   - **Operational Breakdown:** `/owner/payouts` executes `.from('owner_payout_accounts').select('*').eq('user_id', user.id)`. The column `user_id` does not exist on that table (it is named `owner_id`), causing a fatal HTTP 400 (`PGRST100 / 42703`) error.

3. **Onboarding Draft Split-Brain:**
   - `/api/owner/onboarding/draft` operates on `owner_onboarding_drafts` with optimistic concurrency revision tracking (`revision BIGINT`).
   - `/api/owner/kyc/draft` operates on `kyc_drafts` using integer step counters (`current_step INT`).
   - The two draft subsystems do not communicate. If a user resumes on a different wizard route, state is lost.

4. **Consent & Declarations Split-Brain:**
   - `owner_consents`: Normalized, append-only, documents versioned by hash.
   - `kyc_declarations`: Wizard-level declarations ('U1', 'R1', 'R2', 'P1', 'FINAL_CONSENT').
   - `owner_consent_logs`: Flattend unbundled table with boolean flags `d1` through `d8`.
   - **Operational Breakdown:** The backend endpoint `src/app/api/owner/onboarding/submit/route.ts` attempts to insert rows into `owner_consent_logs` using the column structure of `owner_consents` (`consent_type`, `consented`, `consent_hash`), causing 100% of store consent inserts to fail.

5. **KYC Status & Review Desynchronization:**
   - Admin review UI approves applications in `owner_kyc_applications`.
   - The compliance engine evaluates `owner_accounts.onboarding_status` and `owner_compliance_decisions.decision`.
   - The new store onboarding flow inserts records into `store_onboarding_profiles.onboarding_status`.
   - None of these four tables are kept in atomic database sync with one another.

### 3.2 Dual Status Columns & Synchronization Loops

#### 1. Dual Status on `public.bookings`: `status` vs `booking_status`
- **Origin:** Migration `20260520105541` created `status VARCHAR(20)`. Migration `20260621120000` added `booking_status VARCHAR(32)` and trigger `trg_sync_booking_status_column`.
- **Sync Flaw:**
  ```sql
  CREATE OR REPLACE FUNCTION public.sync_booking_status_column()
  RETURNS TRIGGER AS $$
  BEGIN
    IF (TG_OP = 'INSERT') OR (NEW.status IS DISTINCT FROM OLD.status) THEN
      NEW.booking_status := NEW.status;
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql SECURITY DEFINER;
  ```
  The synchronization is **strictly one-way** (`status -> booking_status`). If an application handler executes `UPDATE bookings SET booking_status = 'CONFIRMED'`, `NEW.status IS DISTINCT FROM OLD.status` evaluates to `FALSE`. `status` remains `'PENDING'` while `booking_status` is `'CONFIRMED'`. If later another update touches `status`, `booking_status` is silently overwritten.

#### 2. Trigger Permission Collision: `trg_sync_owner_kyc` vs `trg_protect_profile_kyc_status_update`
- Migration `20260908120000` created trigger `trg_sync_owner_kyc` on `owner_kyc_applications` to synchronize status changes to `user_profiles.kyc_status`.
- Migration `20260920170000` added trigger `trg_protect_profile_kyc_status_update` on `user_profiles` which raises an exception unless `auth.role() = 'service_role' OR public.is_admin(auth.uid())`.
- When an authenticated owner creates an initial KYC application directly via Supabase client with status `'SUBMITTED'`, `trg_sync_owner_kyc` fires and updates `user_profiles`. Because PostgreSQL triggers preserve the session JWT claim, `auth.role()` evaluates to `'authenticated'`, and `trg_protect_profile_kyc_status_update` aborts the transaction with `'Unauthorized: Only administrators or system triggers can modify KYC approval status'`.

---

## 4. Comprehensive Business Constraint Matrix

The following matrix audits all database-enforced integrity rules, version chains, regex patterns, and invariant guards across domain tables:

| Domain | Table | Constraint / Index Name | Constraint Type | SQL Definition / Predicate | Enforcement Level | Forensic Evaluation |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **Identity** | `owner_accounts` | `uq_owner_accounts_user_id` | UNIQUE | `UNIQUE (user_id)` | PHYSICAL | Ensures strictly 1 owner entity per authenticated user. |
| **Tax** | `owner_tax_profiles` | `uq_owner_tax_profiles_current` | PARTIAL UNIQUE | `(owner_id) WHERE effective_to IS NULL` | PHYSICAL | Enforces strictly one active tax profile version per owner. |
| **Tax** | `owner_tax_profiles` | `chk_owner_tax_pan_last4` | CHECK | `pan_last4 ~ '^[0-9A-Za-z]{4}$'` | PHYSICAL | Prevents malformed truncated PAN identifiers. |
| **Tax** | `owner_gst_registrations` | `chk_owner_gst_state_code` | CHECK | `SUBSTRING(gstin FROM 1 FOR 2) = state_code` | PHYSICAL | Guarantees GSTIN prefix matches declaration state. |
| **Tax** | `owner_gst_registrations` | `uq_owner_gst_primary_state` | PARTIAL UNIQUE | `(owner_id, state_code) WHERE is_primary_for_state = TRUE` | PHYSICAL | Limits owner to one primary GST registration per state. |
| **Tax** | `store_onboarding_profiles` | `chk_gstin_matches_pan_and_state` | CHECK | `tax_status NOT IN ('GST_REGULAR_ACTIVE', ...) OR (substring(gstin, 1, 2) = state_code AND substring(gstin, 3, 10) = pan_number)` | PHYSICAL | Cross-checks GSTIN chars 3-12 match declared PAN and prefix matches state. |
| **Bank** | `owner_bank_accounts` | `uq_owner_bank_default_verified` | PARTIAL UNIQUE | `(owner_id) WHERE is_default = TRUE AND verification_status = 'VERIFIED'` | PHYSICAL | **LOOPHOLE:** Enforces at most one default *verified* account, but allows multiple default *unverified* accounts. |
| **Bank** | `store_onboarding_profiles` | `store_onboarding_profiles_bank_ifsc_code_check` | CHECK | `bank_ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'` | PHYSICAL | Conforms to Reserve Bank of India 11-character IFSC standard. |
| **Settlement** | `payout_methods` | `payout_methods_upi_id_check` | CHECK | `upi_id ~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$'` | PHYSICAL | Validates NPCI UPI Virtual Payment Address format. |
| **Booking** | `vehicle_bookings` | `no_overlapping_vehicle_bookings` | GiST EXCLUSION | `EXCLUDE USING gist (vehicle_id WITH =, rental_period WITH &&) WHERE (booking_status IN ('AWAITING_PAYMENT', 'CONFIRMED', 'HANDED_OVER'))` | PHYSICAL | Kernel-level exclusion lock preventing concurrent overlapping bookings for the same vehicle. |
| **Ledger** | `ledger_postings` | `trg_enforce_balanced_ledger_journal` | CONSTRAINT TRIGGER | `AFTER INSERT OR UPDATE OR DELETE ... DEFERRABLE INITIALLY DEFERRED` | TRANSACTION | Aborts transaction if `SUM(debit) <> SUM(credit)` across journal postings. |
| **Turnover** | `owner_turnover_declarations` | `uq_owner_turnover_fy_current` | PARTIAL UNIQUE | `(owner_id, financial_year) WHERE effective_to IS NULL` | PHYSICAL | Exactly one active turnover declaration per FY per owner. |
| **Compliance**| `owner_compliance_decisions`| `uq_owner_compliance_decisions_current`| PARTIAL UNIQUE | `(owner_id) WHERE effective_to IS NULL` | PHYSICAL | Guarantees deterministic single active compliance decision. |
| **Storage** | `owner_documents` | `chk_owner_documents_storage_path_owner` | CHECK | `storage_path LIKE (owner_id::text \|\| '/%')` | PHYSICAL | Enforces storage path tenancy isolation at the database layer. |

---

## 5. Append-Only Integrity & Immutability Verification

### 5.1 Append-Only Function Analysis

Phase 1 compliance migrations introduced two dedicated security-definer guard functions in the `private` schema:

1. **`private.enforce_append_only()`**:
   ```sql
   CREATE OR REPLACE FUNCTION private.enforce_append_only()
   RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
   BEGIN
       RAISE EXCEPTION 'Table % is strictly append-only. UPDATE and DELETE operations are prohibited.', TG_TABLE_NAME;
       RETURN NULL;
   END;
   $$;
   ```
2. **`private.guard_versioned_append_only()`**:
   ```sql
   CREATE OR REPLACE FUNCTION private.guard_versioned_append_only()
   RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
   BEGIN
       IF TG_OP = 'DELETE' THEN
           RAISE EXCEPTION 'Table % is versioned/append-only. DELETE operations are prohibited.', TG_TABLE_NAME;
       ELSIF TG_OP = 'UPDATE' THEN
           IF OLD.effective_to IS NOT NULL THEN
               RAISE EXCEPTION 'Table % historical versions cannot be modified.', TG_TABLE_NAME;
           END IF;
           IF NEW.effective_to IS NULL OR NEW.effective_to < OLD.effective_from THEN
               RAISE EXCEPTION 'Table % updates are restricted to setting effective_to when retiring an active version.', TG_TABLE_NAME;
           END IF;
           IF NEW.id <> OLD.id OR NEW.owner_id <> OLD.owner_id OR NEW.created_at <> OLD.created_at THEN
               RAISE EXCEPTION 'Table % immutable identifiers cannot be altered.', TG_TABLE_NAME;
           END IF;
           RETURN NEW;
       END IF;
       RETURN NULL;
   END;
   $$;
   ```

### 5.2 Service-Role & Migration Bypass Resilience

- **PostgREST Bypass Resistance:** PostgREST executes queries under the `service_role` or `authenticator` database role. PostgreSQL trigger execution is mandatory for all roles and is **not bypassed** by `service_role` or RLS bypass privileges. An API caller cannot update or delete rows protected by these functions.
- **Flawed Append-Only Gaps:**
  1. `public.owner_consent_logs` (Migration `20261022140000`): Has **no append-only trigger attached**. Any service role script can execute `DELETE FROM owner_consent_logs` without restriction.
  2. `public.ledger_postings` (Migration `20261021000000`): Has a balancing trigger but **no append-only trigger**. Historical postings can be altered as long as debits and credits remain balanced.
  3. `public.ledger_transactions` (Migration `202607030010_immutable_ledger_sealing.sql`): `check_ledger_immutable()` only seals records after `v_booking.status = 'COMPLETED'` AND `v_booking.dispute_window_ends_at < NOW()`. While the booking is active, confirmed, or returned, ledger rows can be modified or deleted without trigger failure.

---

## 6. Financial & Temporal Precision Analysis

### 6.1 Money Representation Dichotomy: Decimal Rupees vs Integer Paise

A critical design fracture exists between the legacy marketplace tables and the modern vehicle payments engine:

| Engine / Table Group | Tables | Money Columns | Data Type | Currency Unit | Precision Risk |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Legacy Marketplace** | `listings`<br>`bookings`<br>`payments`<br>`payouts`<br>`ledger_transactions` | `price_per_day`<br>`rental_amount`<br>`security_deposit`<br>`gross_amount`<br>`amount` | `NUMERIC(12,2)` / `NUMERIC(14,2)` | **Decimal Rupees** (e.g. ₹5,000.00 = `5000.00`) | Floating-point serialization risks in JavaScript (`5000.00` becomes `5000`). |
| **Vehicle Payments Core** | `tax_rule_configs`<br>`store_fy_tax_accumulators`<br>`vehicle_bookings`<br>`ledger_postings` | `individual_huf_threshold_paise`<br>`cumulative_gross_paise_fy`<br>`base_rental_paise`<br>`amount_paise` | `BIGINT` | **Integer Paise** (e.g. ₹5,000.00 = `500000`) | **100x Pricing Hazard:** Passing rupee amounts directly into paise fields causes 99% price cuts. |

**Frontend Impact:** In `gorentals-frontend/src/types/index.ts`, `Listing.price_per_day` is defined as `number`, while the vehicle payments API requires paise. The lack of distinct branded types (e.g. `PaiseAmount` vs `RupeeAmount`) makes cross-system contamination inevitable.

### 6.2 Temporal Precision & Timezone Pinning

1. **`DATE` Columns in Booking Contracts:**
   - `public.bookings` stores `start_date DATE` and `end_date DATE`.
   - `DATE` types lack time-of-day and timezone metadata. When client browsers in UTC evaluate `new Date("2026-10-23")`, it resolves to `2026-10-23T00:00:00.000Z`, which in Indian Standard Time (IST, UTC+05:30) is `05:30 AM`. If evaluated in American timezones, it shifts back to `2026-10-22`, causing critical off-by-one calendar reservation collisions.
2. **IST Pinned Filtering:**
   - In `20260904000000_active_blocked_intervals_and_lifecycle.sql`, the query explicitly pins filtering to IST:
     ```sql
     AND b.end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
     ```
   - In `20261021000000_vehicle_payments_engine_core.sql`, the schema upgraded to `rental_period TSTZRANGE NOT NULL` with microsecond-accurate timezone-aware bounds, resolving the boundary ambiguity.

---

## 7. Query Performance, Indexing & Scalability Audit

### 7.1 Unindexed Foreign Keys (Sequential Scan Hazards)

PostgreSQL does not index foreign keys by default. While migration `20261020000000` added covering indexes to 23 foreign keys, our automated AST scan identified **32 foreign keys that still lack a leading B-tree index**:

```
Unindexed Foreign Key Highlights:
1. public.user_profiles.user_id -> users(id) [Unique constraint exists, but no plain FK index]
2. public.admin_users.user_id -> users(id)
3. public.business_owners.user_id -> users(id)
4. public.blocked_dates.booking_id -> bookings(id)
5. public.conversations.booking_id -> bookings(id)
6. public.favorites.listing_id -> listings(id)
7. public.payouts.owner_id -> users(id)
8. public.refund_outbox.booking_id -> bookings(id)
9. public.owner_kyc_applications.reviewed_by -> users(id)
10. public.reviews.verified_by -> users(id)
```

**Operational Impact:** When a parent row in `users` or `bookings` is updated or deleted, PostgreSQL must execute a **full sequential scan** on each unindexed referencing table to verify referential integrity, causing table lock escalation and high I/O latency under production load.

### 7.2 High-Risk N+1 and Unindexed Sorting Queries

1. **Owner KYC State 5-Table Fanout ([`src/lib/kyc/getOwnerKycState.ts#L115-L144`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/kyc/getOwnerKycState.ts#L115-L144)):**
   To resolve an owner's KYC badge on every dashboard render, the server executes **5 parallel queries** across `owner_kyc_applications`, `kyc_drafts`, `payout_methods`, `user_profiles`, and `store_onboarding_profiles`.
2. **Missing Composite Index for Dashboard Sorting:**
   - Query in `getOwnerKycState.ts`:
     ```ts
     admin.from('store_onboarding_profiles')
       .select('onboarding_status, created_at, updated_at')
       .eq('owner_user_id', userId)
       .order('created_at', { ascending: false })
       .limit(1)
     ```
   - Table `store_onboarding_profiles` has an index on `(owner_user_id)`, but **lacks a composite index on `(owner_user_id, created_at DESC)`**. For owners with multiple submission attempts, PostgreSQL must fetch all candidate rows and execute an in-memory Quicksort.
3. **Admin Queue Sequential Scan ([`src/app/api/admin/compliance/queue/route.ts#L28-L32`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/admin/compliance/queue/route.ts#L28-L32)):**
   - The admin queue sorts `owner_accounts` by `updated_at DESC`. `owner_accounts` lacks an index on `updated_at` or `(onboarding_status, updated_at DESC)`, forcing a sequential table scan across all registered owners.

---

## 8. Deletion, Retention & DPDP Act 2023 Compliance

### 8.1 Soft vs Hard Deletion Mechanics

- **Listings Lifecycle:** Controlled soft deletion via `public.delete_owner_listing(p_listing_id, p_owner_id)` ([`20260908180000#L158-L200`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260908180000_owner_inventory_lifecycle_and_delete_guard.sql#L158-L200)). Safely verifies `listing_has_future_bookings(p_listing_id)` before setting `status = 'deleted'`.
- **Foreign Key Cascade Collision:** If a user account in `public.users` is deleted:
  - `listings` has `owner_id REFERENCES users(id) ON DELETE CASCADE`.
  - `bookings` has `listing_id REFERENCES listings(id) ON DELETE RESTRICT`.
  - When PostgreSQL attempts to cascade delete the owner's listings, it immediately crashes with a foreign key constraint violation on `bookings.listing_id`, leaving the deletion in a stranded state.

### 8.2 The DPDP Act "Immutable Erasure Paradox"

Under Section 12(3) of the Digital Personal Data Protection Act 2023 (DPDP Act), data principals have the right to the erasure of their personal data when the purpose of processing is satisfied.

- **The Paradox:** Tables `owner_consents`, `owner_verification_results`, `owner_compliance_decisions`, and `owner_verification_events` are protected by `private.enforce_append_only()`, which unconditionally raises an exception on `DELETE`.
- Furthermore, `owner_accounts` has foreign key references with `ON DELETE RESTRICT` to these append-only tables.
- **Forensic Assessment:** The database currently **cannot execute a legally compliant erasure request**. Any hard delete issued by an administrator or privacy worker will be rejected by the trigger.
- **Architectural Solution:** The platform must adopt **Cryptographic Erasure (Crypto-Shredding)**. Instead of physically deleting append-only audit rows, the encryption key used to encrypt the owner's PII (`pan_ciphertext`, identity docs) is deleted from the key vault, rendering all historical audit logs cryptographically pseudonymized and compliant with DPDP principles.

---

## 9. Migration Ordering, Idempotency & Type Drift

### 9.1 Migration Hygiene & Rollbacks

- **Total Forward Migrations:** 92 migration files in `supabase/migrations/`.
- **Rollback Coverage:** Only 13 rollback scripts exist in `supabase/rollbacks/` (86% gap). If a production deployment fails on a schema change, automated rollbacks cannot execute.
- **Idempotency Best Practices:** Later migrations correctly adopt `to_regclass` and `IF NOT EXISTS` guards (e.g., `20261017000000_schema_contract_remediation.sql`), preventing deployment collisions.

### 9.2 TypeScript Type Drift

- **Missing `database.types.ts`:** No Supabase CLI generated type definition file exists in `gorentals-frontend/src/types/`.
- **Untyped Clients:**
  ```ts
  // src/lib/supabase.ts
  export const supabase = createBrowserClient(supabaseUrl, supabaseKey);
  ```
  Neither `createBrowserClient` nor `createClient` passes the generic `<Database>` type argument.
- **Consequence:** The entire application operates without compile-time database type checking. Schema changes do not trigger TypeScript compilation errors, allowing column mismatches (e.g. `user_id` vs `owner_id`, `gstin` on `users`) to slip undetected into production.

---

## 10. Prioritized Forensic Findings Catalogue

### FINDING-DB-01: Critical Column Mismatch in `owner_consent_logs` Causing Silent Drop of DPDP Consents

- **Severity:** CRITICAL
- **Category:** Data Integrity & Regulatory Non-Compliance
- **File Citation:** [`gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L122-L135`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L122-L135) vs [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109-L126)
- **Grounded Evidence:**
  The table schema requires unbundled booleans `d1_business_identity` through `d8_dpdp_privacy_notice_unbundled`:
  ```sql
  -- supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql
  CREATE TABLE IF NOT EXISTS public.owner_consent_logs (
    consent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES public.store_onboarding_profiles(store_id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL,
    consent_version TEXT NOT NULL DEFAULT 'v1.0-2026-10-22',
    d1_business_identity BOOLEAN NOT NULL DEFAULT false,
    ...
    consent_sha256_hash TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ```
  The API submission route attempts to insert non-existent columns:
  ```ts
  // src/app/api/owner/onboarding/submit/route.ts
  await adminClient.from('owner_consent_logs').insert({
    owner_user_id: context.ownerId,
    store_id: storeId,
    consent_version: body.consents.consentVersion || 'v1.0-2026-10-22',
    consent_type: entry.type,         // DOES NOT EXIST IN TABLE
    consented: Boolean(entry.consented), // DOES NOT EXIST IN TABLE
    consent_hash: body.consents.consentSha256Hash || 'sha256-verified', // DOES NOT EXIST (column is consent_sha256_hash)
    ip_address_hash: ipHash,         // DOES NOT EXIST (column is ip_address)
    user_agent_hash: uaHash,         // DOES NOT EXIST (column is user_agent)
    consented_at: nowIso,            // DOES NOT EXIST (column is created_at)
  });
  ```
- **Impact:** PostgreSQL throws a column mismatch error (`42703`) on every store onboarding submission. Because the call is wrapped in a silent `catch (cErr) { console.warn(...) }`, the user receives a success response, but `owner_consent_logs` remains empty. GoRentls collects store inventory without legally defensible statutory proof of consent under DPDP Act 2023.
- **Actionable Remediation:** Update the API handler to map incoming consent declarations directly to the `d1`–`d8` boolean columns and correct the column names (`consent_sha256_hash`, `ip_address`, `user_agent`).

---

### FINDING-DB-02: Plaintext PAN Storage in Store Profiles Violating DPDP Act

- **Severity:** CRITICAL
- **Category:** Privacy & Statutory Violation
- **File Citation:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L30`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L30) vs [`supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L225-L227`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L225-L227)
- **Grounded Evidence:**
  Migration `20261007120000` established a secure, vaulted structure for PAN data:
  ```sql
  pan_ciphertext TEXT NOT NULL,
  pan_hash TEXT NOT NULL,
  pan_last4 CHAR(4) NOT NULL CHECK (pan_last4 ~ '^[0-9A-Za-z]{4}$'),
  ```
  Migration `20261022140000` bypassed this vault and stored raw plaintext PANs in `store_onboarding_profiles`:
  ```sql
  pan_number TEXT NOT NULL CHECK (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$'),
  ```
- **Impact:** Storing permanent account numbers in plaintext violates DPDP Rule 6 encryption mandates and exposes unmasked financial PII to all database operators and service-role API queries.
- **Actionable Remediation:** Replace `pan_number` in `store_onboarding_profiles` with `pan_last4` and reference the encrypted `owner_tax_profiles` record.

---

### FINDING-DB-03: Security Invoker Omission on Exposing Views

- **Severity:** HIGH
- **Category:** Security & Tenancy Isolation
- **File Citation:** [`supabase/migrations/202607030018_fix_public_profiles_view.sql#L20-L29`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/202607030018_fix_public_profiles_view.sql#L20-L29) and [`supabase/migrations/20261017000000_schema_contract_remediation.sql#L517-L527`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261017000000_schema_contract_remediation.sql#L517-L527)
- **Grounded Evidence:**
  `store_public_ratings` is defined without `security_invoker = true`:
  ```sql
  CREATE OR REPLACE VIEW public.store_public_ratings AS
  SELECT
      user_id, store_name, store_type, google_rating, google_review_count, google_business_url
  FROM public.owner_kyc_applications
  WHERE status = 'APPROVED';
  GRANT SELECT ON public.store_public_ratings TO anon, authenticated, service_role;
  ```
- **Impact:** In PostgreSQL 15+, views without `security_invoker = true` run with the privileges of the view owner (`postgres`), bypassing underlying table RLS for unauthenticated and authenticated users.
- **Actionable Remediation:** Execute `ALTER VIEW public.store_public_ratings SET (security_invoker = true);` and `ALTER VIEW public.users_public SET (security_invoker = true);`.

---

### FINDING-DB-04: Non-Existent `owner_id` on `bookings` and `user_id` on `owner_payout_accounts` Crashing Dashboard

- **Severity:** HIGH
- **Category:** Application Defect
- **File Citation:** [`gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx#L43-L63`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/payouts/page.tsx#L43-L63) vs [`supabase/migrations/20260520105541_init_schema.sql#L168-L195`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L168-L195)
- **Grounded Evidence:**
  `bookings` defines `listing_id` and `renter_id`, but **no `owner_id` column**:
  ```ts
  // src/app/(dashboard)/owner/payouts/page.tsx
  const { data: completedBookings } = await supabase
    .from('bookings')
    .select('total_amount, security_deposit')
    .eq('owner_id', user!.id) // 42703: column bookings.owner_id does not exist
  ```
- **Impact:** PostgREST rejects the query with HTTP 400. The owner payout dashboard displays zero earnings and fails to load bank accounts.
- **Actionable Remediation:** Join through `listings.owner_id` or query using a view that projects `owner_id`.

---

### FINDING-DB-05: Non-Existent `users.gstin` Column Crashing Invoicing Cron

- **Severity:** HIGH
- **Category:** Asynchronous Job Failure
- **File Citation:** [`gorentals-frontend/src/services/invoicing.ts#L13-L18`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/invoicing.ts#L13-L18) vs [`supabase/migrations/20260520105541_init_schema.sql#L63-L72`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L63-L72)
- **Grounded Evidence:**
  The invoicing service queries `users.gstin`:
  ```ts
  // src/services/invoicing.ts
  const { data: booking, error: fetchErr } = await supabase
    .from('bookings')
    .select(`
      *,
      listing:listings (
        title,
        owner:users (
          id, email, full_name, gstin  // FAILS: column users.gstin does not exist
        )
      )
    `)
  ```
- **Impact:** Asynchronous invoice generation cron fails permanently for every job in `invoice_generation_jobs`.
- **Actionable Remediation:** Update the join to query GSTIN from `owner_gst_registrations` or `store_onboarding_profiles`.

---

### FINDING-DB-06: Currency Precision Mismatch: Rupees vs Paise

- **Severity:** HIGH
- **Category:** Financial Integrity
- **File Citation:** [`supabase/migrations/20260520105541_init_schema.sql#L145`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L145) vs [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L86`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L86)
- **Grounded Evidence:**
  `listings.price_per_day` is `NUMERIC(12,2)` (Rupees). `vehicle_bookings.base_rental_paise` is `BIGINT` (Paise).
- **Impact:** Application code that transfers prices without an explicit `* 100` conversion produces 100x pricing and payout errors.
- **Actionable Remediation:** Enforce a single canonical currency unit across all database tables (Integer Paise `BIGINT`) or implement explicit generated columns for conversion.

---

### FINDING-DB-07: RLS Policy Mismatch on `vehicle_bookings` and Accumulators

- **Severity:** HIGH
- **Category:** Access Control Failure
- **File Citation:** [`supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L251-L263`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261021000000_vehicle_payments_engine_core.sql#L251-L263)
- **Grounded Evidence:**
  The RLS policy assumes `store_id` is a user UUID:
  ```sql
  CREATE POLICY "renter_read_own_vehicle_bookings" ON public.vehicle_bookings
      FOR SELECT TO authenticated
      USING (
          renter_id = (SELECT auth.uid()) OR
          store_id = (SELECT auth.uid()) -- MISMATCH: store_id is a store UUID
      );
  ```
- **Impact:** In `store_onboarding_profiles`, `store_id` is a randomly generated store UUID. `store_id = (SELECT auth.uid())` evaluates to `FALSE` for all owners, blocking store owners from viewing their own bookings under client RLS.
- **Actionable Remediation:** Update the policy to join with `store_onboarding_profiles`:
  ```sql
  EXISTS (
      SELECT 1 FROM public.store_onboarding_profiles sop
      WHERE sop.store_id = vehicle_bookings.store_id
        AND sop.owner_user_id = (SELECT auth.uid())
  )
  ```

---

### FINDING-DB-08: Premature Immutability on `ledger_transactions`

- **Severity:** MEDIUM
- **Category:** Audit Trail Vulnerability
- **File Citation:** [`supabase/migrations/202607030010_immutable_ledger_sealing.sql#L10-L14`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/202607030010_immutable_ledger_sealing.sql#L10-L14)
- **Grounded Evidence:**
  ```sql
  IF v_booking.status = 'COMPLETED' AND v_booking.dispute_window_ends_at < NOW() THEN
    RAISE EXCEPTION 'Immutable Ledger Violation: Ledger entries for completed booking % (dispute window closed) are sealed and cannot be modified.', v_booking.id;
  END IF;
  ```
- **Impact:** Any transaction prior to booking completion is unsealed and can be updated or deleted without triggering an immutability error.
- **Actionable Remediation:** Attach `private.enforce_append_only()` to `ledger_transactions` and `ledger_postings`. Financial corrections must be made via reversing journal entries, never by mutating historical rows.

---

### FINDING-DB-09: Orphaned Store Records Due to Missing Foreign Key to Users

- **Severity:** MEDIUM
- **Category:** Referential Integrity & Retention
- **File Citation:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L13`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L13)
- **Grounded Evidence:**
  `store_onboarding_profiles.owner_user_id UUID NOT NULL` lacks `REFERENCES public.users(id) ON DELETE CASCADE`.
- **Impact:** If a user is deleted, their store onboarding profile and consent logs remain orphaned in the database, containing PII that cannot be automatically cleared.
- **Actionable Remediation:** Add `ALTER TABLE public.store_onboarding_profiles ADD CONSTRAINT fk_store_onboarding_owner FOREIGN KEY (owner_user_id) REFERENCES public.users(id) ON DELETE CASCADE;`.

---

### FINDING-DB-10: One-Way Synchronization Loop on Bookings Status

- **Severity:** MEDIUM
- **Category:** State Machine Drift
- **File Citation:** [`supabase/migrations/20260621120000_sync_booking_status.sql#L4-L6`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260621120000_sync_booking_status.sql#L4-L6)
- **Grounded Evidence:**
  The trigger syncs only when `status` is updated, not when `booking_status` is updated:
  ```sql
  IF (TG_OP = 'INSERT') OR (NEW.status IS DISTINCT FROM OLD.status) THEN
    NEW.booking_status := NEW.status;
  END IF;
  ```
- **Impact:** Updates targeting `booking_status` directly cause permanent state desynchronization between the two status columns.
- **Actionable Remediation:** Deprecate `booking_status` or implement a bidirectional synchronization trigger.

---

### FINDING-DB-11: 32 Unindexed Foreign Keys Causing Sequential Scan Latency

- **Severity:** MEDIUM
- **Category:** Performance & Locking
- **File Citation:** [`supabase/migrations/20260520105541_init_schema.sql`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql)
- **Grounded Evidence:**
  AST analysis confirmed 32 foreign keys without leading B-tree indexes, including `blocked_dates.booking_id`, `conversations.booking_id`, `favorites.listing_id`, `payouts.owner_id`, and `refund_outbox.booking_id`.
- **Impact:** Deletions on parent rows lock referencing tables and execute full sequential table scans.
- **Actionable Remediation:** Generate and apply a migration creating covering B-tree indexes for all 32 unindexed foreign keys.

---

### FINDING-DB-12: Complete Absence of Generated TypeScript Definitions (`database.types.ts`)

- **Severity:** MEDIUM
- **Category:** Developer Ergonomics & Type Safety
- **File Citation:** [`gorentals-frontend/src/lib/supabase.ts#L31-L35`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/supabase.ts#L31-L35)
- **Grounded Evidence:**
  No `database.types.ts` file exists in the repository. The Supabase client is initialized without type parameters:
  ```ts
  export const supabase = createBrowserClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseKey || 'placeholder', realtimeConfig);
  ```
- **Impact:** 100% of PostgREST queries return untyped payloads, allowing schema-contract mismatches to bypass `npx tsc --noEmit` and reach production undetected.
- **Actionable Remediation:** Run `supabase gen types typescript --local > gorentals-frontend/src/types/database.types.ts` and initialize Supabase clients with `createBrowserClient<Database>`.

---

## Conclusion & Strategic Remediation Roadmap

The GoRentls database architecture has reached a tipping point where rapid iterative prototyping has outpaced relational governance. To achieve enterprise stability, DPDP statutory compliance, and zero-downtime scalability, the engineering team must execute the following remediation roadmap:

1. **Immediate P0 Patch (Within 24 Hours):**
   - Fix column names in `src/app/api/owner/onboarding/submit/route.ts` to populate `owner_consent_logs` correctly.
   - Patch `src/app/(dashboard)/owner/payouts/page.tsx` and `src/services/invoicing.ts` to eliminate non-existent column queries (`user_id` on payouts, `gstin` on users).
   - Harden `store_public_ratings` and `users_public` views with `WITH (security_invoker = true)`.
2. **Phase 1 Schema Consolidation (Sprint 1):**
   - Consolidate `owner_tax_profiles`, `owner_tax_profile`, and `store_onboarding_profiles` into a single authoritative tax entity.
   - Unify `owner_payout_accounts`, `payout_methods`, and `owner_bank_accounts`.
   - Attach `private.enforce_append_only()` to `owner_consent_logs` and `ledger_postings`.
3. **Phase 2 Type Safety & Verification (Sprint 2):**
   - Generate `database.types.ts` via Supabase CLI and enforce `<Database>` generic parameters on all Supabase client instances.
   - Apply covering indexes on all 32 unindexed foreign keys.
   - Implement Cryptographic Erasure (Crypto-Shredding) to reconcile DPDP Section 12 right-to-erasure requirements with immutable append-only compliance ledgers.
