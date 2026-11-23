-- Rollback for 20261024150000_p2_canonical_views_and_compliance_exporter.sql

DROP VIEW IF EXISTS public.v_compliance_audit_store_register;
DROP TABLE IF EXISTS public.payout_reconciliation_batches CASCADE;
DROP VIEW IF EXISTS public.v_public_store_directory;
