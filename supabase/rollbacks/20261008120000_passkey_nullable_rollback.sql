-- ==============================================================================
-- Rollback: 20261008120000_passkey_nullable_rollback.sql
-- Description: Documents irreversible passkey nullification.
-- NOTICE: IRREVERSIBLE DATA OPERATION.
-- Plaintext PINs cannot be recovered once nullified.
-- Re-adding NOT NULL constraint would fail while rows contain NULL,
-- therefore the passkey column is intentionally left nullable upon rollback.
-- ==============================================================================

BEGIN;

-- No-op: Data nullification is irreversible and column remains nullable.
-- Documented state transition.

COMMIT;
