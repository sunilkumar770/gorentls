-- ==============================================================================
-- Rollback: 20261008120001_segment_alignment_and_reconciliation_rollback.sql
-- Description: Reverses segment alignment and restores active compliance status
--              via the copy-back pattern:
--              1. Retires v2 reconciled records (setting effective_to = NOW()).
--              2. Restores legacy constraint with NOT VALID.
--              3. Inserts new active rows copying pre-reconciliation values from
--                 private_backup, preserving the one-current-decision invariant
--                 without violating append-only trigger rules on historical records.
-- ==============================================================================

BEGIN;

-- 1. Retire v2 reconciled records (permitted by trigger)
UPDATE public.owner_compliance_decisions
SET effective_to = NOW()
WHERE rule_version = 'owner-compliance-v2' 
  AND effective_to IS NULL;

-- 2. Drop strict constraint
ALTER TABLE public.owner_compliance_decisions 
    DROP CONSTRAINT IF EXISTS owner_compliance_decisions_derived_segment_check;

-- 3. Restore original constraint with NOT VALID
ALTER TABLE public.owner_compliance_decisions 
    ADD CONSTRAINT owner_compliance_decisions_derived_segment_check 
    CHECK (derived_segment IN (
        'MICRO_INDIVIDUAL', 'GST_REGISTERED_PROPRIETOR', 'CORPORATE_ENTERPRISE',
        'EXEMPTED_SUPPLIER', 'HIGH_RISK'
    )) NOT VALID;

-- 4. Restore active legacy baseline via copy-back from backup table
--    (generates new primary keys to preserve append-only history and active invariant)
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
    b.owner_id,
    b.derived_segment,
    b.legacy_category,
    b.decision,
    b.facts_snapshot || jsonb_build_object('restored_from_backup', true, 'restored_at', NOW()),
    b.reasons || ARRAY['Restored from pre-reconciliation backup during migration rollback']::TEXT[],
    b.rule_version,
    NOW(),
    NULL, -- active record
    b.decided_by,
    NOW()
FROM private_backup.decisions_pre_reconciliation b
WHERE b.effective_to IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.owner_compliance_decisions cur
      WHERE cur.owner_id = b.owner_id AND cur.effective_to IS NULL
  );

COMMIT;
