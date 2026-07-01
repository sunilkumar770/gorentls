-- New migration: 202607030001_rate_limit_cleanup_cron.sql
SELECT cron.schedule(
  'cleanup-rate-limits',
  '*/30 * * * *',
  $$DELETE FROM public.rate_limit_buckets WHERE window_start < NOW() - INTERVAL '2 hours';$$
);

-- Speed up cleanup scans
CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_window_start
  ON public.rate_limit_buckets(window_start);
