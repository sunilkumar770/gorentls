# 00 — Owner Flow Technical Inventory

**Project:** GoRentls (Peer-to-Peer & Store Equipment/Vehicle Rental Marketplace)  
**Review Type:** Staff-Level Architecture, Security, Database, Compliance, and Product Review  
**Timestamp:** October 2026  
**Auditor Mode:** Read-Only, Evidence-Grounded  

---

## 1. Repository Structure Overview

The repository consists of a monorepo-style setup centered around a Next.js App Router frontend application with Supabase (PostgreSQL + Auth + Storage) backend and Razorpay payment integration:

```
gorentls/
├── .agents/                        # Specialized agent definitions & skills
├── .avo/                           # Agentic Variation Operators memory & telemetry (.agent_memory.json)
├── .github/                        # CI/CD workflows (GitHub Actions)
├── docs/
│   └── reviews/                    # Comprehensive audit & review reports
│       └── owner-flow/             # Owner flow deliverables (00 - 09)
├── gorentals-frontend/             # Primary Next.js web application
│   ├── src/
│   │   ├── app/                    # Next.js App Router (Pages, Layouts, Route Handlers)
│   │   ├── components/             # Reusable UI components & dialogs
│   │   ├── config/                 # Payments and runtime configurations
│   │   ├── constants/              # System constants (BookingStatus, Categories, KYC)
│   │   ├── context/                # Client contexts (AuthContext)
│   │   ├── hooks/                  # Client hooks (useAuth, useBookings, useUserRole)
│   │   ├── lib/                    # Core utilities, compliance classifier, crypto, env validation
│   │   ├── services/               # Data access services (listings, admin, compliance, invoicing)
│   │   ├── types/                  # TypeScript interface definitions
│   │   └── utils/                  # Utility functions (JWT, dateIST, rateLimiter)
│   ├── public/                     # Static assets (images, icons)
│   ├── __tests__/                  # Vitest unit & integration test suites
│   ├── tests/                      # Playwright E2E and Node.js regression suites
│   ├── package.json                # Frontend dependencies & npm scripts
│   └── tsconfig.json               # TypeScript compiler configuration
├── supabase/                       # Supabase configuration, migrations, edge functions
│   ├── migrations/                 # 99 SQL migration files in chronological order
│   ├── functions/                  # Deno Edge Functions (e.g. verify-turnstile)
│   └── config.toml                 # Local Supabase CLI configuration
├── scripts/                        # Maintenance, schema validation & benchmark scripts
└── scratch/                        # Diagnostic and analytical scripts
```

---

## 2. Frameworks & Versions

Extracted directly from [`gorentals-frontend/package.json`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/package.json#L1-L71):

| Package / Framework | Version | Purpose |
| :--- | :--- | :--- |
| **Next.js** | `^16.2.11` | React Full-Stack Framework (App Router, Server Actions, SSR) |
| **React** | `19.2.4` | Core UI Library (React Server Components, useTransition) |
| **React DOM** | `19.2.4` | Core DOM Renderer |
| **@supabase/supabase-js** | `^2.105.3` | Supabase Client SDK (PostgREST, Auth, Realtime, Storage) |
| **@supabase/ssr** | `^0.10.3` | Supabase SSR Cookie Handling for Next.js App Router |
| **Razorpay** | `^2.9.6` | Payment Gateway & Route Linked-Account Payout SDK |
| **@sentry/nextjs** | `^10.60.0` | Application Error Tracking & Observability |
| **@tanstack/react-query** | `^5.96.1` | Client-Side State Management & Query Caching |
| **Zod** | `^4.6.5` | Schema Validation Library (API payloads, compliance inputs) |
| **Jose** | `^6.2.3` | Cryptographic JWT Verification (Edge-compatible) |
| **Framer Motion** | `^12.38.0` | Motion and Layout Animations |
| **Tailwind CSS** | `^4.2.2` | Utility-First CSS Framework (Tailwind v4) |
| **@react-pdf/renderer** | `^4.9.0` | Server-Side PDF Rendering (Invoices) |
| **Lucide React** | `^1.7.0` | System UI Iconography |
| **Recharts** | `^3.8.1` | Analytics and Metric Visualizations |
| **Vitest** | `^3.2.7` | Unit and Integration Test Runner |
| **@playwright/test** | `^1.60.0` | End-to-End Browser Automation Suite |
| **TypeScript** | `^5` | Static Type Checker |

---

## 3. Environment Variables (Names Only)

As required by security guidelines, zero values, tokens, or credentials are reproduced below. Variables extracted from `.env.production.example`, `gorentals-frontend/.env.example`, and [`validateEnv.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/validateEnv.ts#L30-L80):

### Client-Exposed (Public) Variables
- `NEXT_PUBLIC_API_URL`
- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_RAZORPAY_KEY_ID`
- `NEXT_PUBLIC_MAPBOX_TOKEN`
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
- `NEXT_PUBLIC_FEATURE_OWNER_COMPLIANCE_ONBOARDING`
- `NEXT_PUBLIC_FEATURE_PLATFORM_COLLECTION`
- `NEXT_PUBLIC_FEATURE_UNREGISTERED_PLATFORM_COLLECTION`

### Server-Only / Backend Secrets
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_JWT_SECRET`
- `JWT_SECRET`
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `RAZORPAY_WEBHOOK_SECRET_PRIMARY`
- `RAZORPAY_WEBHOOK_SECRET_SECONDARY`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `TURNSTILE_SECRET_KEY`
- `CRON_SECRET`
- `DB_URL`
- `DB_USERNAME`
- `DB_PASSWORD`
- `SERVER_PORT`
- `ENVIRONMENT_NAME`
- `ENVIRONMENT_MODE`
- `SKIP_ENV_VALIDATION`

### Feature Flag Environment Overrides
- `OWNER_COMPLIANCE_ONBOARDING` / `FEATURE_OWNER_COMPLIANCE_ONBOARDING`
- `PLATFORM_COLLECTION` / `FEATURE_PLATFORM_COLLECTION`
- `UNREGISTERED_PLATFORM_COLLECTION` / `FEATURE_UNREGISTERED_PLATFORM_COLLECTION`

---

## 4. Feature Flags & Defaults

The repository maintains **two distinct systems** of feature flags:

### A. Environment-Based Feature Flags ([`src/lib/compliance/featureFlags.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/lib/compliance/featureFlags.ts#L28-L54))

| Flag Name | Default | Fallback Sources Checked | Purpose |
| :--- | :---: | :--- | :--- |
| `OWNER_COMPLIANCE_ONBOARDING` | **`false`** | `OWNER_COMPLIANCE_ONBOARDING`, `FEATURE_OWNER_COMPLIANCE_ONBOARDING`, `NEXT_PUBLIC_FEATURE_OWNER_COMPLIANCE_ONBOARDING` | Master switch for Phase 1 compliance onboarding & listing activation gates. If `false`, `evaluateListingActivationGate()` returns `{ allowed: true }`. |
| `PLATFORM_COLLECTION` | **`false`** | `PLATFORM_COLLECTION`, `FEATURE_PLATFORM_COLLECTION`, `NEXT_PUBLIC_FEATURE_PLATFORM_COLLECTION` | Enforces platform tax collection model for registered stores. |
| `UNREGISTERED_PLATFORM_COLLECTION` | **`false`** | `UNREGISTERED_PLATFORM_COLLECTION`, `FEATURE_UNREGISTERED_PLATFORM_COLLECTION`, `NEXT_PUBLIC_FEATURE_UNREGISTERED_PLATFORM_COLLECTION` | Enforces platform tax collection model for unregistered micro-stores. |

### B. Database-Backed Feature Flags & Compliance Gates ([`src/services/compliance.ts`](file:///c:/Users/sunil/Downloads/gorentls/gorentals-frontend/src/services/compliance.ts#L36-L100))

Queried from tables `compliance_gates` (key: `GLOBAL_CONFIG`) and `feature_flags` (key: `GLOBAL_FLAGS`):

| Flag / Gate | DB Default / Fallback | Purpose |
| :--- | :---: | :--- |
| `payments_enabled` | `false` | Master kill switch for booking payments |
| `sandbox_enabled` | `true` | Allows sandbox mock transactions |
| `settlements_enabled` | `false` | Enables fund distribution to owner accounts |
| `deposits_enabled` | `false` | Enables escrow of security deposits |
| `kyc_enabled` | `false` | Global KYC gate enforcement |
| `enable_escrow` | `false` | Escrow state machine lock |
| `enable_payouts` | `false` | Automated bank payout engine |
| `company_registered` | `false` | Corporate entity statutory verification |
| `marketplace_settlement_provider_approved` | `false` | Razorpay Route merchant approval |
| `kyc_provider_connected` | `false` | External automated KYC API readiness |
| `legal_tripartite_agreement_signed` | `false` | Legal contract between owner, renter, platform |
| `gst_tds_pipeline_ready` | `false` | Section 194-O TDS withholding pipeline |
| `insurance_or_liability_policy_ready` | `false` | Commercial damage coverage policy |

---

## 5. Ordered Migration List (99 Migrations)

All migrations located in [`supabase/migrations/`](file:///c:/Users/sunil/Downloads/gorentls/supabase/migrations/):

1. `20260520105541_init_schema.sql`
2. `20260520112455_rls_and_subscriptions.sql`
3. `20260520115033_google_oauth_user_handler.sql`
4. `20260520180127_prevent_overlapping_bookings.sql`
5. `20260520180600_tighten_rls_pii.sql`
6. `20260520180605_atomic_payment_confirmation.sql`
7. `20260520181345_add_composite_indexes.sql`
8. `20260520182222_seed_listings.sql`
9. `20260524074200_allow_public_upload_listing_images.sql`
10. `20260524075800_admin_rls_policies.sql`
11. `20260524075801_admin_dashboard_stats_fn.sql`
12. `20260524075802_admin_audit_indexes.sql`
13. `20260524185000_owner_store_kyc.sql`
14. `20260524192000_owner_kyc_user_unique.sql`
15. `20260526113200_fix_blocked_dates_rls_allow_renters.sql`
16. `20260528090800_enable_realtime_replication.sql`
17. `20260528093600_sync_conversation_timestamp.sql`
18. `20260531090000_fix_admin_auth_checks.sql`
19. `20260531100000_secure_pii_rls.sql`
20. `20260531110000_automated_team_onboarding.sql`
21. `20260531120000_fix_kyc_storage_policy.sql`
22. `20260603110000_payment_operations_shell.sql`
23. `20260603120000_add_reviews_and_trust_scores.sql`
24. `20260603120001_trust_engine.sql`
25. `20260608120000_realtime_and_rls_fixes.sql`
26. `20260619181400_security_hardening_phase1.sql`
27. `20260620180500_marketplace_foundation.sql`
28. `20260621120000_sync_booking_status.sql`
29. `20260621120500_confirm_payment_split.sql`
30. `20260621121000_listing_image_security.sql`
31. `20260621121500_listings_soft_delete.sql`
32. `20260622000000_nightly_ledger_audit_cron.sql`
33. `20260622000001_p0_safeguards_remediation.sql`
34. `20260623000000_database_hardening_phase5.sql`
35. `20260623100000_financial_monitoring_and_audit.sql`
36. `20260623181500_fix_trust_score_trigger_security_definer.sql`
37. `20260625120000_liability_acceptances_rls.sql`
38. `20260627153000_serverless_booking_transactions.sql`
39. `20260628000001_financial_rls.sql`
40. `20260628000002_reconciliation_schema.sql`
41. `20260628000003_fix_pending_payment_status.sql`
42. `20260628000004_add_kyc_fields.sql`
43. `20260629000001_fix_ghost_bookings.sql`
44. `20260701000000_fix_owner_trust_cancellations.sql`
45. `20260702000001_rate_limit_table.sql`
46. `202607030001_csp_violations.sql`
47. `202607030002_rate_limit_cleanup_cron.sql`
48. `202607030003_reconciliation_alert_col.sql`
49. `202607030004_fund_account_fields.sql`
50. `202607030006_notification_triggers.sql`
51. `202607030007_booking_concurrency_locks.sql`
52. `202607030008_ledger_audit_rpc.sql`
53. `202607030009_payments_kill_switch.sql`
54. `202607030010_immutable_ledger_sealing.sql`
55. `202607030011_booking_invoice_fields.sql`
56. `202607030012_immutable_ledger_audit.sql`
57. `202607030013_compliance_tax_rates.sql`
58. `202607030014_postgis_spatial_search.sql`
59. `202607030015_booking_recovery_col.sql`
60. `202607030016_hyper_scale_indexing.sql`
61. `202607030017_fix_refund_calculation.sql`
62. `202607030018_fix_public_profiles_view.sql`
63. `20260719000000_listing_kyc_visibility_guard.sql`
64. `20260824120000_real_star_ratings_and_google_kyc.sql`
65. `20260824130000_two_phase_google_and_platform_ratings.sql`
66. `20260824140000_fix_listings_rating_mismatch_and_favorites.sql`
67. `20260824150000_listing_review_stats_view_and_cleanup.sql`
68. `20260827120000_add_map_url_to_listings.sql`
69. `20260827130000_structured_verified_address.sql`
70. `20260827140000_verified_address_postgis_and_triggers.sql`
71. `20260829180000_m1_security_and_database_remediation.sql`
72. `20260904000000_active_blocked_intervals_and_lifecycle.sql`
73. `20260907120000_custom_access_token_hook.sql`
74. `20260908120000_sync_owner_kyc_trigger.sql`
75. `20260908120001_backfill_desynced_kyc_status.sql`
76. `20260908170000_schema_drift_detection_view.sql`
77: `20260908180000_owner_inventory_lifecycle_and_delete_guard.sql`
78. `20260910100000_fix_transition_booking_status_signature_and_reload_cache.sql`
79. `20260910183000_add_car_rental_modes_and_harden.sql`
80. `20260918120000_sync_app_metadata_claims.sql`
81. `20260920170000_audit_security_fixes.sql`
82. `20260922120000_processed_events_and_invoice_jobs.sql`
83. `20260922120001_advisory_lock_scoped_booking.sql`
84. `20260928120000_allow_service_role_role_update.sql`
85. `20261007120000_phase1_owner_compliance_database.sql`
86. `20261007120001_phase1_backfill_existing_owners.sql`
87. `20261008120000_passkey_nullable.sql`
88. `20261008120001_segment_alignment_and_reconciliation.sql`
89. `20261012120000_launch_equipment_marketplace.sql`
90. `20261013140000_enable_realtime_replication_core_tables.sql`
91. `20261013143000_scrub_legacy_vehicle_listings.sql`
92. `20261016120000_drop_kyc_passkey_column.sql`
93. `20261016140000_owner_kyc_wizard_upi_redesign.sql`
94. `20261017000000_schema_contract_remediation.sql`
95. `20261020000000_database_hardening_and_perf_optimization.sql`
96. `20261021000000_vehicle_payments_engine_core.sql`
97. `20261022100000_owner_kyc_status_lifecycle_and_submitted_at.sql`
98. `20261022120000_fix_pg_net_extension_and_cron_guard.sql`
99. `20261022140000_store_onboarding_real_data_readiness.sql`

---

## 6. Route Catalog (Owner Flow & Related Surface)

### A. Layouts & Top-Level Shells
- `src/app/layout.tsx` (Global root shell with fail-safe `getSafeActiveComplianceMode`)
- `src/app/(dashboard)/layout.tsx` (Dashboard navigation shell with strict role checking)
- `src/app/owner/layout.tsx` (Owner section wrapper)

### B. UI Pages (Owner Experience)
- `src/app/(dashboard)/dashboard/page.tsx` (Canonical Owner Command Center with `KycStatusBanner`, `StoreActivationChecklist`, `NextBestActionCard`, and `OwnerDashboardContent`)
- `src/app/(dashboard)/dashboard/listings/page.tsx` (Owner Inventory Manager; re-exports `owner/listings/page`)
- `src/app/(dashboard)/owner/listings/page.tsx` (Owner Inventory Listing Manager with publish/archive/edit actions)
- `src/app/(dashboard)/owner/listings/[id]/edit/page.tsx` (Listing Editor)
- `src/app/(dashboard)/dashboard/bookings/page.tsx` (Owner Operations Console: Pending, Upcoming, Active, Returns, History)
- `src/app/(dashboard)/owner/bookings/page.tsx` (Redirect to canonical `/dashboard/bookings`)
- `src/app/(dashboard)/owner/payouts/page.tsx` (Owner Bank & Settlement view — **broken postgrest queries identified**)
- `src/app/(dashboard)/owner/kyc/page.tsx` (Legacy 3-Step Store KYC Wizard with Aadhaar upload)
- `src/app/(dashboard)/dashboard/kyc/page.tsx` (Wrapper re-exporting `(dashboard)/owner/kyc/page`)
- `src/app/(dashboard)/dashboard/kyc/gst/page.tsx` (Step 2 GST declaration page)
- `src/app/(dashboard)/dashboard/kyc/payout/page.tsx` (Step 3 UPI payout setup page)
- `src/app/(dashboard)/dashboard/kyc/review/page.tsx` (Step 4 Final statutory declaration & review)
- `src/app/(dashboard)/owner/compliance/page.tsx` (Phase 1 Compliance Onboarding Wizard shell)
- `src/app/(dashboard)/owner/verification/page.tsx` (Mounts `StoreOnboardingWizard`)
- `src/app/(public)/owner-verification/page.tsx` (Public information & document checklist page)
- `src/app/(protected)/create-listing/page.tsx` (Create Listing Wizard — restricted to Cameras & Events)
- `src/app/listings/published-success/page.tsx` (Listing publication confirmation screen)

### C. Route Handlers (API Endpoints)
- `src/app/api/owner/onboarding/draft/route.ts` (GET, POST, PATCH: Optimistic concurrency draft saving)
- `src/app/api/owner/onboarding/status/route.ts` (GET: Onboarding status and derived compliance tier)
- `src/app/api/owner/onboarding/submit/route.ts` (POST: Dual-branch onboarding submission handler)
- `src/app/api/owner/onboarding/verify-bank/route.ts` (POST: Server-side penny-drop/bank verification & encryption)
- `src/app/api/owner/onboarding/verify-gstin/route.ts` (POST: GSTIN syntax, state code, and mock registry verification)
- `src/app/api/owner/onboarding/documents/sign-upload/route.ts` (POST: Signed upload URL generator for `owner-compliance-documents`)
- `src/app/api/owner/kyc/draft/route.ts` (GET, POST: Legacy draft persistence to `kyc_drafts`)
- `src/app/api/owner/kyc/submit/route.ts` (POST: Legacy 3-step KYC submission to `owner_kyc_applications`, `owner_tax_profile`, `payout_methods`)
- `src/app/api/owner/kyc/turnover/route.ts` (POST: Turnover self-declaration handler)
- `src/app/api/owner/listings/route.ts` (GET, POST: Fetch inventory, create listing with category domain gate)
- `src/app/api/owner/listings/[id]/route.ts` (GET, PATCH, DELETE: Fetch, edit, soft-delete listing)
- `src/app/api/owner/listings/[id]/publish/route.ts` (PATCH: Evaluate listing activation gate & set `is_published=true`)
- `src/app/api/owner/listings/[id]/archive/route.ts` (PATCH: Archive listing)
- `src/app/api/owner/listings/[id]/restore/route.ts` (PATCH: Un-archive listing)
- `src/app/api/owner/metrics/route.ts` (GET: Asynchronous analytics and real-time dashboard figures)
- `src/app/api/owner/setup-fund-account/route.ts` (POST: RazorpayX contact and fund account creation — **plaintext account storage**)
- `src/app/api/invoices/[id]/pdf/route.ts` (GET: Dynamic vector PDF invoice generator)
- `src/app/api/jobs/generate-invoices/route.ts` (GET: Cron job for invoice generation queue — **failing due to schema mismatch**)
- `src/app/api/webhooks/razorpay/route.ts` (POST: Razorpay webhook with timing-safe HMAC verification & atomic RPC)
- `src/app/api/webhooks/razorpay-vehicle/route.ts` (POST: Vehicle payments engine transactional outbox webhook)

### D. Server Actions
- `src/app/actions/bookings.ts` (`acceptBookingAction`, `rejectBookingAction`, `handoverBookingAction`, `ownerReturnBookingAction`, `completeBookingAction`, `cancelBookingAction`)
- `src/app/actions/admin.ts` (`verifyUserKYCAction`, `rejectUserKYCAction`, `approveListingAction`, `rejectListingAction`, `getKYCDocumentSignedUrlAction`, `verifyOwnerPayoutAccountAction`)
- `src/app/actions/analytics.ts` (`getOwnerAnalytics`, `getCustomRangeAnalytics`)

---

## 7. Database Table Inventory (88 Tables)

Categorized by domain from migrations:

### Core Identity & User Access (7)
`users`, `user_profiles`, `user_settings`, `user_subscriptions`, `admin_users`, `verification_levels`, `role_change_log`

### Phase 1 Compliance & Governance (16)
`owner_accounts`, `owner_addresses`, `owner_onboarding_drafts`, `owner_tax_profiles` (plural), `owner_gst_registrations`, `owner_supply_states`, `owner_turnover_declarations`, `owner_bank_accounts`, `owner_consents`, `owner_collection_arrangements`, `owner_kyc_cases`, `owner_documents`, `owner_verification_results`, `owner_compliance_decisions`, `owner_verification_events`, `owner_submission_idempotency`

### Alternative / Store KYC & Onboarding (8)
`store_onboarding_profiles`, `owner_consent_logs`, `owner_kyc_applications`, `business_owners`, `kyc_declarations`, `kyc_drafts`, `owner_tax_profile` (singular), `kyc_verifications`

### Listings & Equipment Inventory (4)
`listings`, `blocked_dates`, `favorites`, `reviews`

### Bookings & Operational Lifecycle (9)
`bookings`, `vehicle_bookings`, `booking_intents`, `booking_events`, `booking_audit_log`, `handover_logs`, `damage_reports`, `cancellation_logs`, `liability_acceptances`

### Financial, Ledger & Settlement (21)
`payments`, `payouts`, `payout_methods`, `owner_payout_accounts`, `financial_ledger`, `ledger_accounts`, `ledger_journals`, `ledger_postings`, `ledger_transactions`, `ledger_audit_log`, `ledger_audit_alerts`, `store_fy_tax_accumulators`, `tax_rule_configs`, `advance_rules`, `settlement_requests`, `refund_requests`, `refund_outbox`, `gateway_approvals`, `reconciliation_runs`, `reconciliation_results`, `payment_reconciliation_issues`

### Messaging, Notifications & Support (5)
`conversations`, `messages`, `notifications`, `disputes`, `dispute_records`

### Observability, Audit, Jobs & Security (18)
`admin_audit_logs`, `audit_events`, `financial_incident_logs`, `trust_scores`, `trust_audit_logs`, `compliance_gates`, `feature_flags`, `system_config`, `webhook_events`, `processed_events`, `transactional_outbox`, `invoice_generation_jobs`, `rate_limit_buckets`, `csp_violations`, `cron_execution_logs`, `private`, `private_backup`
