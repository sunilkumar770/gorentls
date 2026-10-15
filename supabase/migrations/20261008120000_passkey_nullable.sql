-- ==============================================================================
-- Migration: 20261008120000_passkey_nullable.sql
-- Description: Nullifies plaintext passkeys in owner_kyc_applications and drops NOT NULL.
-- NOTICE: IRREVERSIBLE DATA OPERATION.
-- Plaintext PINs are purged for credential security and cannot be recovered on rollback.
-- ==============================================================================

BEGIN;

-- 1. Drop NOT NULL constraint on passkey column
ALTER TABLE public.owner_kyc_applications 
    ALTER COLUMN passkey DROP NOT NULL;

-- 2. Nullify all existing plaintext passkey values
UPDATE public.owner_kyc_applications 
SET passkey = NULL;

COMMIT;
