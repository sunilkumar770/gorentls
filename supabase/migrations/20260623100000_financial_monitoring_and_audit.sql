-- Migration: Financial Incident Logs and RLS Policies

-- Create financial_incident_logs table
CREATE TABLE IF NOT EXISTS public.financial_incident_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category VARCHAR(50) NOT NULL, -- 'PAYMENT', 'REFUND', 'PAYOUT', 'RECONCILIATION'
    severity VARCHAR(20) NOT NULL, -- 'CRITICAL', 'WARNING', 'INFO'
    message TEXT NOT NULL,
    details JSONB,
    resolved BOOLEAN DEFAULT FALSE NOT NULL,
    resolved_at TIMESTAMPTZ,
    resolved_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.financial_incident_logs ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if any
DROP POLICY IF EXISTS admin_select_financial_incident_logs ON public.financial_incident_logs;
DROP POLICY IF EXISTS admin_insert_financial_incident_logs ON public.financial_incident_logs;
DROP POLICY IF EXISTS admin_update_financial_incident_logs ON public.financial_incident_logs;
DROP POLICY IF EXISTS admin_delete_financial_incident_logs ON public.financial_incident_logs;

-- RLS: Only admins/super_admins can read, write, update, delete
CREATE POLICY admin_select_financial_incident_logs ON public.financial_incident_logs
    FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

CREATE POLICY admin_insert_financial_incident_logs ON public.financial_incident_logs
    FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY admin_update_financial_incident_logs ON public.financial_incident_logs
    FOR UPDATE TO authenticated USING (public.is_admin(auth.uid()));

CREATE POLICY admin_delete_financial_incident_logs ON public.financial_incident_logs
    FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- Indexing for performance
CREATE INDEX IF NOT EXISTS idx_financial_incident_logs_category ON public.financial_incident_logs(category);
CREATE INDEX IF NOT EXISTS idx_financial_incident_logs_resolved ON public.financial_incident_logs(resolved);
CREATE INDEX IF NOT EXISTS idx_financial_incident_logs_created_at ON public.financial_incident_logs(created_at DESC);
