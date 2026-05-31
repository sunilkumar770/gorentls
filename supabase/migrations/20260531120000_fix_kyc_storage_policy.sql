-- Migration: Fix Admin KYC Storage select policy for kyc_documents (underscore) bucket
-- Date: 2026-05-31

DROP POLICY IF EXISTS admin_select_kyc_docs_underscore ON storage.objects;

CREATE POLICY admin_select_kyc_docs_underscore ON storage.objects
  FOR SELECT TO authenticated 
  USING (
    bucket_id = 'kyc_documents' 
    AND public.get_auth_user_type() IN ('ADMIN', 'SUPER_ADMIN')
  );
