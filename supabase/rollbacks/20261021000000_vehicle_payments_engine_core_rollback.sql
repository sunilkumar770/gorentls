-- ==============================================================================
-- Rollback Migration: Vehicle Payments Engine Core (Phases 1-3)
-- Version: 20261021000000
-- ==============================================================================

BEGIN;

-- 1. Drop Policies
DROP POLICY IF EXISTS "auth_read_booking_ledger_postings" ON public.ledger_postings;
DROP POLICY IF EXISTS "auth_read_booking_ledger_journals" ON public.ledger_journals;
DROP POLICY IF EXISTS "store_read_own_fy_accumulators" ON public.store_fy_tax_accumulators;
DROP POLICY IF EXISTS "renter_read_own_vehicle_bookings" ON public.vehicle_bookings;
DROP POLICY IF EXISTS "auth_read_ledger_accounts" ON public.ledger_accounts;
DROP POLICY IF EXISTS "auth_read_tax_rule_configs" ON public.tax_rule_configs;

-- 2. Drop Triggers and Functions
DROP TRIGGER IF EXISTS trg_enforce_balanced_ledger_journal ON public.ledger_postings;
DROP FUNCTION IF EXISTS public.enforce_balanced_ledger_journal();

-- 3. Drop Tables
DROP TABLE IF EXISTS public.transactional_outbox;
DROP TABLE IF EXISTS public.ledger_postings;
DROP TABLE IF EXISTS public.ledger_journals;
DROP TABLE IF EXISTS public.ledger_accounts;
DROP TABLE IF EXISTS public.vehicle_bookings;
DROP TABLE IF EXISTS public.store_fy_tax_accumulators;
DROP TABLE IF EXISTS public.tax_rule_configs;

COMMIT;
