-- Migration: Nightly Ledger Audit Cron Job
-- Created: 2026-06-22
-- Scope: Adds ledger_transactions.direction column, ledger_audit_alerts table, and schedules pg_cron nightly check.

-- 1. Ensure pg_cron extension is enabled
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 2. Add missing direction column to ledger_transactions if not exists
ALTER TABLE public.ledger_transactions 
ADD COLUMN IF NOT EXISTS direction VARCHAR(10) CHECK (direction IN ('CREDIT', 'DEBIT'));

-- 3. Create public.ledger_audit_alerts table
CREATE TABLE IF NOT EXISTS public.ledger_audit_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    net_imbalance_paise BIGINT NOT NULL,
    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    notes TEXT
);

-- 4. Enable RLS on ledger_audit_alerts
ALTER TABLE public.ledger_audit_alerts ENABLE ROW LEVEL SECURITY;

-- 5. RLS Policies for Admin / Super Admin access
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'admin_read_alerts' AND polrelid = 'public.ledger_audit_alerts'::regclass
    ) THEN
        CREATE POLICY admin_read_alerts ON public.ledger_audit_alerts
            FOR SELECT
            TO authenticated
            USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'admin_update_alerts' AND polrelid = 'public.ledger_audit_alerts'::regclass
    ) THEN
        CREATE POLICY admin_update_alerts ON public.ledger_audit_alerts
            FOR UPDATE
            TO authenticated
            USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN')
            WITH CHECK (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');
    END IF;
END $$;

-- 6. Schedule pg_cron job (Unschedule first if exists to prevent duplicates)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cron' AND c.relname = 'job') THEN
            IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'nightly-ledger-audit') THEN
                PERFORM cron.unschedule('nightly-ledger-audit');
            END IF;
        END IF;

        PERFORM cron.schedule(
            'nightly-ledger-audit',
            '30 17 * * *',
            $cron$
            INSERT INTO public.ledger_audit_alerts (booking_id, net_imbalance_paise, notes)
            SELECT 
                booking_id, 
                (SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END) * 100)::BIGINT AS net_imbalance_paise,
                'Nightly cron audit detected ledger imbalance'
            FROM public.ledger_transactions
            GROUP BY booking_id
            HAVING SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END) != 0
               AND NOT EXISTS (
                   SELECT 1 FROM public.ledger_audit_alerts 
                   WHERE ledger_audit_alerts.booking_id = ledger_transactions.booking_id 
                     AND resolved_at IS NULL
               );
            $cron$
        );
    ELSE
        RAISE NOTICE 'pg_cron extension not found, skipping nightly-ledger-audit scheduling';
    END IF;
END $$;
