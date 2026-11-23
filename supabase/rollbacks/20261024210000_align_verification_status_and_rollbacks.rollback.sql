-- ==============================================================================
-- Migration Rollback: Align owner_verification_results status values
-- Version: 20261024210000_rollback
-- ==============================================================================

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'owner_verification_results'
  ) THEN
    ALTER TABLE public.owner_verification_results
      DROP CONSTRAINT IF EXISTS owner_verification_results_status_check;

    ALTER TABLE public.owner_verification_results
      ADD CONSTRAINT owner_verification_results_status_check
      CHECK (status IN ('SUCCESS', 'FAILED', 'ERROR', 'INCONCLUSIVE'));
  END IF;
END $$;
