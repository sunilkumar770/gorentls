-- Migration: Add soft-delete and status columns to listings table
-- Description: Supports soft-deleting listings instead of hard-deleting to preserve referential integrity.

BEGIN;

ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'ACTIVE';

COMMIT;
