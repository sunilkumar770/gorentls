-- Migration: Schema Drift Detection View for CI Contract Verification
-- Created: 2026-09-08
-- Scope: Exposes public.schema_columns to enable automated CI schema verification against live databases.

CREATE OR REPLACE VIEW public.schema_columns AS 
SELECT 
  table_name::text, 
  column_name::text, 
  data_type::text 
FROM information_schema.columns 
WHERE table_schema = 'public';

GRANT SELECT ON public.schema_columns TO service_role, authenticated, anon;
COMMENT ON VIEW public.schema_columns IS 'Read-only view of public table columns for CI schema drift detection and contract verification';

NOTIFY pgrst, 'reload schema';
