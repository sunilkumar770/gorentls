import type { Metadata, Viewport } from 'next';
import { Inter, Manrope } from 'next/font/google';
import { headers } from 'next/headers';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/context/AuthContext';
import { ChatProvider } from '@/context/ChatContext';
import { ThemeProvider } from '@/components/providers/ThemeProvider'
import { NotificationsProvider } from '@/components/providers/NotificationsProvider';
import { PwaRegister } from '@/components/providers/PwaRegister';
import { AnalyticsTracker } from '@/components/providers/AnalyticsTracker';
import { CookieConsent } from '@/components/layout/CookieConsent';
import { ComplianceGateService } from '@/services/compliance';
import { validateEnv } from '@/lib/validateEnv';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope' });

export const metadata: Metadata = {
  metadataBase: new URL('https://www.gorentls.com'),
  manifest: '/manifest.json',
  title: {
    default: 'GoRentls | Dedicated Travel Vehicle & Fleet Marketplace India',
    template: '%s | GoRentls',
  },
  description:
    'India\'s dedicated travel vehicle marketplace. Rent verified cars, bikes, tempo travellers, and tourist coaches directly from trusted travel agencies and commercial fleet operators.',
  keywords: [
    'gorentls',
    'gorentls india',
    'tempo traveller rental hyderabad',
    'tourist bus charter india',
    'commercial car rental hyderabad',
    'minibus hire india',
    'travel agency fleet marketplace',
  ],
  alternates: {
    canonical: 'https://www.gorentls.com',
  },
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon.ico',
    apple: '/icon.png',
  },
  other: {
    'geo.region': 'IN-TG',
    'geo.placename': 'Hyderabad',
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'GoRentls',
    title: 'GoRentls | Dedicated Travel Vehicle & Fleet Marketplace India',
    description:
      'India\'s dedicated travel vehicle marketplace. Rent verified cars, bikes, tempo travellers, and tourist coaches directly from trusted travel agencies.',
    url: 'https://www.gorentls.com',
    images: [{ url: '/logo.png', width: 512, height: 512, alt: 'GoRentls Logo' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'GoRentls | Dedicated Travel Vehicle & Fleet Marketplace India',
    description:
      'India\'s dedicated travel vehicle marketplace. Rent verified cars, bikes, tempo travellers, and tourist coaches directly from trusted travel agencies.',
    images: ['/logo.png'],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
  ],
};

export type ComplianceActiveMode =
  | 'STANDARD'
  | 'BETA_SAFE'
  | 'DISCOVERY_ONLY'
  | 'MAINTENANCE'
  | 'sandbox'
  | 'restricted_beta'
  | string;

async function getSafeActiveComplianceMode(
  fetcher?: () => Promise<string>,
  timeoutMs = 2500
): Promise<ComplianceActiveMode> {
  const envCheck = validateEnv('layout', { throwOnMissing: false });
  if (!envCheck.ok) {
    return 'DISCOVERY_ONLY';
  }
  if (!fetcher) {
    return 'STANDARD';
  }
  try {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<string>((resolve) => {
      timeoutHandle = setTimeout(() => {
        console.warn(`[layout] ComplianceGateService timed out after ${timeoutMs}ms; using safe fallback mode.`);
        resolve('STANDARD');
      }, timeoutMs);
    });
    const result = await Promise.race([fetcher(), timeoutPromise]);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    return result || 'STANDARD';
  } catch (err) {
    console.error('[layout] ComplianceGateService.getActiveMode() failed; falling back safely:', err);
    return 'STANDARD';
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const activeMode = await getSafeActiveComplianceMode(() => ComplianceGateService.getActiveMode());
  const headersList = await headers();
  const nonce = headersList.get('x-nonce') || '';

  return (
    <html lang="en-IN" suppressHydrationWarning nonce={nonce}>
      <head>
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'Organization',
              name: 'GoRentls',
              alternateName: 'GoRentls',
              url: 'https://www.gorentls.com',
              logo: 'https://www.gorentls.com/logo.png',
              description:
                "India's dedicated marketplace for travel agencies and tourists. Rent verified commercial cars, bikes, vans, tempo travellers, and buses.",
              foundingDate: '2026',
              areaServed: 'IN',
              address: {
                '@type': 'PostalAddress',
                addressLocality: 'Hyderabad',
                addressRegion: 'Telangana',
                addressCountry: 'IN',
              },
              contactPoint: {
                '@type': 'ContactPoint',
                email: 'support@gorentls.com',
                contactType: 'customer support',
                availableLanguage: ['English', 'Telugu', 'Hindi'],
              },
              sameAs: ['https://www.gorentls.com'],
            }),
          }}
        />
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'GoRentls',
              url: 'https://www.gorentls.com',
              potentialAction: {
                '@type': 'SearchAction',
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: 'https://www.gorentls.com/search?q={search_term_string}',
                },
                'query-input': 'required name=search_term_string',
              },
            }),
          }}
        />
      </head>
      <body className={`${inter.variable} ${manrope.variable} font-sans min-h-screen bg-background text-foreground flex flex-col antialiased`}>
        {/* WCAG 2.2 SC 2.4.1: Skip to main content */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-4 focus:left-4 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>
        <ThemeProvider nonce={nonce}>
          <PwaRegister />
          <AnalyticsTracker />
          <AuthProvider initialUser={null}>
            <NotificationsProvider>
              <ChatProvider>
              {/* Global Mode Banner */}
              {activeMode === 'sandbox' && (
                <div className="bg-amber-500 text-slate-950 text-center py-2 px-4 font-bold text-xs uppercase tracking-wider select-none z-50">
                  🚧 System Sandbox Simulation Mode Active
                </div>
              )}
              {activeMode === 'restricted_beta' && (
                <div className="bg-blue-600 text-white text-center py-2 px-4 font-bold text-xs uppercase tracking-wider select-none z-50">
                  🔒 Restricted Beta Mode Active
                </div>
              )}
              {children}
              <CookieConsent />
              <Toaster
                position="top-center"
                containerStyle={{ zIndex: 400 }}
                toastOptions={{
                  style: { background: '#1e293b', color: '#f1f5f9', border: '1px solid #334155' },
                  success: { iconTheme: { primary: '#10b981', secondary: '#f1f5f9' } },
                  error:   { iconTheme: { primary: '#ef4444', secondary: '#f1f5f9' } },
                }}
              />
            </ChatProvider>
            </NotificationsProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
