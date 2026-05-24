-- Migration: Add unique constraint on owner_kyc_applications(user_id)
-- Created: 2026-05-24

ALTER TABLE public.owner_kyc_applications 
ADD CONSTRAINT uq_owner_kyc_applications_user UNIQUE (user_id);
