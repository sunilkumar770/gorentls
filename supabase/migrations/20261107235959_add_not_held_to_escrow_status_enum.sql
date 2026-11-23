-- Migration: Add NOT_HELD to escrow_status enum
-- Version: 20261107235959
-- Note: ALTER TYPE ... ADD VALUE cannot run inside a multi-statement transaction block in PostgreSQL.
ALTER TYPE public.escrow_status ADD VALUE IF NOT EXISTS 'NOT_HELD';
