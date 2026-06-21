-- =============================================================================
-- Migration: Phase 1 Production Security Hardening
-- Created: 2026-06-19
-- Scope:
--   1. listing-images: Replace anonymous write with authenticated-only
--   2. confirm_payment_and_booking: Revoke execute from anon/authenticated
--   3. handle_new_user: Add SET search_path = public, pg_temp
--   4. sync_kyc_to_profile: Add SET search_path = public, pg_temp
--   5. handle_new_message_sync: Add SET search_path = public, pg_temp
--
-- Rollback: See 20260619181400_security_hardening_phase1_rollback.sql
-- =============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. LISTING-IMAGES STORAGE POLICIES
--    BEFORE: "Allow public insert/update/delete for listing-images" → role=public
--    AFTER:  Separate INSERT/UPDATE/DELETE policies → role=authenticated
-- ─────────────────────────────────────────────────────────────────────────────

-- Drop the overly-permissive anonymous write policy
DROP POLICY IF EXISTS "Allow public insert/update/delete for listing-images" ON storage.objects;

-- Also drop the original authenticated policy (in case it was partially restored)
DROP POLICY IF EXISTS "Allow authenticated insert/update/delete for listing-images" ON storage.objects;

-- Create separate least-privilege policies for authenticated users only
CREATE POLICY "authenticated_insert_listing_images" ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (bucket_id = 'listing-images');

CREATE POLICY "authenticated_update_listing_images" ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (bucket_id = 'listing-images')
    WITH CHECK (bucket_id = 'listing-images');

CREATE POLICY "authenticated_delete_listing_images" ON storage.objects
    FOR DELETE
    TO authenticated
    USING (bucket_id = 'listing-images');

-- NOTE: The existing public SELECT policy is preserved (listing images are publicly viewable):
--   "Allow public select for listing-images" → SELECT, role=public, bucket_id='listing-images'

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. CONFIRM_PAYMENT_AND_BOOKING — REVOKE EXECUTE
--    BEFORE: Default EXECUTE granted to PUBLIC (any user can call)
--    AFTER:  Only service_role can execute (via postgres superuser inheritance)
-- ─────────────────────────────────────────────────────────────────────────────

REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking(
    UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT
) FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking(
    UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT
) FROM anon;

REVOKE EXECUTE ON FUNCTION public.confirm_payment_and_booking(
    UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT
) FROM authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. HANDLE_NEW_USER — ADD SET SEARCH_PATH
--    BEFORE: SECURITY DEFINER with no search_path
--    AFTER:  SECURITY DEFINER SET search_path = public, pg_temp
--    NOTE:   Function body is IDENTICAL. Trigger on auth.users is NOT modified.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_full_name TEXT;
  v_phone     TEXT;
  v_user_type TEXT;
BEGIN
  -- Resolve full_name: try fullName (email signup), then full_name, then name (Google OAuth)
  v_full_name := COALESCE(
    NULLIF(new.raw_user_meta_data->>'fullName', ''),
    NULLIF(new.raw_user_meta_data->>'full_name', ''),
    NULLIF(new.raw_user_meta_data->>'name', ''),
    ''
  );

  -- Resolve phone
  v_phone := COALESCE(NULLIF(new.raw_user_meta_data->>'phone', ''), '');

  -- Resolve user_type (defaults to RENTER for OAuth users)
  v_user_type := COALESCE(
    NULLIF(new.raw_user_meta_data->>'user_type', ''),
    'RENTER'
  );

  -- Insert into public.users (ignore if already exists — handles race conditions)
  INSERT INTO public.users (id, email, full_name, phone, user_type)
  VALUES (new.id, new.email, v_full_name, v_phone, v_user_type)
  ON CONFLICT (id) DO NOTHING;

  -- Insert into public.user_profiles
  INSERT INTO public.user_profiles (user_id, kyc_status)
  VALUES (new.id, 'PENDING')
  ON CONFLICT (user_id) DO NOTHING;

  -- Insert into public.user_settings
  INSERT INTO public.user_settings (user_id)
  VALUES (new.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. SYNC_KYC_TO_PROFILE — ADD SET SEARCH_PATH
--    BEFORE: SECURITY DEFINER with no search_path
--    AFTER:  SECURITY DEFINER SET search_path = public, pg_temp
--    NOTE:   Function body is IDENTICAL. Trigger on owner_kyc_applications is NOT modified.
-- ─────────────────────────────────────────────────────────────────────────────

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
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. HANDLE_NEW_MESSAGE_SYNC — ADD SET SEARCH_PATH
--    BEFORE: SECURITY DEFINER with no search_path
--    AFTER:  SECURITY DEFINER SET search_path = public, pg_temp
--    NOTE:   Function body is IDENTICAL. Trigger on messages is NOT modified.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.handle_new_message_sync()
RETURNS TRIGGER AS $$
DECLARE
  v_renter_id UUID;
  v_owner_id UUID;
BEGIN
  -- Get conversation participants to see who the recipient is
  SELECT renter_id, owner_id INTO v_renter_id, v_owner_id
  FROM public.conversations
  WHERE id = NEW.conversation_id;

  -- Update conversation last message details, timestamp, and increment appropriate unread count
  IF NEW.sender_id = v_renter_id THEN
    UPDATE public.conversations
    SET 
      last_message = NEW.message_text,
      last_message_at = NEW.created_at,
      updated_at = NOW(),
      owner_unread = owner_unread + 1
    WHERE id = NEW.conversation_id;
  ELSE
    UPDATE public.conversations
    SET 
      last_message = NEW.message_text,
      last_message_at = NEW.created_at,
      updated_at = NOW(),
      renter_unread = renter_unread + 1
    WHERE id = NEW.conversation_id;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

COMMIT;
