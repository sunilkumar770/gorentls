-- ==============================================================================
-- Migration: 20261016120000_drop_kyc_passkey_column.sql
-- Description: Permanently removes the deprecated passkey column from owner_kyc_applications.
-- Scope: Finalizes passkey elimination following nullification in 20261008120000.
-- ==============================================================================

BEGIN;

ALTER TABLE public.owner_kyc_applications 
    DROP COLUMN IF EXISTS passkey;

COMMIT;
