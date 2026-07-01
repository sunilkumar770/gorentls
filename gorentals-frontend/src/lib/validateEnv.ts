const REQUIRED = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CRON_SECRET',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'RAZORPAY_X_ACCOUNT_NUMBER',
  'TURNSTILE_SECRET_KEY',
];

export function validateEnv(context: string): void {
  if (process.env.SKIP_ENV_VALIDATION === 'true' || process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  const missing = REQUIRED.filter(k => !process.env[k]);
  if (missing.length) {
    const msg = `[${context}] CRITICAL: Missing required env vars: ${missing.join(', ')}`;
    console.error(msg);
    throw new Error(msg);
  }
}
