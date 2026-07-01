ALTER TABLE public.payment_reconciliation_issues
  ADD COLUMN IF NOT EXISTS alert_sent_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_recon_unsent
  ON public.payment_reconciliation_issues(created_at)
  WHERE alert_sent_at IS NULL;
