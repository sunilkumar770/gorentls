// Fallback: RAZORPAY_KEY_ID → NEXT_PUBLIC_RAZORPAY_KEY_ID
if (!process.env.RAZORPAY_KEY_ID && process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
  process.env.RAZORPAY_KEY_ID = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
}

const CRITICAL_VARS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_JWT_SECRET',
  'CRON_SECRET',
];

const SOFT_VARS = [
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'RAZORPAY_X_ACCOUNT_NUMBER',
  'TURNSTILE_SECRET_KEY',
  'RESEND_API_KEY',
  'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY',
  'GOOGLE_MAPS_SERVER_API_KEY',
];

const OPTIONAL_WARN = [
  'SLACK_WEBHOOK_URL',
  'PAGERDUTY_INTEGRATION_KEY',
  'RAZORPAY_WEBHOOK_SECRET_PRIMARY',
  'RAZORPAY_WEBHOOK_SECRET_SECONDARY',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_FROM_PHONE',
];

export function validateEnv(context: string): void {
  if (process.env.SKIP_ENV_VALIDATION === 'true' || process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }

  // Fallback check
  if (!process.env.RAZORPAY_KEY_ID && process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
    process.env.RAZORPAY_KEY_ID = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  }

  // Crash on truly critical vars
  const missingCritical = CRITICAL_VARS.filter(k => !process.env[k]);
  if (missingCritical.length > 0) {
    const msg = `[${context}] CRITICAL: Missing core env vars: ${missingCritical.join(', ')}`;
    console.error(msg);
    throw new Error(msg);
  }

  // Warn (don't crash) for soft vars
  const missingSoft = SOFT_VARS.filter(k => !process.env[k]);
  if (missingSoft.length > 0) {
    console.warn(`[${context}] WARNING: Missing optional vars (features degraded): ${missingSoft.join(', ')}`);
  }

  OPTIONAL_WARN.forEach(k => {
    if (!process.env[k]) {
      console.warn(`[${context}] WARNING: Optional env var ${k} not set`);
    }
  });
}
