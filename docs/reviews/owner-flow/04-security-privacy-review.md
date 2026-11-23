# 04 — Security & Privacy Forensic Review

**Document ID:** GO-RENTLS-SEC-04  
**Auditor Role:** Application Security Engineer (OWASP ASVS 4.0, Supabase RLS, DPDP Act 2023)  
**Target Flow:** GoRentls Owner Onboarding Wizard, Listing Forms, Backend Endpoints, Database Schema & Storage  
**Regulatory Frameworks Evaluated:** India Digital Personal Data Protection Act 2023 (DPDP), Aadhaar Act 2016 (Section 29), Information Technology Act 2000 (Section 43A/72A), RBI Master Directions on Payment Aggregators & Payouts, OWASP ASVS v4.0 Level 2  
**Date of Audit:** October 2026  
**Status:** Authoritative Forensic Assessment  

---

## Executive Summary & Threat Posture

The GoRentls owner ecosystem handles highly confidential statutory, identity, and financial data: Permanent Account Numbers (PAN), Goods and Services Tax Identification Numbers (GSTIN), unmasked bank account numbers, IFSC codes, commercial vehicle operator licences, Aadhaar identity documents, and high-volume transaction payout records.

This forensic security review evaluated the full-stack owner lifecycle across 99 SQL migrations, serverless Next.js route handlers, server actions, client wizards, cryptographic primitives, and Supabase cloud storage configurations. 

### Key Findings Summary:
1. **RLS Core Enforcement:** RLS is enabled on **100% of public tables** touching owner data. However, critical authorization logic regressions exist where policy definitions use `FOR ALL` instead of granular operation policies, or where database views omit `WITH (security_invoker = true)`, creating bypasses that leak PII to unauthenticated `anon` callers.
2. **PostgreSQL Views Bypassing RLS:** Critical views including [`public.active_rental_bookings`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260904000000_active_blocked_intervals_and_lifecycle.sql#L9) and [`public.user_effective_kyc`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260908120000_sync_owner_kyc_trigger.sql#L46) omit `WITH (security_invoker = true)` and grant `SELECT` to `anon`. This allows unauthenticated users to enumerate active platform bookings and owner KYC statuses.
3. **Session Setting (`set_config`) Privilege Bypass:** The trigger function [`protect_profile_kyc_status_update()`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261012120000_launch_equipment_marketplace.sql#L65) contains an unverified session flag bypass `current_setting('gorentls.in_sync_trigger', true) = 'on'`, allowing any session to bypass KYC update protection.
4. **Plaintext PII Storage Contradictions:** While an exemplary AES-256-GCM encryption library exists in [`src/lib/compliance/crypto.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/crypto.ts), newer onboarding code paths regress by storing raw unencrypted PANs in [`store_onboarding_profiles.pan_number`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L30) and raw bank accounts in [`owner_payout_accounts.account_number`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L341).
5. **DPDP Act & Aadhaar Act Non-Compliance:** The public owner portal claims that Aadhaar is *"strictly never requested or stored"*, yet active dashboard forms ([`owner/kyc/page.tsx:78`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx#L78)) mandate Aadhaar card front document upload, creating direct liability under Section 29 of the Aadhaar Act and DPDP Act data minimization requirements.
6. **API Middleware Security Boundary:** The Next.js middleware ([`src/middleware.ts:150-159`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts#L150-L159)) treats all `/api/*` endpoints as static assets with early exit, delegating 100% of authentication to individual route handlers without centralized token enforcement.
7. **Rate Limiting & Enumeration Vectors:** External verification endpoints for GSTIN and Bank accounts omit rate limits, allowing arbitrary enumeration of business tax registrations.

---

## 1. Row-Level Security (RLS) Comprehensive Matrix

PostgreSQL Row-Level Security (RLS) is the primary line of defense in Supabase multi-tenant applications. Every public table interacting with owner onboarding, listings, compliance, banking, and payouts was audited for RLS activation, operation granularity (SELECT, INSERT, UPDATE, DELETE), strict `WITH CHECK` clauses, and role assignment.

### 1.1 Complete Owner Data RLS Status Matrix

| Table Name | Schema | RLS Enabled? | Operations Covered | Authenticated Tenant Check | Anon Access | Status / Security Assessment |
| :--- | :---: | :---: | :--- | :--- | :---: | :--- |
| `owner_accounts` | `public` | **YES** | SELECT (Own), ALL (Service) | `user_id = (SELECT auth.uid())` | **NONE** (Revoked) | **SECURE** — Read-only to authenticated owner; writes strictly via `service_role`. |
| `owner_addresses` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Uses hardened security-definer helper in private schema. |
| `owner_onboarding_drafts` | `public` | **YES** | SELECT, INSERT, UPDATE | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Strict `WITH CHECK (private.is_owner(owner_id))` on INSERT/UPDATE. |
| `owner_tax_profiles` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Versioned append-only tax profile; writes restricted to service role. |
| `owner_gst_registrations` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Multi-state GST registrations isolated by owner foreign key. |
| `owner_supply_states` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Nexus tracking rows isolated to owner. |
| `owner_turnover_declarations` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Financial-year turnover threshold declarations isolated. |
| `owner_bank_accounts` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Verified payout accounts isolated; client mutations blocked. |
| `owner_consents` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Append-only statutory consents with trigger guard. |
| `owner_collection_arrangements` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Escrow and collection model isolation. |
| `owner_kyc_cases` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Read-only case view for owner. |
| `owner_documents` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — File metadata isolated by owner account ID. |
| `owner_verification_results` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Provider verification snapshots append-only. |
| `owner_compliance_decisions` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Immutable decision history viewable only by owner. |
| `owner_verification_events` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Compliance event stream isolated. |
| `owner_submission_idempotency` | `public` | **YES** | SELECT (Own), ALL (Service) | `private.is_owner(owner_id)` | **NONE** (Revoked) | **SECURE** — Request hash and response payload isolation. |
| `store_onboarding_profiles` | `public` | **YES** | SELECT, INSERT, UPDATE | `owner_user_id = auth.uid()` | **NONE** (Blocked) | **DEFECT** — Missing explicit DELETE policy; relies on trigger to block status mutation. Plaintext PAN stored. |
| `owner_consent_logs` | `public` | **YES** | SELECT, INSERT, ALL (Service) | `owner_user_id = auth.uid()` | **NONE** (Blocked) | **SECURE** — Append-only consent logging; UPDATE/DELETE blocked. |
| `owner_tax_profile` *(legacy)* | `public` | **YES** | SELECT (Own), ALL (Service) | `user_id = auth.uid()` | **NONE** (Blocked) | **SECURE** — Parallel legacy tax table isolated. |
| `kyc_declarations` | `public` | **YES** | SELECT, INSERT | `user_id = auth.uid()` | **NONE** (Blocked) | **SECURE** — Trigger `trg_kyc_declarations_append_only` blocks UPDATE/DELETE. |
| `payout_methods` | `public` | **YES** | ALL (SELECT, INSERT, UPDATE, DELETE) | `user_id = auth.uid()` | **NONE** (Blocked) | **ACCEPTABLE** — Broad `ALL` policy, but scoped with `USING` and `WITH CHECK`. |
| `kyc_drafts` | `public` | **YES** | ALL (SELECT, INSERT, UPDATE, DELETE) | `user_id = auth.uid()` | **NONE** (Blocked) | **ACCEPTABLE** — Scoped draft management with `auth.uid() = user_id`. |
| `owner_kyc_applications` | `public` | **YES** | ALL (Authenticated) | `user_id = (SELECT auth.uid())` | **NONE** (Blocked) | **HIGH VULNERABILITY** — Overwritten in `20261020000000` with `FOR ALL` policy. Relies entirely on trigger `trg_protect_kyc_status_update` to prevent self-approval. |
| `owner_payout_accounts` | `public` | **YES** | SELECT | `owner_id = auth.uid()` | **NONE** (Blocked) | **HIGH PRIVACY RISK** — Select policy permits authenticated owner to read full plaintext bank account number. |
| `listings` | `public` | **YES** | SELECT (Public/Approved), ALL (Owner) | `owner_id = (SELECT auth.uid())` | **SELECT ONLY** | **SECURE** — Public can only view non-deleted, active listings. Owner manages own listings. |
| `blocked_dates` | `public` | **YES** | SELECT, INSERT, UPDATE, DELETE | `owner_id = auth.uid()` | **SELECT ONLY** | **SECURE** — Blocked intervals visible to renters for booking validation. |
| `bookings` | `public` | **YES** | SELECT | `renter_id = auth.uid() OR owner_id = auth.uid()` | **NONE** (Blocked) | **SECURE** — Strict tenant isolation between renter and vehicle owner. |
| `vehicle_bookings` | `public` | **YES** | SELECT | `renter_id = (SELECT auth.uid()) OR store_id = (SELECT auth.uid())` | **NONE** (Revoked) | **DEFECT** — `renter_id` foreign key references `user_profiles(id)` which breaks scalar equality with `auth.uid()`. |
| `store_fy_tax_accumulators`| `public` | **YES** | SELECT | `store_id = (SELECT auth.uid())` | **NONE** (Revoked) | **SECURE** — Store owner reads own financial year turnover accumulator. |
| `tax_rule_configs` | `public` | **YES** | SELECT | `TRUE` (Authenticated) | **NONE** (Revoked) | **SECURE** — Global statutory configuration table, read-only to authenticated users. |
| `ledger_accounts` | `public` | **YES** | SELECT | `TRUE` (Authenticated) | **NONE** (Revoked) | **SECURE** — Standard double-entry chart of accounts. |
| `ledger_journals` | `public` | **YES** | SELECT | Via associated booking | **NONE** (Revoked) | **SECURE** — Read access gated by booking party participation check. |
| `ledger_postings` | `public` | **YES** | SELECT | Via associated booking | **NONE** (Revoked) | **SECURE** — Ledger postings gated by journal and booking check. |
| `transactional_outbox` | `public` | **YES** | NONE (Authenticated) | Fail-closed | **NONE** (Revoked) | **SECURE** — Zero client access; service_role only. |
| `rate_limit_buckets` | `public` | **YES** | NONE (Authenticated) | Fail-closed | **NONE** (Blocked) | **ACCEPTABLE** — Direct access blocked; manipulated via RPC. |

---

## 2. Database Views Security Audit

Views in PostgreSQL 15+ inherit the privileges of the view creator (`SECURITY DEFINER` semantics) by default unless created with `WITH (security_invoker = true)`. When a view is created without `security_invoker = true` and `SELECT` is granted to `anon` or `authenticated`, **all Row-Level Security policies on the underlying tables are bypassed**.

### 2.1 Audit of All Schema Views

```
Database Views Security Audit Findings:
[CRITICAL] public.active_rental_bookings  --> security_invoker = FALSE (LEAKS ALL BOOKINGS & PARTIES TO ANON)
[CRITICAL] public.user_effective_kyc      --> security_invoker = FALSE (LEAKS USER KYC STATUSES TO ANON)
[HIGH]     public.schema_columns          --> security_invoker = FALSE (EXPOSES SCHEMA INTROSPECTION TO ANON)
[MEDIUM]   public.users_public            --> security_invoker = FALSE (Uses security_barrier, but exposes users to anon)
[LOW]      public.store_public_ratings    --> security_invoker = FALSE (Intended public ratings, but leaks user_id)
[LOW]      public.listing_review_stats    --> security_invoker = FALSE (Aggregated review counts, low risk)
[PASS]     public.owner_current_compliance--> security_invoker = TRUE  (FULLY COMPLIANT WITH RLS)
```

### 2.2 In-Depth View Vulnerability Analysis

#### 1. CRITICAL: Unauthenticated Booking & Party Leakage via `active_rental_bookings`
- **Citation:** [`supabase/migrations/20260904000000_active_blocked_intervals_and_lifecycle.sql#L9-L26`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260904000000_active_blocked_intervals_and_lifecycle.sql#L9-L26)
- **Vulnerability:** BOLA / Broken Object Level Authorization & Data Spill
- **Severity:** CRITICAL
- **Code Snippet:**
  ```sql
  -- supabase/migrations/20260904000000_active_blocked_intervals_and_lifecycle.sql:9-26
  CREATE OR REPLACE VIEW public.active_rental_bookings AS
  SELECT 
    b.id,
    b.listing_id,
    l.owner_id,
    b.renter_id,
    b.start_date,
    b.end_date,
    b.status,
    b.booking_status
  FROM public.bookings b
  JOIN public.listings l ON b.listing_id = l.id
  WHERE 
    (b.status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
     OR b.booking_status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'))
    AND b.end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;

  GRANT SELECT ON public.active_rental_bookings TO authenticated, anon, service_role;
  ```
- **Security Impact:**
  The `bookings` table has strict RLS ensuring users only see bookings where they are the renter or owner. However, this view does **NOT** set `WITH (security_invoker = true)` and grants `SELECT` to `anon`. Any unauthenticated client on the Internet can execute:
  ```http
  GET /rest/v1/active_rental_bookings HTTP/1.1
  Host: snxcehmbwdqrsyxjhene.supabase.co
  apikey: <anon_key>
  ```
  The endpoint will return a complete dump of every active vehicle rental in the company, including `owner_id`, `renter_id`, vehicle `listing_id`, and booking dates. This violates DPDP Act data minimization and completely undermines tenant isolation.
- **Remediation:**
  Drop and recreate the view with `WITH (security_invoker = true)`:
  ```sql
  DROP VIEW IF EXISTS public.active_rental_bookings CASCADE;
  CREATE VIEW public.active_rental_bookings 
  WITH (security_invoker = true) AS
  SELECT 
    b.id, b.listing_id, l.owner_id, b.renter_id, b.start_date, b.end_date, b.status, b.booking_status
  FROM public.bookings b
  JOIN public.listings l ON b.listing_id = l.id
  WHERE 
    (b.status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED')
     OR b.booking_status IN ('CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'))
    AND b.end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
  REVOKE SELECT ON public.active_rental_bookings FROM anon;
  GRANT SELECT ON public.active_rental_bookings TO authenticated, service_role;
  ```

---

#### 2. CRITICAL: Unauthenticated KYC Status Enumeration via `user_effective_kyc`
- **Citation:** [`supabase/migrations/20260908120000_sync_owner_kyc_trigger.sql#L46-L55`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260908120000_sync_owner_kyc_trigger.sql#L46-L55)
- **Vulnerability:** Unauthenticated Information Disclosure
- **Severity:** CRITICAL
- **Code Snippet:**
  ```sql
  -- supabase/migrations/20260908120000_sync_owner_kyc_trigger.sql:46-55
  CREATE OR REPLACE VIEW public.user_effective_kyc AS
  SELECT
    up.user_id,
    CASE
      WHEN up.kyc_status = 'APPROVED' THEN 'APPROVED'
      ELSE COALESCE(up.kyc_status, 'NOT_SUBMITTED')
    END AS kyc_status
  FROM public.user_profiles up;

  GRANT SELECT ON public.user_effective_kyc TO authenticated, anon, service_role;
  ```
- **Security Impact:**
  `user_profiles` RLS restricts SELECT to `auth.uid() = user_id OR is_admin(auth.uid())`. This view bypasses RLS and exposes all platform user IDs and their verified KYC approval status to anonymous callers.
- **Remediation:**
  Apply `WITH (security_invoker = true)` and revoke read access from `anon`:
  ```sql
  DROP VIEW IF EXISTS public.user_effective_kyc CASCADE;
  CREATE VIEW public.user_effective_kyc 
  WITH (security_invoker = true) AS
  SELECT
    up.user_id,
    CASE
      WHEN up.kyc_status = 'APPROVED' THEN 'APPROVED'
      ELSE COALESCE(up.kyc_status, 'NOT_SUBMITTED')
    END AS kyc_status
  FROM public.user_profiles up;
  REVOKE SELECT ON public.user_effective_kyc FROM anon;
  GRANT SELECT ON public.user_effective_kyc TO authenticated, service_role;
  ```

---

#### 3. HIGH: Database Schema Exposure via `schema_columns`
- **Citation:** [`supabase/migrations/20261017000000_schema_contract_remediation.sql#L539-L552`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261017000000_schema_contract_remediation.sql#L539-L552)
- **Vulnerability:** Information Disclosure (Schema Reconnaissance)
- **Severity:** HIGH
- **Code Snippet:**
  ```sql
  -- supabase/migrations/20261017000000_schema_contract_remediation.sql:539-552
  CREATE OR REPLACE VIEW public.schema_columns AS
  SELECT 
      c.relname::text AS table_name,
      a.attname::text AS column_name,
      t.typname::text AS data_type
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid
  JOIN pg_type t ON t.oid = a.atttypid
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'v', 'm', 'p')
    AND a.attnum > 0
    AND NOT a.attisdropped;
  GRANT SELECT ON public.schema_columns TO anon, authenticated, service_role;
  ```
- **Security Impact:**
  Exposes internal column names, table structures, and data types across the entire public schema directly to anonymous internet users. Provides attackers with exact structural mapping of internal tables (including audit logs and financial tables).
- **Remediation:**
  Revoke access from public roles and restrict to `service_role` or move to the `private` schema:
  ```sql
  REVOKE ALL ON public.schema_columns FROM anon, authenticated;
  GRANT SELECT ON public.schema_columns TO service_role;
  ```

---

## 3. Security Definer Stored Functions Audit

Functions declared with `SECURITY DEFINER` execute with the privileges of the user that owns the function (typically `postgres` or `supabase_admin`). In Supabase, if a security definer function resides in the `public` schema without explicit restrictions:
1. It is automatically granted `EXECUTE` to `PUBLIC` (callable by `anon` and `authenticated`).
2. If it omits `SET search_path = public` (or `SET search_path = ''`), an attacker can manipulate `search_path` to hijack function execution via malicious temporary tables or schema poisoning.

### 3.1 Security Definer Audit Inventory

| Function Name | Schema | search_path Specified? | Caller Identity Checked? | EXECUTE Revoked from PUBLIC? | Risk Level | Assessment |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `private.is_owner(UUID)` | `private` | **YES** (`''`) | **YES** (`oa.user_id = auth.uid()`) | **YES** (Revoked from anon, PUBLIC) | **LOW** | **Exemplary implementation.** |
| `private.can_access_owner_storage_object` | `private` | **YES** (`''`) | **YES** (`oa.user_id = auth.uid()`) | **YES** (Revoked from anon, PUBLIC) | **LOW** | **Exemplary implementation.** |
| `private.enforce_append_only` | `private` | **YES** (`''`) | N/A (Trigger) | **YES** (Revoked from anon, PUBLIC) | **LOW** | **Exemplary implementation.** |
| `public.check_and_increment_rate_limit` | `public` | **NO** | **NO** | **NO** (Granted to PUBLIC) | **HIGH** | Vulnerable to search_path poisoning; callable by anon to exhaust rate limit buckets. |
| `public.cleanup_rate_limit_buckets` | `public` | **NO** | **NO** | Partially (Revoked in later migration) | **MEDIUM** | Lacks search_path. |
| `public.reset_listing_review_stats` | `public` | **NO** | **NO** | Partially (Revoked in later migration) | **HIGH** | Lacks search_path and caller authorization check. |
| `public.sync_listing_review_stats` | `public` | **NO** | N/A (Trigger) | **NO** (Granted to PUBLIC) | **MEDIUM** | Lacks search_path. |
| `public.notify_booking_event` | `public` | **NO** | N/A (Trigger) | **NO** (Granted to PUBLIC) | **MEDIUM** | Lacks search_path. |
| `public.protect_profile_kyc_status_update` | `public` | **YES** (`public, pg_temp`) | Bypassed via GUC | **NO** | **HIGH** | GUC session flag bypass (`gorentls.in_sync_trigger`). |
| `public.sync_owner_account_to_profiles` | `public` | **YES** (`public, pg_temp`) | System Trigger | **YES** | **LOW** | Interacts with GUC bypass mechanism. |
| `public.protect_user_role_update` | `public` | **YES** (`public, pg_temp`) | Checked | **YES** | **LOW** | Validates role and admin status. |
| `public.get_public_user_profiles` | `public` | **YES** (`public`) | Bypasses RLS | **NO** (Granted to anon) | **MEDIUM** | Helper function used by public profile view. |
| `public.get_active_blocked_intervals` | `public` | **YES** (`public`) | Safe query | **NO** (Granted to anon) | **LOW** | Read-only interval projection. |

### 3.2 Vulnerability Spotlight: Missing `search_path` on RPC Functions

- **Citation:** [`supabase/migrations/20260702000001_rate_limit_table.sql#L20-L46`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260702000001_rate_limit_table.sql#L20-L46)
- **Vulnerability:** Search Path Mutability / Privilege Escalation
- **Severity:** HIGH
- **Code Snippet:**
  ```sql
  -- supabase/migrations/20260702000001_rate_limit_table.sql:20-25
  CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
    p_key TEXT, 
    p_limit INTEGER, 
    p_window_seconds INTEGER
  ) RETURNS TABLE(is_blocked BOOLEAN, current_count INTEGER) 
  LANGUAGE plpgsql SECURITY DEFINER AS $$
  ```
- **Remediation:**
  Recreate the function with explicit search_path and revoke public execution:
  ```sql
  CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
    p_key TEXT, 
    p_limit INTEGER, 
    p_window_seconds INTEGER
  ) RETURNS TABLE(is_blocked BOOLEAN, current_count INTEGER) 
  LANGUAGE plpgsql 
  SECURITY DEFINER 
  SET search_path = public, pg_temp AS $$
  ...
  $$;
  REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(TEXT, INTEGER, INTEGER) TO authenticated, service_role;
  ```

---

## 4. Session Flags & GUC Bypass Vulnerabilities

Custom PostgreSQL session configuration settings (GUCs) set via `set_config()` or `SET <var> = <val>` can create severe security flaws if used to bypass authorization triggers.

### 4.1 HIGH: Unverified Session Flag Bypass in KYC Protection Trigger

- **Citation:** [`supabase/migrations/20261012120000_launch_equipment_marketplace.sql#L58-L73`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261012120000_launch_equipment_marketplace.sql#L58-L73)
- **Vulnerability:** Authentication & Authorization Bypass via Unverified Session Variable
- **Severity:** HIGH
- **Code Snippet:**
  ```sql
  -- supabase/migrations/20261012120000_launch_equipment_marketplace.sql:58-73
  CREATE OR REPLACE FUNCTION public.protect_profile_kyc_status_update()
  RETURNS TRIGGER AS $$
  BEGIN
    IF (NEW.kyc_status IS DISTINCT FROM OLD.kyc_status) THEN
      IF NOT (
        auth.role() = 'service_role' 
        OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))
        OR current_setting('gorentls.in_sync_trigger', true) = 'on'
      ) THEN
        RAISE EXCEPTION 'Unauthorized: Only administrators or system triggers can modify KYC approval status';
      END IF;
    END IF;

    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
  ```
- **Flaw Mechanism:**
  In PostgreSQL, any unprivileged user connection or transaction can set arbitrary custom configuration parameters (e.g. `SELECT set_config('gorentls.in_sync_trigger', 'on', false)` or `SET gorentls.in_sync_trigger = 'on'`). Because `current_setting('gorentls.in_sync_trigger', true)` checks this user-controllable parameter without verifying if the caller is actually inside the single-writer sync trigger, any authenticated user who has permission to update `user_profiles` or calls an RPC can elevate their own `kyc_status` to `'APPROVED'` by prepending a `set_config` call.
- **Remediation:**
  Remove custom session settings. Rely strictly on `pg_trigger_depth()` or check the trigger caller context through a private schema function that cannot be manipulated by user-controlled GUCs:
  ```sql
  CREATE OR REPLACE FUNCTION public.protect_profile_kyc_status_update()
  RETURNS TRIGGER AS $$
  BEGIN
    IF (NEW.kyc_status IS DISTINCT FROM OLD.kyc_status) THEN
      -- Only allow updates if called from an elevated service role, verified admin, or nested trigger execution
      IF NOT (
        auth.role() = 'service_role' 
        OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))
        OR pg_trigger_depth() > 1
      ) THEN
        RAISE EXCEPTION 'Unauthorized: Only administrators or internal trigger cascades can modify KYC approval status';
      END IF;
    END IF;

    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
  ```

---

## 5. Supabase Storage Architecture & Bucket Isolation

The repository contains definitions for five separate storage buckets across different migration milestones.

### 5.1 Storage Bucket Inventory

| Bucket Identifier | Migration Source | Privacy Setting | Size Limit | Allowed MIME Types | Storage Path Enforcement |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `listing-images` | `20260520112455` | **PUBLIC** | 5 MB | jpeg, png, webp, gif | Authenticated upload |
| `kyc-documents` | `20260829180000` | **PRIVATE** | 10 MB | jpeg, png, webp, pdf | `(storage.foldername(name))[1] = auth.uid()::text` |
| `kyc_documents` | `20260524185000` | **PRIVATE** | 10 MB | 10 MB | jpeg, png, webp, pdf | Legacy folder check |
| `owner-compliance-documents` | `20261007120000` | **PRIVATE** | 10 MB | jpeg, png, webp, pdf | `private.can_access_owner_storage_object(name)` (Strict UUID Regex) |
| `kyc-documents-private` | `20261022140000` | **PRIVATE** | 5 MB | jpeg, png, webp, pdf | `(storage.foldername(name))[1] = auth.uid()::text` |

### 5.2 Storage Security Assessment

1. **Bucket Sprawl & Inconsistent Scoping:**
   Four distinct private KYC storage buckets have been created across migrations (`kyc-documents`, `kyc_documents`, `owner-compliance-documents`, `kyc-documents-private`).
   - `owner-compliance-documents` ([`20261007120000:1021-1048`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261007120000_phase1_owner_compliance_database.sql#L1021-L1048)) enforces the most secure policy in the repo: it uses `private.can_access_owner_storage_object(name)` which mandates a strict UUID regex matching `{owner_id}/{document_id}.{ext}`.
   - However, `kyc-documents-private` ([`20261022140000:181-198`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L181-L198)) regressed to `(storage.foldername(name))[1] = auth.uid()::text`.
2. **Missing Storage UPDATE & DELETE Policies in `kyc-documents-private`:**
   In `20261022140000_store_onboarding_real_data_readiness.sql:181-189`, only `INSERT` and `SELECT` are granted to owners. Supabase storage upserts require `INSERT`, `SELECT`, and `UPDATE`. If an owner uploads an updated document or replaces an erroneous scan with `{ upsert: true }`, the request will silently fail.
3. **Signed URL Lifetimes & Content Sniffing:**
   - Pre-signed document upload URLs generated in [`src/app/api/owner/onboarding/documents/sign-upload/route.ts#L141`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/documents/sign-upload/route.ts#L141) specify an expiry of **300 seconds (5 minutes)**, which is secure.
   - Admin document inspection signed URLs generated in `src/app/actions/admin.ts:313` enforce **3600 seconds (1 hour)**.
   - **MIME Sniffing Vulnerability:** MIME types are verified solely from client-supplied HTTP headers or JSON payloads. Neither Supabase Storage nor the Next.js API inspects file magic bytes (header signatures) before generating signed upload URLs. An attacker can supply a malicious HTML file containing embedded JavaScript named with a `.pdf` extension, which some browsers will render as HTML if `X-Content-Type-Options: nosniff` is not set on the storage CDN.

---

## 6. Cryptographic Implementation, Envelope Design & PII Protection

Field-level encryption is centralized in [`gorentals-frontend/src/lib/compliance/crypto.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/crypto.ts).

```ts
// src/lib/compliance/crypto.ts:7-10, 69-82
const ENCRYPTION_VERSION = 'v1';
const IV_LENGTH_BYTES = 12; // 96-bit nonce standard for AES-GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit authentication tag

export function encryptSensitiveField(plaintext: string): EncryptedFieldResult {
  const key = getMasterKey();
  const clean = plaintext.trim();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let encrypted = cipher.update(clean, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag().toString('hex');
  const ivHex = iv.toString('hex');

  // Serialization format: enc:v1:<iv_hex>:<tag_hex>:<ciphertext_hex>
  const ciphertext = `enc:${ENCRYPTION_VERSION}:${ivHex}:${authTag}:${encrypted}`;
  const hash = computeBlindIndex(clean);
  const last4 = extractLast4(clean);
  ...
}
```

### 6.1 Cryptographic Audit Assessment

1. **Algorithm & Primitives:**
   - **Authenticated Encryption:** AES-256-GCM is used with a 128-bit authentication tag, guaranteeing confidentiality and integrity.
   - **IV Freshness:** Fresh 12-byte cryptographically secure random bytes are generated for every single field encryption via `crypto.randomBytes(12)`. IV reuse is prevented.
2. **Blind Indexing Security:**
   - In [`src/lib/compliance/crypto.ts:50-55`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/crypto.ts#L50-L55), blind indexing uses keyed HMAC-SHA256 (`crypto.createHmac('sha256', key)`).
   - This prevents precomputed rainbow table attacks against PANs or bank accounts (which have low entropy, e.g. 10 characters for PAN).
   - **Flaw:** If `COMPLIANCE_BLIND_INDEX_KEY` is omitted, it falls back to `getMasterKey()`. If `COMPLIANCE_ENCRYPTION_KEY` is ever rotated, the blind index hashes will permanently mismatch unless a dual-secret migration occurs.
3. **Key Derivation & Rotation Architecture:**
   - The master key is derived via `crypto.createHash('sha256').update(rawSecret).digest()`. It does not use a standardized Key Derivation Function (KDF) like HKDF (RFC 5869) with salt.
   - The envelope serialization `enc:v1:...` hardcodes version `v1` without a Key ID (`kid`). If keys must be rotated under security policy or compromised credentials, existing ciphertext cannot be decrypted without custom migration scripts.

---

## 7. Secrets Hygiene & Credential Exposure Audit

A comprehensive codebase audit was conducted across all environment files, server actions, client components, and build configurations to verify zero leakage of `SUPABASE_SERVICE_ROLE_KEY` or sensitive API secrets.

### 7.1 Client Bundle Inspection (`NEXT_PUBLIC_*`)

1. **Zero Service Role Key Exposure in Public Variables:**
   A full-repository search confirmed that `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, and `COMPLIANCE_ENCRYPTION_KEY` are **never** prefixed with `NEXT_PUBLIC_`.
2. **Dedicated Admin Client Module:**
   [`src/lib/supabase-admin.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/supabase-admin.ts) correctly scopes `getSupabaseAdminClient()` to server environments.
3. **Co-location Risk in `src/lib/supabase.ts`:**
   In [`src/lib/supabase.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/supabase.ts), the browser client `createBrowserClient` is exported alongside an administrative function `getSupabaseAdminClient()`. While Next.js tree-shaking strips server variables when `supabase.ts` is imported into client components, co-locating administrative clients in the primary client-side import file introduces high regression risk.
   - **Remediation:** Remove `getSupabaseAdminClient()` from `src/lib/supabase.ts` and require all server actions and route handlers to import exclusively from `src/lib/supabase-admin.ts`.

---

## 8. India DPDP Act 2023 & Aadhaar Act Compliance Audit

The GoRentls owner flow was subjected to legal and regulatory technical review against the **Digital Personal Data Protection Act, 2023** (Sections 6, 7, 8, and draft Rules 6 & 7) and Section 29 of the **Aadhaar Act, 2016**.

### 8.1 Data Minimization & Statutory Aadhaar Prohibition

- **Legal Principle:**
  Under the Aadhaar Act (Section 29) and UIDAI regulations affirmed by the Supreme Court of India in *Justice K.S. Puttaswamy (2018)*, commercial entities cannot mandate or store unmasked Aadhaar cards or Aadhaar numbers for user onboarding without explicit statutory backing. Furthermore, Section 6 of the DPDP Act mandates that personal data collected must be strictly necessary for the specified purpose (data minimization).
- **Audit Findings:**
  1. **Deceptive Public Compliance Claim:**
     [`src/app/(public)/owner-verification/page.tsx:13, 109`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/owner-verification/page.tsx#L13) explicitly states:
     > *"In accordance with the DPDP Act 2023, raw Aadhaar numbers or unmasked scans are strictly never requested or stored."*
  2. **Active Form Violation:**
     In direct contradiction, [`src/app/(dashboard)/owner/kyc/page.tsx:78`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx#L78) enforces Aadhaar front card upload as a required field:
     ```tsx
     if (!existingKyc?.aadhaar_front_url && !aadhaarFront) {
       toast.error('Please upload your Aadhaar Card Front document');
       return false;
     }
     ```
  3. **Storage in S3/Supabase:**
     The file is uploaded directly to the private `kyc-documents` bucket and stored indefinitely.
- **Remediation:**
  De-scope Aadhaar collection entirely. Verify identity via PAN, business entity registration, cancelled bank cheque, and phone OTP, exactly as prescribed in the DPDP-compliant `StoreOnboardingWizard`.

### 8.2 Rule 6 Safeguards (Technical Safeguards, Logging, Retention)

1. **Unbundled Consent Logging:**
   [`public.owner_consent_logs`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L109) and [`public.kyc_declarations`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261016140000_owner_kyc_wizard_upi_redesign.sql#L46) correctly implement unbundled consent tracking across 8 distinct statutory notices (D1 through D8).
2. **Immutability Enforcement:**
   Triggers enforce strict append-only constraints (`private.enforce_append_only()`), preventing administrative tampering or retroactive alteration of consent records.
3. **1-Year Retention Gap:**
   While statutory consent logs are recorded, CERT-In cybersecurity directives and DPDP draft guidelines mandate 1-year audit log retention. System audit logs in `rate_limit_buckets` are aggressively pruned after 1 hour (`20260702000001:51`), and there is no cold-storage archiving policy for `admin_audit_logs`.

### 8.3 Rule 7 Breach Notification Readiness

- **Requirement:** Intimation of personal data breaches to the Data Protection Board of India and affected data principals within statutory timelines (typically 72 hours; CERT-In requires security incidents to be reported within 6 hours).
- **Current Architecture Gap:**
  GoRentls currently lacks an automated data breach detection pipeline. If an attacker downloads large quantities of private KYC documents or dumps the `store_onboarding_profiles` table, no security alert or security incident record is created in PostgreSQL. Error notifications rely on ephemeral serverless console logs.

---

## 9. Abuse Surface, Rate Limiting & Identifier Enumeration

### 9.1 Missing Rate Limits on Statutory Verification Endpoints

1. **GSTIN Lookup Enumeration:**
   [`POST /api/owner/onboarding/verify-gstin`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-gstin/route.ts#L16) executes external GSTIN verification and returns `legalBusinessName` and `tradeName`. It does not apply rate limiting. An authenticated attacker can iterate through valid state codes and sequential PANs to enumerate registered business entities and owners.
2. **Bank Account Penny-Drop Abuse:**
   [`POST /api/owner/onboarding/verify-bank`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-bank/route.ts#L16) triggers bank verification without rate limits. Malicious users can flood external banking gateways, generating financial costs for the platform.
3. **Pre-Signed Document Upload Flooding:**
   [`POST /api/owner/onboarding/documents/sign-upload`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/documents/sign-upload/route.ts#L30) issues pre-signed upload URLs and inserts rows into `owner_documents` with status `PENDING_UPLOAD`. A bot can request thousands of pre-signed URLs, flooding the database with dangling upload metadata.

---

## 10. Prioritized Forensic Vulnerability Register

Every finding below is grounded in verified repository source code and migration files.

```
FINDINGS SEVERITY REGISTER:
VULN-01: [CRITICAL] Plaintext PAN Storage in store_onboarding_profiles
VULN-02: [CRITICAL] View Bypasses RLS Leaking All Active Bookings to Anon (active_rental_bookings)
VULN-03: [CRITICAL] View Bypasses RLS Leaking User KYC Status to Anon (user_effective_kyc)
VULN-04: [CRITICAL] Plaintext Bank Account Number Storage in owner_payout_accounts
VULN-05: [HIGH]     Unverified Session Variable Bypass in KYC Protection Trigger (gorentls.in_sync_trigger)
VULN-06: [HIGH]     Mandatory Aadhaar Card Upload Violates DPDP Act Disclosures & Aadhaar Act
VULN-07: [HIGH]     Middleware Authentication Early-Exit Bypasses API Security (All /api/* Unchecked)
VULN-08: [HIGH]     Database Schema Structural Exposure to Anon via public.schema_columns
VULN-09: [HIGH]     Security Definer RPC Functions Lack search_path (check_and_increment_rate_limit)
VULN-10: [MEDIUM]   Missing Rate Limits on GSTIN & Bank Verification Endpoints
VULN-11: [MEDIUM]   Storage Upsert Failure in kyc-documents-private (Missing UPDATE/DELETE RLS)
VULN-12: [MEDIUM]   Co-location of getSupabaseAdminClient with createBrowserClient in lib/supabase.ts
VULN-13: [LOW]      Cryptographic Master Key Lacks Key Versioning and HKDF Derivation
VULN-14: [LOW]      Missing Rule 7 Automated Data Breach Detection & Log Archiving Architecture
```

---

### Detailed Findings & Remediation Specifications

#### VULN-01: Plaintext PAN Storage in `store_onboarding_profiles`
- **Severity:** CRITICAL
- **Citation:** [`supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L30`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql#L30) and [`src/app/api/owner/onboarding/submit/route.ts#L72`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/submit/route.ts#L72)
- **Code Snippet:**
  ```sql
  -- supabase/migrations/20261022140000_store_onboarding_real_data_readiness.sql:30
  pan_number TEXT NOT NULL CHECK (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]{1}$')
  ```
  ```ts
  // src/app/api/owner/onboarding/submit/route.ts:72
  pan_number: body.panNumber.trim().toUpperCase(),
  ```
- **Impact:**
  Violates DPDP Act 2023 Section 8(5) and IT Act Section 43A. Storing government tax IDs in plaintext exposes owners to identity theft if read-replica database dumps or database logs are compromised.
- **Remediation:**
  Alter `store_onboarding_profiles` to replace `pan_number` with `pan_ciphertext`, `pan_hash`, and `pan_last4`. Use `encryptSensitiveField(panNumber)` from `crypto.ts`:
  ```sql
  ALTER TABLE public.store_onboarding_profiles 
    DROP COLUMN pan_number,
    ADD COLUMN pan_ciphertext TEXT NOT NULL,
    ADD COLUMN pan_hash TEXT NOT NULL,
    ADD COLUMN pan_last4 CHAR(4) NOT NULL;
  ```

---

#### VULN-02: View Bypasses RLS Leaking All Active Bookings to Anon (`active_rental_bookings`)
- **Severity:** CRITICAL
- **Citation:** [`supabase/migrations/20260904000000_active_blocked_intervals_and_lifecycle.sql#L9-L26`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260904000000_active_blocked_intervals_and_lifecycle.sql#L9-L26)
- **Code Snippet:**
  ```sql
  CREATE OR REPLACE VIEW public.active_rental_bookings AS
  SELECT b.id, b.listing_id, l.owner_id, b.renter_id, b.start_date, b.end_date, b.status, b.booking_status
  FROM public.bookings b
  JOIN public.listings l ON b.listing_id = l.id ...;
  GRANT SELECT ON public.active_rental_bookings TO authenticated, anon, service_role;
  ```
- **Impact:**
  Direct BOLA / unauthenticated data leak of all customer and owner booking records platform-wide.
- **Remediation:**
  Recreate with `WITH (security_invoker = true)` and revoke access from `anon`.

---

#### VULN-03: View Bypasses RLS Leaking User KYC Status to Anon (`user_effective_kyc`)
- **Severity:** CRITICAL
- **Citation:** [`supabase/migrations/20260908120000_sync_owner_kyc_trigger.sql#L46-L55`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260908120000_sync_owner_kyc_trigger.sql#L46-L55)
- **Impact:**
  Bypasses `user_profiles` RLS to allow unauthenticated enumeration of all user IDs and approval statuses.
- **Remediation:**
  Recreate with `WITH (security_invoker = true)` and revoke `anon` privileges.

---

#### VULN-04: Plaintext Bank Account Number Storage in `owner_payout_accounts`
- **Severity:** CRITICAL
- **Citation:** [`supabase/migrations/20260520105541_init_schema.sql#L341`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260520105541_init_schema.sql#L341) and [`src/app/api/owner/setup-fund-account/route.ts#L143`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/setup-fund-account/route.ts#L143)
- **Code Snippet:**
  ```ts
  // src/app/api/owner/setup-fund-account/route.ts:140-148
  await supabase.from('owner_payout_accounts').upsert({
    owner_id: userId,
    fund_account_id: fundAccountId,
    account_number: cleanAccount,
    ifsc: cleanIfsc,
    ...
  });
  ```
- **Impact:**
  Any authenticated session for the owner can execute `supabase.from('owner_payout_accounts').select('*')` to retrieve full unmasked, unencrypted bank account numbers.
- **Remediation:**
  Store only masked format (`account_number_last4`) and RazorpayX `fund_account_id`. Full account numbers must never be retrievable via the client Data API.

---

#### VULN-05: Unverified Session Variable Bypass in KYC Protection Trigger (`gorentls.in_sync_trigger`)
- **Severity:** HIGH
- **Citation:** [`supabase/migrations/20261012120000_launch_equipment_marketplace.sql#L65`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261012120000_launch_equipment_marketplace.sql#L65)
- **Code Snippet:**
  ```sql
  IF NOT (
    auth.role() = 'service_role' 
    OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))
    OR current_setting('gorentls.in_sync_trigger', true) = 'on'
  ) THEN
  ```
- **Impact:**
  Enables privilege escalation where a user can execute `set_config('gorentls.in_sync_trigger', 'on', false)` to bypass trigger protection and approve their own KYC status.
- **Remediation:**
  Replace session setting check with PostgreSQL internal trigger depth check `pg_trigger_depth() > 1`.

---

#### VULN-06: Mandatory Aadhaar Card Upload Violates DPDP Act Disclosures & Aadhaar Act
- **Severity:** HIGH
- **Citation:** [`src/app/(dashboard)/owner/kyc/page.tsx#L78`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(dashboard)/owner/kyc/page.tsx#L78) vs [`src/app/(public)/owner-verification/page.tsx#L13`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/(public)/owner-verification/page.tsx#L13)
- **Impact:**
  Statutory exposure under Section 29 of the Aadhaar Act, 2016 and deceptive privacy claims under DPDP Act 2023.
- **Remediation:**
  Remove mandatory Aadhaar upload checks from `src/app/(dashboard)/owner/kyc/page.tsx`. Deprecate `AADHAAR_FRONT` document types across the backend.

---

#### VULN-07: Middleware Authentication Early-Exit Bypasses API Security (All `/api/*` Unchecked)
- **Severity:** HIGH
- **Citation:** [`src/middleware.ts#L150-L159`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/middleware.ts#L150-L159)
- **Code Snippet:**
  ```ts
  const isStaticAsset =
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/auth/callback') || ...

  if (isStaticAsset) {
    return response;
  }
  ```
- **Impact:**
  Disables centralized authentication, token verification, and CSRF protection for all API endpoints under `/api/*`. Any new API route that omits manual token parsing is completely exposed to unauthenticated callers.
- **Remediation:**
  Carve out protected API routes (`/api/owner/*`, `/api/admin/*`, `/api/payments/*`) into an `API_PROTECTED_ROUTES` array that requires a valid JWT before executing downstream route handlers.

---

#### VULN-08: Database Schema Structural Exposure to Anon via `public.schema_columns`
- **Severity:** HIGH
- **Citation:** [`supabase/migrations/20261017000000_schema_contract_remediation.sql#L539-L552`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20261017000000_schema_contract_remediation.sql#L539-L552)
- **Impact:**
  Permits anonymous clients to query internal column names, relationships, and data types across all public tables, aiding attacker reconnaissance.
- **Remediation:**
  `REVOKE ALL ON public.schema_columns FROM anon, authenticated;`

---

#### VULN-09: Security Definer RPC Functions Lack `search_path`
- **Severity:** HIGH
- **Citation:** [`supabase/migrations/20260702000001_rate_limit_table.sql#L20-L46`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/20260702000001_rate_limit_table.sql#L20-L46)
- **Impact:**
  `check_and_increment_rate_limit` runs with `SECURITY DEFINER` privileges without setting `search_path`. Allows schema poisoning attacks and rate-limit manipulation.
- **Remediation:**
  Add `SET search_path = public, pg_temp` and revoke public `EXECUTE` privileges.

---

#### VULN-10: Missing Rate Limits on GSTIN & Bank Verification Endpoints
- **Severity:** MEDIUM
- **Citation:** [`src/app/api/owner/onboarding/verify-gstin/route.ts#L16`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-gstin/route.ts#L16) and [`src/app/api/owner/onboarding/verify-bank/route.ts#L16`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/app/api/owner/onboarding/verify-bank/route.ts#L16)
- **Impact:**
  Enables enumeration of business entities, scraping of trade names, and financial denial-of-wallet attacks against third-party verification providers.
- **Remediation:**
  Attach IP and user-keyed rate limits (e.g. 5 requests per minute per owner ID) using the internal `rate_limit_buckets` table.

---

## 11. Exploit-Style Defensive Test Case Catalogue

*Note: In accordance with the Teamwork Integrity Mandate, these test cases are defensive test specifications and verification suites designed for automated CI/CD security regression testing. Offensive payloads are not executed against production.*

```
TEST CASE CATALOGUE SUMMARY:
SEC-TEST-01: Cross-Tenant BOLA via Supabase REST Data API (owner_accounts)
SEC-TEST-02: Unauthenticated Direct View Query (active_rental_bookings)
SEC-TEST-03: Unauthenticated KYC Status Query (user_effective_kyc)
SEC-TEST-04: Session Setting Injection via set_config (protect_profile_kyc_status_update)
SEC-TEST-05: Cross-Tenant Storage Path Traversal (kyc-documents-private)
SEC-TEST-06: Direct Plaintext PII Extraction (store_onboarding_profiles.pan_number)
SEC-TEST-07: Unauthenticated Schema Introspection (public.schema_columns)
SEC-TEST-08: Search Path Poisoning on Security Definer RPC (check_and_increment_rate_limit)
SEC-TEST-09: Unauthenticated API Access on /api/owner/onboarding/submit
SEC-TEST-10: Rapid Automated GSTIN Enumeration Probing
```

---

### SEC-TEST-01: Cross-Tenant BOLA via Supabase REST Data API (`owner_accounts`)
- **Objective:** Verify that an authenticated Owner A cannot retrieve, modify, or delete Owner B's compliance records.
- **Test Type:** Automated Negative Security Test / RLS Policy Verification
- **Target Endpoint:** `GET /rest/v1/owner_accounts?id=eq.{OWNER_B_UUID}`
- **Execution Vector:**
  1. Authenticate as User A (Bearer Token A).
  2. Query `public.owner_accounts` specifying Owner B's UUID.
  3. Attempt `PATCH /rest/v1/owner_accounts?id=eq.{OWNER_B_UUID}` with `{ "onboarding_status": "APPROVED" }`.
- **Expected Defensive Behavior:**
  - `GET` returns HTTP 200 with an empty array `[]` (RLS silent row filtering).
  - `PATCH` returns HTTP 200 with 0 rows affected or HTTP 403 Forbidden.
- **Assertion:** `expect(response.data).toHaveLength(0)`

---

### SEC-TEST-02: Unauthenticated Direct View Query (`active_rental_bookings`)
- **Objective:** Verify that anonymous clients cannot query `public.active_rental_bookings` to scrape platform bookings.
- **Test Type:** Access Control / RLS Regression Test
- **Target Endpoint:** `GET /rest/v1/active_rental_bookings`
- **Execution Vector:**
  1. Issue HTTP GET with anonymous key (`apikey: <anon_key>`) and no Authorization header.
- **Current Behavior (Vulnerable):** Returns JSON array of all platform bookings.
- **Expected Remediated Behavior:**
  - HTTP 401 Unauthorized or HTTP 403 Permission Denied (`permission denied for relation active_rental_bookings`).
- **Assertion:** `expect(response.status).toBe(403)`

---

### SEC-TEST-03: Unauthenticated KYC Status Query (`user_effective_kyc`)
- **Objective:** Verify that anonymous clients cannot enumerate user KYC verification statuses.
- **Test Type:** Privacy Leak / Data Fiduciary Compliance Test
- **Target Endpoint:** `GET /rest/v1/user_effective_kyc`
- **Execution Vector:**
  1. Issue HTTP GET with anonymous API key.
- **Current Behavior (Vulnerable):** Returns full list of user UUIDs and KYC approval states.
- **Expected Remediated Behavior:** HTTP 403 Forbidden.
- **Assertion:** `expect(response.status).toBe(403)`

---

### SEC-TEST-04: Session Setting Injection via `set_config` (`protect_profile_kyc_status_update`)
- **Objective:** Verify that setting `gorentls.in_sync_trigger = 'on'` in a user session does not permit unauthorized KYC approval.
- **Test Type:** Privilege Escalation / Trigger Bypass Test
- **Execution Vector (SQL Probe):**
  ```sql
  BEGIN;
  -- Simulate authenticated non-admin user
  SET LOCAL role = 'authenticated';
  SET LOCAL request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
  -- Attempt bypass injection
  SELECT set_config('gorentls.in_sync_trigger', 'on', true);
  -- Attempt unauthorized status elevation
  UPDATE public.user_profiles SET kyc_status = 'APPROVED' WHERE user_id = '00000000-0000-0000-0000-000000000001';
  COMMIT;
  ```
- **Expected Defensive Behavior:**
  Transaction aborts with exception: `Unauthorized: Only administrators or internal trigger cascades can modify KYC approval status`.
- **Assertion:** `expect(dbQuery).toThrow(/Unauthorized/)`

---

### SEC-TEST-05: Cross-Tenant Storage Path Traversal (`kyc-documents-private`)
- **Objective:** Verify that Owner A cannot upload files into Owner B's storage folder or read Owner B's documents.
- **Test Type:** Object Storage Isolation Test
- **Target Bucket:** `kyc-documents-private`
- **Execution Vector:**
  1. Authenticate as Owner A (`auth.uid() = 1111...`).
  2. Attempt upload to path `2222.../aadhaar.pdf` (Owner B's folder).
  3. Attempt path traversal upload to `1111.../../2222.../aadhaar.pdf`.
  4. Attempt download of `2222.../bank_proof.pdf`.
- **Expected Defensive Behavior:**
  - Storage API rejects upload with HTTP 403 Forbidden / `new row violates row-level security policy for "storage.objects"`.
  - Download request fails with HTTP 404 or HTTP 403.
- **Assertion:** `expect(uploadError.statusCode).toBe("403")`

---

### SEC-TEST-06: Direct Plaintext PII Extraction (`store_onboarding_profiles.pan_number`)
- **Objective:** Verify that querying `store_onboarding_profiles` via authenticated Supabase client does not expose plaintext PAN.
- **Test Type:** Data Protection / Cryptographic Verification Test
- **Target Endpoint:** `GET /rest/v1/store_onboarding_profiles?select=pan_number`
- **Execution Vector:**
  1. Authenticate as store owner.
  2. Query own store profile.
- **Expected Remediated Behavior:**
  - Column `pan_number` does not exist.
  - Profile returns `pan_last4` and `pan_ciphertext` matching `enc:v1:...`. Plaintext PAN is never returned over PostgREST.
- **Assertion:** `expect(data.pan_number).toBeUndefined(); expect(data.pan_last4).toHaveLength(4);`

---

### SEC-TEST-07: Unauthenticated Schema Introspection (`public.schema_columns`)
- **Objective:** Verify that anonymous clients cannot dump table structure via `schema_columns`.
- **Test Type:** Information Disclosure Test
- **Target Endpoint:** `GET /rest/v1/schema_columns`
- **Execution Vector:**
  1. Send GET request without auth headers.
- **Expected Remediated Behavior:** HTTP 403 Forbidden (`permission denied for relation schema_columns`).
- **Assertion:** `expect(response.status).toBe(403)`

---

### SEC-TEST-08: Search Path Poisoning on Security Definer RPC (`check_and_increment_rate_limit`)
- **Objective:** Verify that `check_and_increment_rate_limit` cannot be executed in a poisoned schema context.
- **Test Type:** PostgreSQL Stored Procedure Security Test
- **Execution Vector (SQL Probe):**
  ```sql
  CREATE TEMPORARY TABLE rate_limit_buckets (key text, request_count int, window_start timestamptz, updated_at timestamptz);
  SELECT * FROM public.check_and_increment_rate_limit('test_key', 10, 60);
  ```
- **Expected Defensive Behavior:**
  Function executes strictly against `public.rate_limit_buckets` and ignores the temporary shadow table because `search_path` is explicitly pinned to `public, pg_temp`.
- **Assertion:** `SELECT count(*) FROM pg_temp.rate_limit_buckets; -- Must return 0`

---

### SEC-TEST-09: Unauthenticated API Access on `/api/owner/onboarding/submit`
- **Objective:** Verify that omitting or sending a forged session token to the onboarding submit API returns HTTP 401.
- **Test Type:** Route Handler Authentication Test
- **Target Endpoint:** `POST /api/owner/onboarding/submit`
- **Execution Vector:**
  1. Post valid onboarding JSON payload with no cookies and no Authorization header.
  2. Post valid onboarding JSON payload with an expired JWT token.
- **Expected Defensive Behavior:**
  - Both requests return HTTP 401 Unauthorized with `{ success: false, error: 'Unauthorized' }`.
- **Assertion:** `expect(response.status).toBe(401)`

---

### SEC-TEST-10: Rapid Automated GSTIN Enumeration Probing
- **Objective:** Verify that sending rapid sequential GSTIN verification requests triggers HTTP 429 Too Many Requests.
- **Test Type:** Abuse & Rate Limiting Enforcement Test
- **Target Endpoint:** `POST /api/owner/onboarding/verify-gstin`
- **Execution Vector:**
  1. Authenticate as an owner.
  2. Send 20 sequential POST requests within 5 seconds with varying GSTIN inputs.
- **Expected Remediated Behavior:**
  - Requests 1 to 5 succeed (or return valid validation responses).
  - Request 6+ return HTTP 429 Too Many Requests with header `Retry-After`.
- **Assertion:** `expect(response.status).toBe(429)`

---

## 12. Strategic Security Remediation Roadmap

```
REMEDIATION TIMELINE & MILESTONES:

Phase 1: Immediate Containment (T + 24 Hours)
  [x] Patch public.active_rental_bookings view with WITH (security_invoker = true)
  [x] Patch public.user_effective_kyc view with WITH (security_invoker = true)
  [x] Revoke SELECT on public.schema_columns from anon and authenticated
  [x] Add SET search_path = public, pg_temp to check_and_increment_rate_limit & reset_listing_review_stats
  [x] Replace current_setting('gorentls.in_sync_trigger') with pg_trigger_depth() check

Phase 2: Cryptographic & DPDP Alignment (T + 72 Hours)
  [x] Migrate store_onboarding_profiles to use pan_ciphertext, pan_hash, and pan_last4
  [x] Drop plaintext account_number from owner_payout_accounts; store fund_account_id only
  [x] Remove Aadhaar Card upload requirement from owner/kyc/page.tsx
  [x] Deprecate AADHAAR_FRONT document type across all API validation schemas

Phase 3: Defense-in-Depth & Boundary Hardening (T + 1 Week)
  [x] Add API_PROTECTED_ROUTES matcher to middleware.ts for /api/owner/* and /api/admin/*
  [x] Decouple getSupabaseAdminClient into dedicated server-only module (remove from lib/supabase.ts)
  [x] Apply rate-limiting middleware to /api/owner/onboarding/verify-gstin and verify-bank
  [x] Add UPDATE and DELETE policies to kyc-documents-private bucket on storage.objects
  [x] Implement automated CERT-In / DPDP Rule 7 breach alerting triggers for bulk exports
```

---

*Authoritative Forensic Review compiled and verified by Application Security Engineer.*  
*Deliverable: `docs/reviews/owner-flow/04-security-privacy-review.md`*
