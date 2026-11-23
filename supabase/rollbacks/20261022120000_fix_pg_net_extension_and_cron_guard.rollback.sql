-- ==============================================================================
-- Migration Rollback: pg_net extension and cron guard
-- Version: 20261022120000_rollback
-- ==============================================================================

DROP FUNCTION IF EXISTS public.safe_cron_http_post(TEXT, TEXT, JSONB, JSONB, INTEGER);
DROP TABLE IF EXISTS public.cron_execution_logs CASCADE;
