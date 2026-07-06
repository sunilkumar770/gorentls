-- 202607030002_rate_limit_cleanup_cron.sql
SELECT cron.schedule(
  'cleanup-rate-limits',
  '*/30 * * * *',
  'SELECT public.cleanup_rate_limit_buckets();'
);
