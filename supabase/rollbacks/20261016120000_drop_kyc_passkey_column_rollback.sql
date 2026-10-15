-- ==============================================================================
-- Rollback: 20261016120000_drop_kyc_passkey_column_rollback.sql
-- Description: Restores nullable passkey column on owner_kyc_applications.
-- ==============================================================================

BEGIN;

ALTER TABLE public.owner_kyc_applications 
    ADD COLUMN IF NOT EXISTS passkey TEXT DEFAULT NULL;

COMMIT;
