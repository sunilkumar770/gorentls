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

if (!process.env.VAULT_HASH_KEY && !process.env.ENCRYPTION_KEY) {
  console.warn(
    '[GoRentals] Warning: Neither VAULT_HASH_KEY nor ENCRYPTION_KEY is set. Bank account vault hashing requires one of these at runtime.'
  );
}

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
  poweredByHeader: false,
  transpilePackages: ['@gorentals/booking-core'],
  experimental: {
    optimizePackageImports: ['lucide-react', 'date-fns'],
  },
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
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com', // Google OAuth profile avatars
      },
      {
        protocol: 'https',
        hostname: '*.googleusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      }
    ],
  },
  output: 'standalone',
  async redirects() {
    return [
      // Decommissioned Category Query Redirects to active travel vehicle search
      {
        source: '/search',
        has: [{ type: 'query', key: 'category', value: 'cameras' }],
        destination: '/search?category=cars',
        permanent: true,
      },
      {
        source: '/search',
        has: [{ type: 'query', key: 'category', value: 'electronics' }],
        destination: '/search?category=cars',
        permanent: true,
      },
      {
        source: '/search',
        has: [{ type: 'query', key: 'category', value: 'event-equipment' }],
        destination: '/search?category=tempo_travellers',
        permanent: true,
      },
      {
        source: '/search',
        has: [{ type: 'query', key: 'category', value: 'drones' }],
        destination: '/search?category=cars',
        permanent: true,
      },
      {
        source: '/search',
        has: [{ type: 'query', key: 'category', value: 'laptops' }],
        destination: '/search?category=cars',
        permanent: true,
      },
      {
        source: '/search',
        has: [{ type: 'query', key: 'category', value: 'furniture' }],
        destination: '/search?category=vans',
        permanent: true,
      },
      // [P1-01 & F-12] Canonical Onboarding Route 308 Permanent Redirects -> /dashboard/kyc
      {
        source: '/owner-verification',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner-verification/:path*',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/verification',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/verification/:path*',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/kyc',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/kyc/:path*',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/onboarding',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/onboarding/:path*',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/compliance',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/owner/compliance/:path*',
        destination: '/dashboard/kyc',
        permanent: true,
      },
      {
        source: '/listings',
        destination: '/search',
        permanent: true,
      },
      {
        source: '/refund',
        destination: '/cancellation-policy',
        permanent: true,
      },
      {
        source: '/auth/login',
        destination: '/login',
        permanent: true,
      },
      {
        source: '/auth/signup',
        destination: '/signup',
        permanent: true,
      },
      {
        source: '/owner/bookings',
        destination: '/dashboard/bookings',
        permanent: false,
      },
      {
        source: '/owner/listings',
        destination: '/dashboard/listings',
        permanent: false,
      },
      {
        source: '/owner/payouts',
        destination: '/dashboard/payouts',
        permanent: false,
      },
      {
        source: '/owner/overview',
        destination: '/dashboard',
        permanent: false,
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
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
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
