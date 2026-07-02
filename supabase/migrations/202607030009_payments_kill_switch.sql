-- Create system_config table for global feature flags and kill switches
CREATE TABLE IF NOT EXISTS public.system_config (
    key         VARCHAR(255) PRIMARY KEY,
    value       JSONB        NOT NULL,
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.system_config ENABLE ROW LEVEL SECURITY;

-- Allow public read access to system_config
CREATE POLICY "Allow public read access to system_config"
ON public.system_config FOR SELECT
TO anon, authenticated
USING (true);

-- Allow admins full access to system_config
CREATE POLICY "Allow admins full access to system_config"
ON public.system_config FOR ALL
TO authenticated
USING (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'))
WITH CHECK (auth.jwt()->>'user_type' IN ('ADMIN', 'SUPER_ADMIN'));

-- Seed payments frozen configuration to false
INSERT INTO public.system_config (key, value)
VALUES ('is_payments_frozen', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;
