-- Enable pg_cron cleanup for rate limiting table
SELECT cron.schedule(
  'cleanup-rate-limits',
  '*/30 * * * *',  -- every 30 minutes
  $$
    DELETE FROM public.rate_limit_buckets 
    WHERE window_start < NOW() - INTERVAL '2 hours';
  $$
);

-- Add a partial index to speed up cleanup queries
CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_window_start 
  ON public.rate_limit_buckets(window_start) 
  WHERE window_start < NOW() - INTERVAL '1 hour';
