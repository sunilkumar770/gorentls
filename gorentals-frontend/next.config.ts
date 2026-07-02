import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

// ── Build-time environment validation ──────────────────────────────────────
const REQUIRED_ENV_VARS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_JWT_SECRET',
  'CRON_SECRET'
] as const;

const missingVars = REQUIRED_ENV_VARS.filter(v => !process.env[v]);
if (missingVars.length > 0) {
  if (
    process.env.CI === 'true' || 
    process.env.SKIP_ENV_VALIDATION === 'true' || 
    process.env.VERCEL !== '1' || 
    process.env.VERCEL_ENV === 'preview'
  ) {
    console.warn(
      `\n[GoRentals] Warning: Missing environment variables in this build context:\n` +
      missingVars.map(v => `  ⚠️  ${v}`).join('\n') +
      `\nContinuing build because this is a preview or local compilation context.\n`
    );
  } else {
    throw new Error(
      `\n\n[GoRentals] Missing required environment variables:\n` +
      missingVars.map(v => `  ❌  ${v}`).join('\n') +
      `\n\nPlease set them in your Vercel Project Settings.\n`
    );
  }
}

const nextConfig: NextConfig = {
  images: {
    // Hardened Protection: Restrict resource lookups exclusively to trusted cloud locations
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co', // Strict restriction to your Supabase storage infrastructure
        port: '',
        pathname: '/storage/v1/object/public/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com', // Trusted default and placeholder images
      },
      {
        protocol: 'https',
        hostname: '*.unsplash.com',
      }
    ],
  },
  output: 'standalone',
  async redirects() {
    return [
      {
        source: '/listings',
        destination: '/search',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https://*.supabase.co https://images.unsplash.com https://*.unsplash.com https://res.cloudinary.com",
              "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.razorpay.com https://api.gorentls.com https://gorentals-backend.onrender.com http://localhost:8080",
              "frame-src https://api.razorpay.com",
              "font-src 'self' data:",
            ].join('; ')
          },
        ],
      },
    ];
  },
};

export default (withSentryConfig as any)(nextConfig, {
  silent: true,
  org: "gorentals",
  project: "frontend",
}, {
  widenClientSandbox: true,
  tunnelRoute: "/monitoring",
  hideSourceMaps: true,
  disableLogger: true,
});
