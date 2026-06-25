-- Migration: Add RLS Policies for liability_acceptances table
-- Enables authenticated users to select and insert their own liability terms acceptance.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'select_own_liability_acceptances' AND polrelid = 'public.liability_acceptances'::regclass
    ) THEN
        CREATE POLICY select_own_liability_acceptances ON public.liability_acceptances
            FOR SELECT TO authenticated
            USING (user_id = auth.uid());
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policy WHERE polname = 'insert_own_liability_acceptances' AND polrelid = 'public.liability_acceptances'::regclass
    ) THEN
        CREATE POLICY insert_own_liability_acceptances ON public.liability_acceptances
            FOR INSERT TO authenticated
            WITH CHECK (user_id = auth.uid());
    END IF;
END $$;
