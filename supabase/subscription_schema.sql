CREATE TABLE IF NOT EXISTS public.user_subscriptions (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                  UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
    razorpay_customer_id     VARCHAR(100),
    razorpay_subscription_id VARCHAR(100),
    payment_status           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    plan_type                VARCHAR(50) NOT NULL,
    start_date               TIMESTAMPTZ,
    expiry_date              TIMESTAMPTZ,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own subscriptions" 
    ON public.user_subscriptions 
    FOR SELECT 
    TO authenticated 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can update their own subscriptions" 
    ON public.user_subscriptions 
    FOR UPDATE
    TO authenticated 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own subscriptions" 
    ON public.user_subscriptions 
    FOR INSERT
    TO authenticated 
    WITH CHECK (auth.uid() = user_id);
