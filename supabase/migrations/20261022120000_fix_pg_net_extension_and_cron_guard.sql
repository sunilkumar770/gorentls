-- Fixes Vector 3: "schema 'net' does not exist" in cron job 5 (SELECT net.http_post(...))
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'net') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA net TO postgres, service_role';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.cron_execution_logs (
  log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  target_url TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DISPATCHED', 'SKIPPED_NO_PG_NET', 'ERROR')),
  request_id BIGINT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.cron_execution_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cron_execution_logs FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.safe_cron_http_post(
  p_job_name TEXT,
  p_url TEXT,
  p_body JSONB DEFAULT '{}'::JSONB,
  p_headers JSONB DEFAULT '{"Content-Type": "application/json"}'::JSONB,
  p_timeout_milliseconds INTEGER DEFAULT 5000
) RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, net, extensions
AS $$
DECLARE
  v_request_id BIGINT;
BEGIN
  IF to_regproc('net.http_post') IS NULL THEN
    INSERT INTO public.cron_execution_logs (job_name, target_url, status, error_message)
    VALUES (p_job_name, p_url, 'SKIPPED_NO_PG_NET', 'net.http_post is not installed');
    RETURN NULL;
  END IF;

  EXECUTE 'SELECT net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := $4)'
    INTO v_request_id
    USING p_url, p_body, p_headers, p_timeout_milliseconds;

  INSERT INTO public.cron_execution_logs (job_name, target_url, status, request_id)
  VALUES (p_job_name, p_url, 'DISPATCHED', v_request_id);

  RETURN v_request_id;
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.cron_execution_logs (job_name, target_url, status, error_message)
  VALUES (p_job_name, p_url, 'ERROR', SQLERRM);
  RETURN NULL;
END;
$$;
