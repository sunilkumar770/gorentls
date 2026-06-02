import type { Metadata } from 'next';
import { Inter, Manrope } from 'next/font/google';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/context/AuthContext';
import { ChatProvider } from '@/context/ChatContext';
import './globals.css';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { PwaRegister } from '@/components/providers/PwaRegister';

const inter   = Inter({ subsets: ['latin'], variable: '--font-inter' });
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope' });

export const metadata: Metadata = {
  metadataBase: new URL('https://www.gorentls.com'),
  title: {
    default: 'GoRentals - India\'s Peer-to-Peer Rental Marketplace',
    template: '%s | GoRentals',
  },
  description:
    'Rent high-quality cars, bikes, cameras, and event gear from verified local owners on GoRentals. India\'s trusted peer-to-peer rental marketplace with secure escrow payments and zero deposits. Available exclusively in India (Hyderabad, Bangalore, Mumbai, Delhi & more).',
  keywords: [
    'gorentls',
    'gorentls.com',
    'GoRentals India',
    'GoRentals Hyderabad',
    'peer to peer rental India',
    'rent cars Bangalore',
    'rent bikes Hyderabad',
    'camera rentals Delhi',
    'event gear rentals India',
    'rentals in India',
  ],
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon.ico',
    apple: '/icon.png',
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'GoRentals',
    title: 'GoRentals - India\'s Peer-to-Peer Rental Marketplace',
    description:
      'Rent high-quality gear from verified local owners. Secure escrow payments, zero security deposits. Exclusive to India.',
    url: 'https://www.gorentls.com',
    images: [{ url: '/logo.png', width: 512, height: 512, alt: 'GoRentals Logo' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'GoRentals - India\'s Peer-to-Peer Rental Marketplace',
    description:
      'Rent high-quality gear from verified local owners. Secure escrow payments, zero security deposits. Exclusive to India.',
    images: ['/logo.png'],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${manrope.variable} font-sans min-h-screen bg-background text-foreground flex flex-col antialiased`}>
        <ThemeProvider>
          <PwaRegister />
          <AuthProvider initialUser={null}>
            <ChatProvider>
              {children}
              <Toaster
                position="top-center"
                toastOptions={{
                  style: { background: '#1e293b', color: '#f1f5f9', border: '1px solid #334155' },
                  success: { iconTheme: { primary: '#10b981', secondary: '#f1f5f9' } },
                  error:   { iconTheme: { primary: '#ef4444', secondary: '#f1f5f9' } },
                }}
              />
            </ChatProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
