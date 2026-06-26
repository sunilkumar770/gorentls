-- =============================================================================
-- ROLLBACK: Phase 1 Production Security Hardening
-- Created: 2026-06-19
-- Purpose: Restores exact previous state if migration 20260619181400 causes issues.
-- WARNING: This restores the VULNERABLE state. Only use for emergency rollback.
-- =============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. ROLLBACK: listing-images storage policies
--    Restore the anonymous write policy (VULNERABLE — allows unauthenticated uploads)
-- ─────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "authenticated_insert_listing_images" ON storage.objects;
DROP POLICY IF EXISTS "authenticated_update_listing_images" ON storage.objects;
DROP POLICY IF EXISTS "authenticated_delete_listing_images" ON storage.objects;

CREATE POLICY "Allow public insert/update/delete for listing-images"
ON storage.objects FOR ALL
TO public
USING (bucket_id = 'listing-images')
WITH CHECK (bucket_id = 'listing-images');

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. ROLLBACK: confirm_payment_and_booking — Restore default EXECUTE to PUBLIC
-- ─────────────────────────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION public.confirm_payment_and_booking(
    UUID, TEXT, TEXT, NUMERIC, TEXT, public.escrow_status, TEXT, TEXT, TEXT
) TO PUBLIC;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. ROLLBACK: handle_new_user — Remove SET search_path (restore original)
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
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. ROLLBACK: sync_kyc_to_profile — Remove SET search_path (restore original)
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
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. ROLLBACK: handle_new_message_sync — Remove SET search_path (restore original)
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
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMIT;
