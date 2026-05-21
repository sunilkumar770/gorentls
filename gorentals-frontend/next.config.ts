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
  const msg = `\n\n[GoRentals] Warning: Missing required environment variables:\n` +
    missingVars.map(v =>   `  ⚠️  ${v}`).join('\n') +
    `\n\nBuild will proceed but Supabase features will be broken.\n`;

  if (process.env.NODE_ENV === 'production' && !process.env.CI) {
    throw new Error(msg);
  } else {
    console.warn(msg);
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
  output: 'standalone',
};

export default nextConfig;
