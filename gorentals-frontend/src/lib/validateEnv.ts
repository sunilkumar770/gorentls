// File: gorentals-frontend/src/lib/validateEnv.ts

export type EnvValidationContext =
  | 'layout'
  | 'public-ssr'
  | 'auth-middleware'
  | 'api-admin'
  | 'owner-compliance'
  | 'payment-webhook'
  | 'payout-engine'
  | 'reconciliation'
  | 'refund-retry'
  | 'cron';

export interface ValidateEnvOptions {
  /**
   * Defaults to FALSE for 'layout' and 'public-ssr' so the root HTML shell
   * never throws an unhandled exception, and TRUE for backend/worker contexts.
   */
  throwOnMissing?: boolean;
  envSource?: Record<string, string | undefined>;
}

export interface EnvValidationResult {
  ok: boolean;
  context: EnvValidationContext | string;
  missing: string[];
  skipped: boolean;
}

const CONTEXT_REQUIRED_VARS: Record<EnvValidationContext, readonly string[]> = {
  'layout': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  ],
  'public-ssr': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  ],
  'auth-middleware': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  ],
  'api-admin': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'COMPLIANCE_ENCRYPTION_KEY',
  ],
  'owner-compliance': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'COMPLIANCE_ENCRYPTION_KEY',
  ],
  'payment-webhook': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'RAZORPAY_WEBHOOK_SECRET',
  ],
  'payout-engine': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CRON_SECRET',
  ],
  'reconciliation': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CRON_SECRET',
  ],
  'refund-retry': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CRON_SECRET',
  ],
  'cron': [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CRON_SECRET',
  ],
};

const ALL_PRODUCTION_VARS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_JWT_SECRET',
  'COMPLIANCE_ENCRYPTION_KEY',
  'CRON_SECRET',
] as const;

export function validateEnv(
  context: EnvValidationContext | string,
  options: ValidateEnvOptions = {}
): EnvValidationResult {
  const env = options.envSource ?? process.env;
  const isNonBlockingContext = context === 'layout' || context === 'public-ssr';
  const shouldThrow = options.throwOnMissing ?? !isNonBlockingContext;

  // Razorpay key fallback check if present
  if (!env.RAZORPAY_KEY_ID && env.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
    (env as Record<string, string | undefined>).RAZORPAY_KEY_ID = env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  }

  if (env.SKIP_ENV_VALIDATION === 'true' || env.NEXT_PHASE === 'phase-production-build') {
    const missingAtBuild = ALL_PRODUCTION_VARS.filter((k) => !env[k] || env[k]?.trim() === '');
    if (missingAtBuild.length > 0) {
      console.warn(
        `[${context}] BUILD-PHASE NOTICE: Vars not present during build (verify in Vercel Runtime): ${missingAtBuild.join(', ')}`
      );
    }
    return {
      ok: true,
      context,
      missing: missingAtBuild,
      skipped: true,
    };
  }

  const requiredVars = (CONTEXT_REQUIRED_VARS as Record<string, readonly string[]>)[context] ?? CONTEXT_REQUIRED_VARS['api-admin'];
  const missing = requiredVars.filter((k) => !env[k] || env[k]?.trim() === '');

  if (missing.length > 0) {
    const msg = `[${context}] CRITICAL: Missing required env vars for context '${context}': ${missing.join(', ')}`;
    if (shouldThrow) {
      console.error(msg);
      throw new Error(msg);
    } else {
      console.warn(`${msg} — Degrading gracefully without crashing RootLayout SSR.`);
      return {
        ok: false,
        context,
        missing,
        skipped: false,
      };
    }
  }

  return {
    ok: true,
    context,
    missing: [],
    skipped: false,
  };
}
