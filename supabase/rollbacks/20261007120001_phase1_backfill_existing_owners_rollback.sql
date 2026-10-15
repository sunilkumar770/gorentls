-- ==============================================================================
-- Rollback: Phase 1 Backfill Existing Owners
-- Version: 20261007120001
-- Description: Cleanly removes backfilled owner_accounts, compliance decisions,
--              and audit events tagged with 'legacy_migration_phase1', preserving
--              any non-backfilled records.
-- Directives:
--   - Reversible data cleanup
--   - Scoped strictly to backfill metadata
-- ==============================================================================

DO $$
BEGIN
    -- 1. Remove backfilled verification events
    DELETE FROM public.owner_verification_events
    WHERE event_type = 'MIGRATION_BACKFILL'
       OR metadata->>'backfill_source' = 'legacy_migration_phase1';

    -- 2. Remove backfilled compliance decisions
    DELETE FROM public.owner_compliance_decisions
    WHERE rule_version = 'v1.0-legacy-backfill';

    -- 3. Remove backfilled owner KYC cases
    DELETE FROM public.owner_kyc_cases
    WHERE review_notes LIKE '%Backfilled from legacy owner_kyc_applications%';

    -- 4. Remove backfilled owner_accounts
    DELETE FROM public.owner_accounts
    WHERE metadata->>'backfill_source' = 'legacy_migration_phase1';
END $$;
