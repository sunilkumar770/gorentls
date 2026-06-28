-- Migration: Add KYC fields to public.user_profiles
-- Created At: 2026-06-28

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS pan_number TEXT,
  ADD COLUMN IF NOT EXISTS gst_number TEXT,
  ADD COLUMN IF NOT EXISTS aadhaar_last4 TEXT,
  ADD COLUMN IF NOT EXISTS razorpayx_contact_id TEXT,
  ADD COLUMN IF NOT EXISTS razorpayx_fund_account_id TEXT;
