-- Create the rate-limiting buckets table
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  key TEXT PRIMARY KEY,
  request_count INTEGER DEFAULT 1,
  window_start TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS to prevent direct unauthorized API access
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

-- Note: No RLS policies are needed. This table is accessed strictly via:
-- 1) The SECURITY DEFINER RPC function (which executes with creator privileges).
-- 2) The service role client in the backend (which bypasses RLS).

-- Index on window_start for cleanup performance
CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_window_start ON public.rate_limit_buckets(window_start);

-- Atomic, race-free upsert function
CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_key TEXT, 
  p_limit INTEGER, 
  p_window_seconds INTEGER
) RETURNS TABLE(is_blocked BOOLEAN, current_count INTEGER) LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO public.rate_limit_buckets (key, request_count, window_start)
  VALUES (p_key, 1, now())
  ON CONFLICT (key) DO UPDATE SET
    request_count = CASE 
      WHEN rate_limit_buckets.window_start < now() - (p_window_seconds || ' seconds')::interval 
      THEN 1  -- Reset window
      ELSE rate_limit_buckets.request_count + 1 
    END,
    window_start = CASE 
      WHEN rate_limit_buckets.window_start < now() - (p_window_seconds || ' seconds')::interval 
      THEN now() 
      ELSE rate_limit_buckets.window_start 
    END,
    updated_at = now()
  RETURNING rate_limit_buckets.request_count INTO v_count;

  RETURN QUERY SELECT (v_count > p_limit), v_count;
END;
$$;

-- Table maintenance function to clean up old records (prevents unbounded table growth)
CREATE OR REPLACE FUNCTION public.cleanup_rate_limit_buckets() RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  DELETE FROM public.rate_limit_buckets WHERE window_start < now() - INTERVAL '1 hour';
END;
$$;
