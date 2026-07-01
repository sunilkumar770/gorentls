CREATE TABLE IF NOT EXISTS public.csp_violations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_uri TEXT,
    referrer TEXT,
    blocked_uri TEXT,
    violated_directive TEXT,
    original_policy TEXT,
    disposition TEXT,
    status_code INTEGER,
    raw_report JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.csp_violations ENABLE ROW LEVEL SECURITY;

-- Allow anonymous inserts (browsers report violations without auth)
CREATE POLICY "Allow anonymous inserts to csp_violations"
ON public.csp_violations
FOR INSERT
WITH CHECK (true);
