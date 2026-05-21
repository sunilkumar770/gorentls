-- ==============================================================================
-- Migration: Improve handle_new_user trigger for Google OAuth compatibility
-- ==============================================================================
-- Google OAuth users have their display name in raw_user_meta_data->>'name'
-- or raw_user_meta_data->>'full_name'. This migration updates the trigger
-- to handle all providers (email/password and Google OAuth).
-- ==============================================================================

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
