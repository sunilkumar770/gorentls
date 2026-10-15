-- ==============================================================================
-- Migration: 20261008120001_segment_alignment_and_reconciliation.sql
-- Description: Reconciles owner compliance decisions to the 6 approved domain segments.
--              Maintains full audit integrity:
--              1. Creates private_backup schema and snapshots pre-reconciliation rows.
--              2. Retires legacy active decisions within versioned trigger rules.
--              3. Applies strict 6-segment CHECK constraint with NOT VALID.
--              4. Inserts clean reconciled baseline decisions under owner-compliance-v2.
--              Zero trigger guards are disabled or bypassed.
-- ==============================================================================

BEGIN;

-- 1. Create private_backup schema with strict isolation
CREATE SCHEMA IF NOT EXISTS private_backup;
REVOKE ALL ON SCHEMA private_backup FROM PUBLIC, anon, authenticated;
GRANT ALL ON SCHEMA private_backup TO service_role;

-- 2. Create structured backup table with retention metadata
CREATE TABLE IF NOT EXISTS private_backup.decisions_pre_reconciliation (
    backup_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    retention_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    backup_owner TEXT NOT NULL DEFAULT 'release_manager',
    original_id UUID NOT NULL,
    owner_id UUID NOT NULL,
    derived_segment TEXT NOT NULL,
    legacy_category TEXT,
    decision TEXT NOT NULL,
    facts_snapshot JSONB NOT NULL,
    reasons TEXT[] NOT NULL,
    rule_version TEXT NOT NULL,
    effective_from TIMESTAMPTZ NOT NULL,
    effective_to TIMESTAMPTZ,
    decided_by UUID,
    original_created_at TIMESTAMPTZ NOT NULL
);

REVOKE ALL ON TABLE private_backup.decisions_pre_reconciliation FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE private_backup.decisions_pre_reconciliation TO service_role;

-- 3. Snapshot existing decisions before reconciliation
INSERT INTO private_backup.decisions_pre_reconciliation (
    original_id,
    owner_id,
    derived_segment,
    legacy_category,
    decision,
    facts_snapshot,
    reasons,
    rule_version,
    effective_from,
    effective_to,
    decided_by,
    original_created_at
)
SELECT 
    id,
    owner_id,
    derived_segment,
    legacy_category,
    decision,
    facts_snapshot,
    reasons,
    rule_version,
    effective_from,
    effective_to,
    decided_by,
    created_at
FROM public.owner_compliance_decisions
WHERE NOT EXISTS (
    SELECT 1 FROM private_backup.decisions_pre_reconciliation b 
    WHERE b.original_id = public.owner_compliance_decisions.id
);

-- 4. Retire active legacy decisions (strictly conforms to private.guard_versioned_append_only rules)
UPDATE public.owner_compliance_decisions
SET effective_to = NOW()
WHERE rule_version = 'v1.0-legacy-backfill' 
  AND effective_to IS NULL;

-- 5. Drop old check constraint containing legacy segment enums
ALTER TABLE public.owner_compliance_decisions 
    DROP CONSTRAINT IF EXISTS owner_compliance_decisions_derived_segment_check;

-- 6. Add strict check constraint containing ONLY the 6 approved domain segments (NOT VALID)
--    Enforces approved segments on all future writes while preserving historical records
ALTER TABLE public.owner_compliance_decisions 
    ADD CONSTRAINT owner_compliance_decisions_derived_segment_check 
    CHECK (derived_segment IN (
        'UNREGISTERED_OWNER_COLLECTS',
        'REGISTERED_OWNER_COLLECTS',
        'REGISTERED_PLATFORM_COLLECTS',
        'UNREGISTERED_PLATFORM_COLLECTS',
        'UNSUPPORTED_BY_POLICY',
        'REVIEW_REQUIRED'
    )) NOT VALID;

-- 7. Insert clean reconciled baseline decisions under owner-compliance-v2
--    (legacy_category is unconstrained text; decision is checked as MANUAL_REVIEW_REQUIRED)
INSERT INTO public.owner_compliance_decisions (
    id,
    owner_id,
    derived_segment,
    legacy_category,
    decision,
    facts_snapshot,
    reasons,
    rule_version,
    effective_from,
    effective_to,
    decided_by,
    created_at
)
SELECT 
    gen_random_uuid(),
    oa.id,
    'REVIEW_REQUIRED',
    'REVIEW_REQUIRED',
    'MANUAL_REVIEW_REQUIRED',
    jsonb_build_object(
        'source', 'reconciliation_v2',
        'reconciled_at', NOW()
    ),
    ARRAY['Legacy owner record reconciled to approved domain segments — manual compliance review required.']::TEXT[],
    'owner-compliance-v2',
    NOW(),
    NULL,
    NULL,
    NOW()
FROM public.owner_accounts oa
WHERE NOT EXISTS (
    SELECT 1 FROM public.owner_compliance_decisions cur
    WHERE cur.owner_id = oa.id AND cur.effective_to IS NULL
);

COMMIT;
