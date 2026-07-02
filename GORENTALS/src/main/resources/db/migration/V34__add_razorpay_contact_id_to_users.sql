-- Migration: V34__add_razorpay_contact_id_to_users
-- Author: @sunilkumar770
-- Date: 2026-07-02
-- Description: Add razorpay_contact_id column to users table

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS razorpay_contact_id VARCHAR(64);
