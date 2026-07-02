-- Create ledger_audit_log shadow table for immutable ledger tracking
CREATE TABLE IF NOT EXISTS public.ledger_audit_log (
    id              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    ledger_id       UUID          NOT NULL,
    action          VARCHAR(10)   NOT NULL, -- 'INSERT', 'UPDATE', 'DELETE'
    old_data        JSONB,
    new_data        JSONB,
    changed_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Enable RLS for ledger_audit_log
ALTER TABLE public.ledger_audit_log ENABLE ROW LEVEL SECURITY;

-- Allow admins to read ledger_audit_log
CREATE POLICY "Allow admin read ledger_audit_log" ON public.ledger_audit_log
  FOR SELECT TO authenticated
  USING (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'));

-- Trigger function to log all transactions and throw exceptions on update/delete attempts
CREATE OR REPLACE FUNCTION public.log_ledger_audit()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.ledger_audit_log (ledger_id, action, new_data)
    VALUES (NEW.id, 'INSERT', to_jsonb(NEW));
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO public.ledger_audit_log (ledger_id, action, old_data, new_data)
    VALUES (NEW.id, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW));
    RAISE EXCEPTION 'Immutable Ledger Violation: Ledger transactions are append-only. Updates are strictly forbidden.';
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.ledger_audit_log (ledger_id, action, old_data)
    VALUES (OLD.id, 'DELETE', to_jsonb(OLD));
    RAISE EXCEPTION 'Immutable Ledger Violation: Ledger transactions are append-only. Deletions are strictly forbidden.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_ledger ON public.ledger_transactions;
CREATE TRIGGER trg_audit_ledger
  BEFORE INSERT OR UPDATE OR DELETE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.log_ledger_audit();
