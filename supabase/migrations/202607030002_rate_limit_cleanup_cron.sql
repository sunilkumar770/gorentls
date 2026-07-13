-- 202607030002_rate_limit_cleanup_cron.sql
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'cleanup-rate-limits',
      '*/30 * * * *',
      'SELECT public.cleanup_rate_limit_buckets();'
    );
  ELSE
    RAISE NOTICE 'pg_cron extension not found, skipping cron scheduling';
  END IF;
END $$;
