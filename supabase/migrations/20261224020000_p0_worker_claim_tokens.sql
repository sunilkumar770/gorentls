-- ==============================================================================
-- OPS-10 / PAY-12: Worker Claim Tokens & Scan Indexes (Additive Only)
-- ==============================================================================
-- Adds opaque UUID claim tokens and lease expiry timestamps to public.refund_outbox
-- and public.payouts so stale workers cannot overwrite reclaimed leases, plus
-- defense-in-depth uniqueness and partial worker scan indexes.
-- Zero destructive changes; strictly backward-compatible.
-- ==============================================================================

ALTER TABLE public.refund_outbox
  ADD COLUMN IF NOT EXISTS claim_token UUID;

ALTER TABLE public.refund_outbox
  ADD COLUMN IF NOT EXISTS claim_expires_at TIMESTAMPTZ;

ALTER TABLE public.payouts
  ADD COLUMN IF NOT EXISTS claim_token UUID;

ALTER TABLE public.payouts
  ADD COLUMN IF NOT EXISTS claim_expires_at TIMESTAMPTZ;

-- Defense in depth: at most one late-capture refund outbox row per payment_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_refund_outbox_late_capture_payment
  ON public.refund_outbox (payment_id)
  WHERE reason = 'LOCK_EXPIRED_DATES_CONFLICT';

-- Partial worker scan indexes
CREATE INDEX IF NOT EXISTS idx_refund_outbox_due
  ON public.refund_outbox (status, next_retry_at, id)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_refund_outbox_processing
  ON public.refund_outbox (status, updated_at)
  WHERE status = 'PROCESSING';

CREATE INDEX IF NOT EXISTS idx_payouts_due
  ON public.payouts (status, next_retry_at, id)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_payouts_processing
  ON public.payouts (status, updated_at)
  WHERE status = 'PROCESSING';
