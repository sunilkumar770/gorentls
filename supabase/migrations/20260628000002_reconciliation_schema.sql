-- Migration: Add Reconciliation Schema and Cron Scheduling
-- Created: 2026-06-28
-- Scope: Schema for mismatches and daily cron configuration.

-- 1. Create public.payment_reconciliation_issues table
CREATE TABLE IF NOT EXISTS public.payment_reconciliation_issues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
    db_status VARCHAR(20) NOT NULL,
    gateway_status VARCHAR(20) NOT NULL,
    db_amount NUMERIC(12,2) NOT NULL,
    gateway_amount NUMERIC(12,2) NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    notes TEXT,
    CONSTRAINT unique_payment_reconciliation_issue UNIQUE (payment_id)
);

-- 2. Enable RLS
ALTER TABLE public.payment_reconciliation_issues ENABLE ROW LEVEL SECURITY;

-- 3. RLS Policies
CREATE POLICY admin_read_reconciliation_issues ON public.payment_reconciliation_issues
    FOR SELECT TO authenticated
    USING (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'));

CREATE POLICY admin_update_reconciliation_issues ON public.payment_reconciliation_issues
    FOR UPDATE TO authenticated
    USING (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'))
    WITH CHECK (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'));

-- 4. Schedule daily reconciliation job at 02:00 IST (20:30 UTC)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cron' AND c.relname = 'job') THEN
      IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'daily-reconciliation-job') THEN
        PERFORM cron.unschedule('daily-reconciliation-job');
      END IF;
    END IF;

    PERFORM cron.schedule(
      'daily-reconciliation-job',
      '30 20 * * *',
      $job$SELECT net.http_post(
          url := 'https://gorentals-frontend.vercel.app/api/jobs/reconciliation',
          headers := '{"Content-Type": "application/json", "X-Cron-Secret": "cr_sec_gorentls_2026_prod_job_secret"}'::jsonb
        )$job$
    );
  END IF;
END $$;
