DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles
      ADD COLUMN IF NOT EXISTS fund_account_id TEXT,
      ADD COLUMN IF NOT EXISTS razorpay_contact_id TEXT,
      ADD COLUMN IF NOT EXISTS bank_account_last4 TEXT;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies 
      WHERE tablename = 'profiles' AND policyname = 'owner_read_own_fund_account'
    ) THEN
      CREATE POLICY "owner_read_own_fund_account"
        ON public.profiles FOR SELECT
        USING (auth.uid() = id);
    END IF;
  END IF;

  IF to_regclass('public.user_profiles') IS NOT NULL THEN
    ALTER TABLE public.user_profiles
      ADD COLUMN IF NOT EXISTS fund_account_id TEXT,
      ADD COLUMN IF NOT EXISTS razorpay_contact_id TEXT,
      ADD COLUMN IF NOT EXISTS bank_account_last4 TEXT;
  END IF;
END $$;

