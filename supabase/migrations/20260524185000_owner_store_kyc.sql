-- Migration: Owner Store KYC System
-- Created: 2026-05-24
-- Scope: Store-centric KYC table, triggers, and document storage policies
-- NOTE: As of 20260908120000_sync_owner_kyc_trigger.sql, status updates to this table
--       automatically synchronize with public.user_profiles.kyc_status via trg_sync_owner_kyc.
--       Do NOT manually write to both tables in application code.

-- 1. Create owner_kyc_applications table
CREATE TABLE IF NOT EXISTS public.owner_kyc_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    
    -- Store details
    store_name TEXT NOT NULL,
    store_phone TEXT NOT NULL,
    store_email TEXT NOT NULL,
    store_type TEXT NOT NULL, -- e.g. 'CAR_BIKE_STORE', 'CAMERA_STORE', 'EVENT_STORE', 'OTHER'
    store_address_line1 TEXT NOT NULL,
    store_address_line2 TEXT,
    store_city TEXT NOT NULL,
    store_state TEXT NOT NULL,
    store_pincode TEXT NOT NULL,
    
    -- Products
    products_description TEXT NOT NULL,
    products_quantity_summary TEXT NOT NULL,
    
    -- Passkey
    passkey TEXT NOT NULL, -- 6-digit numeric string
    
    -- Documents
    aadhaar_front_url TEXT,
    aadhaar_back_url TEXT,
    store_bill_url TEXT,
    store_photo_url TEXT,
    
    -- Status & admin fields
    status TEXT NOT NULL DEFAULT 'SUBMITTED' 
        CHECK (status IN ('SUBMITTED', 'VIDEO_CALL_SCHEDULED', 'APPROVED', 'REJECTED')),
    video_call_scheduled_at TIMESTAMPTZ,
    video_call_link TEXT,
    reviewed_by UUID REFERENCES public.users(id),
    reviewed_at TIMESTAMPTZ,
    rejection_reason TEXT,
    admin_notes TEXT,
    
    -- Timestamps
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Indexing for performance
CREATE INDEX IF NOT EXISTS idx_owner_kyc_applications_user_id ON public.owner_kyc_applications(user_id);
CREATE INDEX IF NOT EXISTS idx_owner_kyc_applications_status ON public.owner_kyc_applications(status);

-- 3. Enable RLS
ALTER TABLE public.owner_kyc_applications ENABLE ROW LEVEL SECURITY;

-- 4. RLS Policies
-- Owners: Full access to their own applications
CREATE POLICY owner_own_kyc ON public.owner_kyc_applications
    FOR ALL
    TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- Admins: Read access
CREATE POLICY admin_read_kyc ON public.owner_kyc_applications
    FOR SELECT
    TO authenticated
    USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');

-- Admins: Update access
CREATE POLICY admin_update_kyc ON public.owner_kyc_applications
    FOR UPDATE
    TO authenticated
    USING (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN')
    WITH CHECK (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN');

-- 5. Trigger to sync KYC status to Profile and Business Owner verification
CREATE OR REPLACE FUNCTION public.sync_kyc_to_profile()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'APPROVED' AND (OLD.status IS NULL OR OLD.status != 'APPROVED') THEN
        -- Update user profile kyc status
        UPDATE public.user_profiles 
        SET kyc_status = 'APPROVED', updated_at = NOW() 
        WHERE user_id = NEW.user_id;

        -- Update public.business_owners if it exists
        UPDATE public.business_owners
        SET is_verified = TRUE, updated_at = NOW()
        WHERE user_id = NEW.user_id;

        -- Insert notification for owner
        INSERT INTO public.notifications (id, user_id, title, message, type, is_read, created_at)
        VALUES (
            gen_random_uuid(),
            NEW.user_id,
            'Store KYC Approved',
            'Your store has been verified. Your account and listings are now verified.',
            'KYC_UPDATE',
            FALSE,
            NOW()
        );
    ELSIF NEW.status = 'REJECTED' AND (OLD.status IS NULL OR OLD.status != 'REJECTED') THEN
        -- Update user profile status
        UPDATE public.user_profiles 
        SET kyc_status = 'REJECTED', updated_at = NOW() 
        WHERE user_id = NEW.user_id;

        -- Update public.business_owners
        UPDATE public.business_owners
        SET is_verified = FALSE, updated_at = NOW()
        WHERE user_id = NEW.user_id;

        -- Insert notification for owner
        INSERT INTO public.notifications (id, user_id, title, message, type, is_read, created_at)
        VALUES (
            gen_random_uuid(),
            NEW.user_id,
            'Store KYC Rejected',
            COALESCE('Your KYC was rejected. Reason: ' || NEW.rejection_reason || '. Please re-apply. Good luck.', 'Your KYC was rejected. Please re-apply. Good luck.'),
            'KYC_UPDATE',
            FALSE,
            NOW()
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger definition
DROP TRIGGER IF EXISTS trigger_sync_kyc_to_profile ON public.owner_kyc_applications;
CREATE TRIGGER trigger_sync_kyc_to_profile
    AFTER UPDATE ON public.owner_kyc_applications
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_kyc_to_profile();

-- 6. Private bucket creation for 'kyc_documents'
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kyc_documents', 'kyc_documents', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- 7. RLS Policies on storage.objects for 'kyc_documents' bucket
DROP POLICY IF EXISTS "owner_upload_own_kyc_docs" ON storage.objects;
CREATE POLICY "owner_upload_own_kyc_docs" ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'kyc_documents' AND
        (storage.foldername(name))[1] = auth.uid()::text
    );

DROP POLICY IF EXISTS "owner_read_own_kyc_docs" ON storage.objects;
CREATE POLICY "owner_read_own_kyc_docs" ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'kyc_documents' AND
        (storage.foldername(name))[1] = auth.uid()::text
    );

DROP POLICY IF EXISTS "owner_update_own_kyc_docs" ON storage.objects;
CREATE POLICY "owner_update_own_kyc_docs" ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'kyc_documents' AND
        (storage.foldername(name))[1] = auth.uid()::text
    )
    WITH CHECK (
        bucket_id = 'kyc_documents' AND
        (storage.foldername(name))[1] = auth.uid()::text
    );

DROP POLICY IF EXISTS "admin_read_all_kyc_docs" ON storage.objects;
CREATE POLICY "admin_read_all_kyc_docs" ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'kyc_documents' AND
        (auth.jwt()->>'user_type' = 'ADMIN' OR auth.jwt()->>'user_type' = 'SUPER_ADMIN')
    );
