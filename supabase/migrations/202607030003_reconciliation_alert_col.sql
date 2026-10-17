ALTER TABLE public.payment_reconciliation_issues
  ADD COLUMN IF NOT EXISTS alert_sent_at TIMESTAMPTZ;

DO $$
DECLARE
  v_col TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_reconciliation_issues' AND column_name = 'observed_at') THEN
    v_col := 'observed_at';
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_reconciliation_issues' AND column_name = 'created_at') THEN
    v_col := 'created_at';
  END IF;

  IF v_col IS NOT NULL THEN
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_recon_unsent ON public.payment_reconciliation_issues(%I) WHERE alert_sent_at IS NULL', v_col);
  END IF;
END $$;
