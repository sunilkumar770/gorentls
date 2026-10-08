-- ==============================================================================
-- Rollback: Phase 1 Owner Compliance & Onboarding Database Architecture
-- Version: 20261007120000
-- Description: Completely reverts all Phase 1 schema additions, views, policies,
--              storage buckets, and helper functions in reverse dependency order.
-- ==============================================================================

-- 1. Drop Security Invoker View
DROP VIEW IF EXISTS public.owner_current_compliance;

-- 2. Drop Storage Object Policies & Storage Bucket
DROP POLICY IF EXISTS "owner_compliance_storage_select" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_insert" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_update" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_role" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_select" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_insert" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_update" ON storage.objects;
DROP POLICY IF EXISTS "owner_compliance_storage_service_delete" ON storage.objects;

DELETE FROM storage.buckets WHERE id = 'owner-compliance-documents';

-- 3. Drop Tables in reverse dependency order
DROP TABLE IF EXISTS public.owner_submission_idempotency CASCADE;
DROP TABLE IF EXISTS public.owner_verification_events CASCADE;
DROP TABLE IF EXISTS public.owner_compliance_decisions CASCADE;
DROP TABLE IF EXISTS public.owner_verification_results CASCADE;
DROP TABLE IF EXISTS public.owner_documents CASCADE;
DROP TABLE IF EXISTS public.owner_kyc_cases CASCADE;
DROP TABLE IF EXISTS public.owner_collection_arrangements CASCADE;
DROP TABLE IF EXISTS public.owner_consents CASCADE;
DROP TABLE IF EXISTS public.owner_bank_accounts CASCADE;
DROP TABLE IF EXISTS public.owner_turnover_declarations CASCADE;
DROP TABLE IF EXISTS public.owner_supply_states CASCADE;
DROP TABLE IF EXISTS public.owner_gst_registrations CASCADE;
DROP TABLE IF EXISTS public.owner_tax_profiles CASCADE;
DROP TABLE IF EXISTS public.owner_onboarding_drafts CASCADE;
DROP TABLE IF EXISTS public.owner_addresses CASCADE;
DROP TABLE IF EXISTS public.owner_accounts CASCADE;

-- 4. Drop Private Helper Functions & Private Schema
DROP FUNCTION IF EXISTS private.can_access_owner_storage_object(TEXT);
DROP FUNCTION IF EXISTS private.is_owner(UUID);
DROP FUNCTION IF EXISTS private.enforce_append_only();
DROP FUNCTION IF EXISTS private.guard_versioned_append_only();
DROP SCHEMA IF EXISTS private CASCADE;
