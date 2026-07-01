CREATE TABLE IF NOT EXISTS csp_violations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  violated_directive TEXT,
  blocked_uri TEXT,
  document_uri TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE csp_violations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_only" ON csp_violations
  USING (false) WITH CHECK (false);
