const REQUIRED: string[] = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CRON_SECRET',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'RAZORPAY_X_ACCOUNT_NUMBER',
  'TURNSTILE_SECRET_KEY',
  'RESEND_API_KEY',
];
const OPTIONAL_WARN: string[] = ['SLACK_WEBHOOK_URL', 'PAGERDUTY_INTEGRATION_KEY', 'RAZORPAY_WEBHOOK_SECRET_PRIMARY', 'RAZORPAY_WEBHOOK_SECRET_SECONDARY', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_PHONE'];

export function validateEnv(context: string): void {
  if (process.env.SKIP_ENV_VALIDATION === 'true' || process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  if (!process.env.RAZORPAY_KEY_ID && process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
    process.env.RAZORPAY_KEY_ID = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  }
  const missing = REQUIRED.filter(k => !process.env[k]);
  if (missing.length) {
    const msg = `[${context}] CRITICAL: Missing required env vars: ${missing.join(', ')}`;
    console.error(msg);
    throw new Error(msg);
  }
  OPTIONAL_WARN.forEach(k => {
    if (!process.env[k]) {
      console.warn(`[${context}] WARNING: Optional env var ${k} not set`);
    }
  });
}
