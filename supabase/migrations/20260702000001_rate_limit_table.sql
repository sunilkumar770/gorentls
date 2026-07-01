CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  key TEXT PRIMARY KEY,
  request_count INTEGER DEFAULT 1,
  window_start TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS to prevent unauthorized access
ALTER TABLE rate_limit_buckets ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION check_and_increment_rate_limit(
  p_key TEXT, 
  p_limit INTEGER, 
  p_window_start TIMESTAMPTZ
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_count INTEGER;
  v_allowed BOOLEAN;
BEGIN
  INSERT INTO rate_limit_buckets (key, request_count, window_start)
  VALUES (p_key, 1, NOW())
  ON CONFLICT (key) DO UPDATE SET
    request_count = CASE 
      WHEN rate_limit_buckets.window_start < p_window_start 
      THEN 1  -- Reset window
      ELSE rate_limit_buckets.request_count + 1 
    END,
    window_start = CASE 
      WHEN rate_limit_buckets.window_start < p_window_start 
      THEN NOW() 
      ELSE rate_limit_buckets.window_start 
    END,
    updated_at = NOW()
  RETURNING request_count INTO v_count;
  
  v_allowed := v_count <= p_limit;
  
  RETURN jsonb_build_object('allowed', v_allowed, 'count', v_count);
END;
$$;
