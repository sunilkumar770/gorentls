ALTER TABLE public.payment_reconciliation_issues
  ADD COLUMN IF NOT EXISTS alert_sent_at TIMESTAMPTZ;
