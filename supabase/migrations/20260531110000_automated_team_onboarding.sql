-- 1. Create a secure trigger function to intercept new authentication registrations
CREATE OR REPLACE FUNCTION public.handle_invited_user_sync()
RETURNS TRIGGER AS $$
BEGIN
  -- Extract user type securely from the administrative metadata envelope
  INSERT INTO public.users (id, email, full_name, user_type, is_active, created_at, updated_at)
  VALUES (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', 'GoRentals User'),
    coalesce(new.raw_app_meta_data->>'user_type', new.raw_user_meta_data->>'user_type', 'RENTER'),
    true,
    now(),
    now()
  )
  -- If user record structure pre-existed, gracefully enforce the metadata role elevation
  ON CONFLICT (id) DO UPDATE SET
    user_type = EXCLUDED.user_type,
    updated_at = now();
    
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 2. Bind the trigger to the underlying system authentication layer safely
DROP TRIGGER IF EXISTS trg_handle_invited_user_sync ON auth.users;
CREATE TRIGGER trg_handle_invited_user_sync
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_invited_user_sync();
