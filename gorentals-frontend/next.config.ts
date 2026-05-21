import type { NextConfig } from "next";

// ── Build-time environment validation ──────────────────────────────────────
// Fail fast during `npm run dev` or `npm run build` if required env vars are
// missing. This prevents silent misconfiguration in staging/production.
const REQUIRED_ENV_VARS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
] as const;

const missingVars = REQUIRED_ENV_VARS.filter(v => !process.env[v]);
if (missingVars.length > 0) {
  if (process.env.CI === 'true' || process.env.SKIP_ENV_VALIDATION === 'true') {
    console.warn(
      `\n[GoRentals] Warning: Missing required environment variables in CI:\n` +
      missingVars.map(v => `  ⚠️  ${v}`).join('\n') +
      `\nContinuing build because CI or SKIP_ENV_VALIDATION is active.\n`
    );
  } else {
    throw new Error(
      `\n\n[GoRentals] Missing required environment variables:\n` +
      missingVars.map(v => `  ❌  ${v}`).join('\n') +
      `\n\nPlease set them in .env.local (development) or your hosting provider secrets (production).\n`
    );
  }
}

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        // Allow http sources — needed for mock/test listing images
        protocol: 'http',
        hostname: '**',
      },
    ],
  },
  // output: 'standalone' is used for Docker/self-hosted deployments (Render).
  // Vercel also supports this mode for optimal cold start performance.
  // The root directory mismatch error on Vercel is unrelated to this setting.
  output: 'standalone',
};

export default nextConfig;
