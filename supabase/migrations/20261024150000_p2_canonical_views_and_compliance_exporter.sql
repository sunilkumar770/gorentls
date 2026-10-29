-- Migration: 20261024150000_p2_canonical_views_and_compliance_exporter.sql
-- Description: Creates canonical views and tables for Phase 3 (P2)
-- 1. public.v_public_store_directory (security_invoker = true)
-- 2. public.payout_reconciliation_batches (idempotent payout locks & 3-way balance)
-- 3. public.v_compliance_audit_store_register (scrubbed compliance audit view)

-- Ensure requisite columns exist on store_onboarding_profiles before view creation
ALTER TABLE public.store_onboarding_profiles
  ADD COLUMN IF NOT EXISTS vehicle_gate_status TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS listing_gate_status TEXT NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN IF NOT EXISTS penny_drop_verified BOOLEAN NOT NULL DEFAULT false;

-- 1. [P2-01] Public Store Directory View (Clean Public Safe Columns)
CREATE OR REPLACE VIEW public.v_public_store_directory
WITH (security_invoker = true) AS
SELECT
  sop.store_id,
  sop.owner_user_id,
  sop.store_slug,
  sop.store_display_name,
  sop.city,
  sop.state_code,
  sop.pincode,
  sop.inventory_category,
  sop.onboarding_status,
  sop.vehicle_gate_status,
  sop.listing_gate_status,
  sop.payment_status,
  sop.created_at,
  sop.updated_at
FROM public.store_onboarding_profiles sop
WHERE sop.onboarding_status = 'APPROVED';

GRANT SELECT ON public.v_public_store_directory TO anon, authenticated, service_role;

-- 2. [P2-02] Payout Reconciliation Batches Table (Deterministic Idempotency Locks)
CREATE TABLE IF NOT EXISTS public.payout_reconciliation_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id TEXT NOT NULL,
  booking_id UUID NOT NULL,
  settlement_seq INTEGER NOT NULL DEFAULT 1,
  rule_version_id TEXT NOT NULL DEFAULT 'v1_standard',
  idempotency_key TEXT NOT NULL UNIQUE,
  gross_paise BIGINT NOT NULL,
  net_store_settlement_paise BIGINT NOT NULL,
  tds_194o_paise BIGINT NOT NULL DEFAULT 0,
  tcs_gst_paise BIGINT NOT NULL DEFAULT 0,
  platform_fee_paise BIGINT NOT NULL DEFAULT 0,
  platform_fee_gst_paise BIGINT NOT NULL DEFAULT 0,
  refundable_deposit_paise BIGINT NOT NULL DEFAULT 0,
  variance_paise BIGINT NOT NULL DEFAULT 0,
  recon_status TEXT NOT NULL CHECK (recon_status IN ('MATCHED', 'RECON_MISMATCH_HOLD', 'INITIATED', 'SETTLED', 'FAILED')),
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('DRY_RUN_RECON_ONLY', 'LIVE_ROUTE_PAYOUT')),
  razorpay_transfer_id TEXT,
  error_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payout_recon_batches_booking ON public.payout_reconciliation_batches (booking_id);
CREATE INDEX IF NOT EXISTS idx_payout_recon_batches_status ON public.payout_reconciliation_batches (recon_status);
CREATE INDEX IF NOT EXISTS idx_payout_recon_batches_batch_id ON public.payout_reconciliation_batches (batch_id);

ALTER TABLE public.payout_reconciliation_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payout_reconciliation_batches FROM anon, authenticated;
GRANT ALL ON public.payout_reconciliation_batches TO service_role;

-- 3. [P2-03] Compliance Officer Audit Summary View (Service-Role / Admin Only — Excludes Ciphertexts)
CREATE OR REPLACE VIEW public.v_compliance_audit_store_register AS
SELECT
  sop.store_id,
  sop.owner_user_id,
  sop.store_slug,
  sop.store_display_name,
  sop.legal_entity_name,
  sop.entity_type,
  sop.tax_status,
  sop.gstin,
  sop.pan_last4,
  (sop.pan_ciphertext IS NOT NULL AND sop.pan_ciphertext LIKE 'enc:v1:%') AS pan_encrypted_at_rest,
  (sop.pan_number IS NULL) AS pan_plaintext_scrubbed,
  sop.state_code,
  sop.city,
  sop.pincode,
  sop.inventory_category,
  sop.operator_licence_number,
  sop.operator_licence_expiry,
  sop.bank_account_number_masked,
  sop.bank_ifsc_code,
  sop.penny_drop_verified,
  sop.onboarding_status,
  sop.vehicle_gate_status,
  sop.listing_gate_status,
  sop.payment_status,
  sop.reviewed_by,
  sop.reviewed_at,
  sop.created_at,
  sop.updated_at
FROM public.store_onboarding_profiles sop;

REVOKE ALL ON public.v_compliance_audit_store_register FROM anon, authenticated;
GRANT ALL ON public.v_compliance_audit_store_register TO service_role;
